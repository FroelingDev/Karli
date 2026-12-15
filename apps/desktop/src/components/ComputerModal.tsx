import * as React from "react";
import type {
  ComputerSignInRequest,
  VirtualComputerMode,
  VirtualComputerStatus,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  CheckGlassIcon,
  CloseGlassIcon,
  ConsoleGlassIcon,
  PlayGlassIcon,
  ResetGlassIcon,
  ServerGlassIcon,
} from "./GlassIcons.js";

export interface ComputerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: VirtualComputerStatus | null;
  signInRequest?: ComputerSignInRequest | null;
  onCompleteSignIn?: (requestId: string) => Promise<void>;
  onCancelSignIn?: (requestId: string) => Promise<void>;
  onSetHumanControl?: (humanControl: boolean) => Promise<void>;
  onSetMode: (mode: VirtualComputerMode) => Promise<void>;
  onStart: () => Promise<void>;
  onStop: () => Promise<void>;
  onRestart: () => Promise<void>;
}

const COMPUTER_MODES: Array<{
  id: VirtualComputerMode;
  title: string;
  badge: string;
  description: string;
}> = [
  {
    id: "linux-vm",
    title: "Linux Virtual Computer",
    badge: "Ubuntu 24.04 · Isolated",
    description:
      "Full Linux desktop container (Xvfb + Openbox + AT-SPI + Vercel agent-desktop & agent-browser + live noVNC screen). Safest for autonomous browsing and code execution.",
  },
  {
    id: "host-desktop",
    title: "Host Mac (agent-desktop)",
    badge: "Native macOS",
    description:
      "Drives native macOS apps on this machine via Vercel Labs agent-desktop accessibility tree (no cursor hijacking).",
  },
  {
    id: "local-workspace",
    title: "Local Workspace Sandbox",
    badge: "Lightweight",
    description:
      "Fast folder-scoped shell and file workspace with zero container startup time.",
  },
];

/**
 * Live Virtual Computer viewer modal (Grokbot-style bot computer window):
 * - Switch between Linux Desktop VM, Host Mac `agent-desktop`, or Local Workspace
 * - Start / Stop / Restart the Ubuntu 24.04 container
 * - Watch & interact with Karli's live Linux screen directly via embedded noVNC
 */
