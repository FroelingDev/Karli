import * as React from "react";
import type { ComputerSignInRequest, KarliEvent, Thread } from "@karli/protocol";

export const DESKTOP_NOTIFICATIONS_STORAGE_KEY = "karli_desktop_notifications_enabled";

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  threadId?: string;
}

export function getDesktopNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(DESKTOP_NOTIFICATIONS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setDesktopNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(DESKTOP_NOTIFICATIONS_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage failures
  }
}

function stripMarkdownForNotification(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "[code]")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatEventNotification(
  event: KarliEvent,
  thread?: Thread | null,
): DesktopNotificationPayload | null {
  if (event.kind === "karli_message") {
    const cleaned = stripMarkdownForNotification(event.payload.text);
    if (!cleaned) return null;
    const isProactive = Boolean(event.payload.proactive);
    const threadLabel = thread?.title?.trim();
    const title = isProactive
      ? threadLabel && threadLabel !== "Karli"
        ? `Karli · ${threadLabel}`
        : "Karli checked in"
      : threadLabel && threadLabel !== "Karli"
        ? `Karli · ${threadLabel}`
        : "Karli";
    const body = cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
    return { title, body, threadId: event.threadId };
  }

  if (event.kind === "system_notice" && event.payload.level === "error") {
    const body = event.payload.message.trim();
    if (!body) return null;
    return {
      title: "Karli needs attention",
      body: body.length > 180 ? `${body.slice(0, 177)}…` : body,
      threadId: event.threadId,
    };
  }

  return null;
}

export function formatSignInNotification(
  req: ComputerSignInRequest,
): DesktopNotificationPayload {
  return {
    title: `Sign in to ${req.service}`,
    body:
      req.reason?.trim() ||
      `Karli paused so you can take control and sign in to ${req.service} privately.`,
    threadId: req.threadId,
  };
}

export interface UseDesktopNotificationsOptions {
  enabled?: boolean;
  threads: Record<string, Thread>;
  eventsByThread: Record<string, KarliEvent[]>;
  pendingSignInRequest: ComputerSignInRequest | null;
  onFocusThread: (threadId: string) => void;
}

/**
 * Fires native macOS desktop notifications + Dock unread badge whenever Karli
 * messages you, finishes a background routine, hits an error, or requests a
 * private "Take Control" browser sign-in while the window is unfocused/hidden.
 */
export function useDesktopNotifications({
  enabled,
  threads,
  eventsByThread,
  pendingSignInRequest,
  onFocusThread,
}: UseDesktopNotificationsOptions): void {
  const initializedRef = React.useRef(false);
  const seenEventIdsRef = React.useRef<Set<string>>(new Set());
  const seenSignInIdRef = React.useRef<string | null>(null);
  const unreadCountRef = React.useRef(0);
  const onFocusThreadRef = React.useRef(onFocusThread);
  onFocusThreadRef.current = onFocusThread;

  const threadCount = Object.keys(threads).length;

  // Listen to Electron notification clicks and window focus to clear badge
  React.useEffect(() => {
    const clearBadge = () => {
      if (unreadCountRef.current !== 0) {
        unreadCountRef.current = 0;
        void window.karliDesktop?.setBadgeCount?.(0);
      }
    };

    window.addEventListener("focus", clearBadge);
    const onVisibility = () => {
      if (!document.hidden && document.hasFocus()) clearBadge();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const offFocusThread = window.karliDesktop?.onFocusThread?.((threadId) => {
      clearBadge();
      onFocusThreadRef.current(threadId);
    });
    const offWindowFocus = window.karliDesktop?.onWindowFocus?.(clearBadge);

    return () => {
      window.removeEventListener("focus", clearBadge);
      document.removeEventListener("visibilitychange", onVisibility);
      offFocusThread?.();
      offWindowFocus?.();
    };
  }, []);

  const enabledRef = React.useRef(enabled);
  enabledRef.current = enabled;

  const dispatchNotification = React.useCallback((payload: DesktopNotificationPayload) => {
    const isEnabled =
      typeof enabledRef.current === "boolean"
        ? enabledRef.current
        : getDesktopNotificationsEnabled();
    if (!isEnabled) return;
    const isWindowUnfocused =
      typeof document !== "undefined" && (document.hidden || !document.hasFocus());
    if (!isWindowUnfocused) return;

    unreadCountRef.current += 1;
    void window.karliDesktop?.setBadgeCount?.(unreadCountRef.current);

    if (window.karliDesktop?.notify) {
      void window.karliDesktop.notify(payload);
    } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      const n = new Notification(payload.title, { body: payload.body });
      if (payload.threadId) {
        n.onclick = () => onFocusThreadRef.current(payload.threadId!);
      }
    }
  }, []);

  // Watch new events across all threads
  React.useEffect(() => {
    const allEvents: KarliEvent[] = [];
    for (const list of Object.values(eventsByThread)) {
      for (const ev of list) allEvents.push(ev);
    }

    if (!initializedRef.current) {
      if (allEvents.length > 0 || threadCount > 0) {
        for (const ev of allEvents) seenEventIdsRef.current.add(ev.id);
        initializedRef.current = true;
      }
      return;
    }

    for (const ev of allEvents) {
      if (seenEventIdsRef.current.has(ev.id)) continue;
      seenEventIdsRef.current.add(ev.id);

      const payload = formatEventNotification(ev, threads[ev.threadId]);
      if (payload) {
        dispatchNotification(payload);
      }
    }
  }, [eventsByThread, threadCount, threads, dispatchNotification]);

  // Watch private browser Take Control sign-in requests
  React.useEffect(() => {
    if (!pendingSignInRequest) {
      seenSignInIdRef.current = null;
      return;
    }
    if (seenSignInIdRef.current === pendingSignInRequest.requestId) return;
    seenSignInIdRef.current = pendingSignInRequest.requestId;
    dispatchNotification(formatSignInNotification(pendingSignInRequest));
  }, [pendingSignInRequest, dispatchNotification]);
}