export function ComputerModal({
  open,
  onOpenChange,
  status,
  signInRequest,
  onCompleteSignIn,
  onCancelSignIn,
  onSetHumanControl,
  onSetMode,
  onStart,
  onStop,
  onRestart,
}: ComputerModalProps): React.ReactElement {
  const [busyAction, setBusyAction] = React.useState<
    "start" | "stop" | "restart" | "sign-in" | "control" | null
  >(null);

  const mode = status?.mode ?? "linux-vm";
  const isRunning = status?.state === "running";
  const isLinuxMode = mode === "linux-vm";
  const hasHumanControl = Boolean(status?.humanControl);

  const runAction = async (
    kind: "start" | "stop" | "restart" | "sign-in" | "control",
    fn: () => Promise<void>,
  ) => {
    setBusyAction(kind);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="karli-t3-settings-backdrop" />
      <DialogContent className="karli-computer-modal">
        <DialogTitle className="karli-sr-only">Karli Virtual Computer</DialogTitle>

        <header className="karli-t3-header">
          <div className="karli-t3-breadcrumb">
            <ConsoleGlassIcon size={16} />
            <strong>Karli&apos;s Computer</strong>
            <span className="karli-schedule-tag">
              {status?.state === "running"
                ? hasHumanControl
                  ? "You have control · Agent paused"
                  : "Watching · View only"
                : status?.state === "starting"
                  ? "Booting…"
                  : status?.state === "building"
                    ? "Building Linux image…"
                    : status?.state === "docker-unavailable"
                      ? "Docker offline"
                      : "Stopped"}
            </span>
          </div>

          <div className="karli-t3-header-actions">
            {isLinuxMode ? (
              isRunning ? (
                <>
                  {!signInRequest && onSetHumanControl ? (
                    hasHumanControl ? (
                      <Button
                        className="karli-glass-primary-btn karli-glass-pill"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction("control", () => onSetHumanControl(false)).catch(
                            () => undefined,
                          )
                        }
                      >
                        <CheckGlassIcon size={14} />
                        <span>
                          {busyAction === "control" ? "Handing back…" : "Hand Back to Karli"}
                        </span>
                      </Button>
                    ) : (
                      <Button
                        className="karli-glass-btn karli-glass-pill"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction("control", () => onSetHumanControl(true)).catch(
                            () => undefined,
                          )
                        }
                      >
                        <span>{busyAction === "control" ? "Taking control…" : "Take Control"}</span>
                      </Button>
                    )
                  ) : null}
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    disabled={busyAction !== null}
                    onClick={() => runAction("restart", onRestart).catch(() => undefined)}
                  >
                    <ResetGlassIcon size={14} />
                    <span>{busyAction === "restart" ? "Restarting…" : "Restart"}</span>
                  </Button>
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    disabled={busyAction !== null}
                    onClick={() => runAction("stop", onStop).catch(() => undefined)}
                  >
                    <span>{busyAction === "stop" ? "Stopping…" : "Stop"}</span>
                  </Button>
                </>
              ) : (
                <Button
                  className="karli-glass-primary-btn karli-glass-pill"
                  disabled={busyAction !== null}
                  onClick={() => runAction("start", onStart).catch(() => undefined)}
                >
                  <PlayGlassIcon size={14} />
                  <span>
                    {busyAction === "start" ? "Starting Linux VM…" : "Start Linux VM"}
                  </span>
                </Button>
              )
            ) : null}

            <DialogClose
              aria-label="Close computer"
              className="karli-glass-icon-btn"
              onClick={() => onOpenChange(false)}
            >
              <CloseGlassIcon size={15} />
            </DialogClose>
          </div>
        </header>

        <div className="karli-computer-modal-body">
          {signInRequest ? (
            <div className="karli-computer-signin-banner" role="status">
              <div className="karli-computer-signin-copy">
                <strong>Sign in to {signInRequest.service || "website"}</strong>
                <span>
                  {signInRequest.reason} All agent screenshots, browser tools, and shell access are
                  paused while you sign in.
                </span>
              </div>
              <div className="karli-computer-signin-actions">
                <Button
                  className="karli-glass-btn karli-glass-pill"
                  disabled={busyAction !== null}
                  onClick={() => {
                    if (!onCancelSignIn) return;
                    runAction("sign-in", () => onCancelSignIn(signInRequest.requestId)).catch(
                      () => undefined,
                    );
                  }}
                >
                  <span>Cancel</span>
                </Button>
                <Button
                  className="karli-glass-primary-btn karli-glass-pill"
                  disabled={busyAction !== null}
                  onClick={() => {
                    if (!onCompleteSignIn) return;
                    runAction("sign-in", () => onCompleteSignIn(signInRequest.requestId)).catch(
                      () => undefined,
                    );
                  }}
                >
                  <CheckGlassIcon size={14} />
                  <span>{busyAction === "sign-in" ? "Resuming…" : "I'm signed in"}</span>
                </Button>
              </div>
            </div>
          ) : hasHumanControl && isLinuxMode && isRunning ? (
            <div className="karli-computer-signin-banner" role="status">
              <div className="karli-computer-signin-copy">
                <strong>You have control of Karli&apos;s screen</strong>
                <span>
                  Click and type directly in the browser below. Karli&apos;s browser, desktop,
                  screenshot, and shell tools stay paused until you hand back control.
                </span>
              </div>
              {onSetHumanControl ? (
                <div className="karli-computer-signin-actions">
                  <Button
                    className="karli-glass-primary-btn karli-glass-pill"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runAction("control", () => onSetHumanControl(false)).catch(
                        () => undefined,
                      )
                    }
                  >
                    <CheckGlassIcon size={14} />
                    <span>
                      {busyAction === "control" ? "Handing back…" : "Hand Back to Karli"}
                    </span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Live Screen Viewport */}
          <div className="karli-computer-viewport">
            {isLinuxMode && isRunning && status?.vncUrl ? (
              <iframe
                title="Karli Linux Virtual Computer"
                src={status.vncUrl}
                className="karli-computer-vnc-iframe"
              />
            ) : (
              <div className="karli-computer-placeholder">
                <div className="karli-computer-placeholder-icon">
                  <ServerGlassIcon size={28} />
                </div>
                <h3>
                  {isLinuxMode
                    ? status?.state === "building"
                      ? "Building Ubuntu 24.04 Linux Desktop image…"
                      : status?.state === "starting" || busyAction === "start"
                        ? "Launching container runtime & booting Linux VM…"
                        : status?.state === "docker-unavailable"
                          ? "Container runtime is offline"
                          : "Linux Virtual Computer is sleeping"
                    : mode === "host-desktop"
                      ? "Connected to Host Mac (Native + agent-browser)"
                      : "Running in Local Workspace Sandbox"}
                </h3>
                <p>
                  {isLinuxMode
                    ? status?.lastError ||
                      "Start Karli's isolated Ubuntu 24.04 Linux desktop with Xvfb, Openbox, Vercel Labs agent-desktop, agent-browser, and live noVNC viewing."
                    : mode === "host-desktop"
                      ? "Karli uses native macOS Notes/Mail/Calendar/Reminders/Messages connectors plus local headed agent-browser sessions on this Mac."
                      : `Scoped local workspace at ${status?.workspaceDir ?? "workspace"}.`}
                </p>

                <div className="karli-computer-caps-row">
                  <span
                    className="karli-agent-chip"
                    data-ready={status?.agentDesktopAvailable ? "true" : "false"}
                  >
                    {status?.agentDesktopAvailable ? <CheckGlassIcon size={12} /> : null}
                    <span>agent-desktop</span>
                  </span>
                  <span
                    className="karli-agent-chip"
                    data-ready={status?.agentBrowserAvailable ? "true" : "false"}
                  >
                    {status?.agentBrowserAvailable ? <CheckGlassIcon size={12} /> : null}
                    <span>agent-browser</span>
                  </span>
                  <span
                    className="karli-agent-chip"
                    data-ready={status?.runtime ? "true" : "false"}
                  >
                    {status?.runtime ? <CheckGlassIcon size={12} /> : null}
                    <span>
                      {status?.runtime
                        ? `Runtime: ${status.runtime}`
                        : status?.lastError?.includes("installed on this Mac")
                          ? "Docker installed (stopped)"
                          : "Docker offline"}
                    </span>
                  </span>
                </div>

                {isLinuxMode && !isRunning ? (
                  <Button
                    className="karli-glass-primary-btn karli-glass-pill"
                    disabled={busyAction !== null}
                    onClick={() => runAction("start", onStart).catch(() => undefined)}
                  >
                    <PlayGlassIcon size={14} />
                    <span>
                      {busyAction === "start" || status?.state === "building" || status?.state === "starting"
                        ? status?.state === "building"
                          ? "Building Linux VM image…"
                          : "Starting runtime & VM…"
                        : status?.lastError?.includes("installed on this Mac")
                          ? "Start Docker & Boot Linux VM"
                          : "Boot Linux Virtual Computer"}
                    </span>
                  </Button>
                ) : null}
              </div>
            )}
          </div>

          {/* Environment Mode Picker */}
          <div className="karli-computer-mode-grid">
            {COMPUTER_MODES.map((item) => {
              const selected = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="karli-computer-mode-card"
                  data-selected={selected ? "true" : "false"}
                  onClick={() => onSetMode(item.id).catch(() => undefined)}
                >
                  <div className="karli-computer-mode-head">
                    <strong>{item.title}</strong>
                    <span className="karli-schedule-tag">{item.badge}</span>
                  </div>
                  <p>{item.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
