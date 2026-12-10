import * as React from "react";
import type { Artifact, ArtifactCollaborator } from "@karli/protocol";
import {
  isArtifactToHostMessage,
  type HostToArtifactMessage,
} from "./bridge-protocol.js";
import { buildArtifactSrcDoc } from "./document-builder.js";

export interface KarliArtifactFrameHandle {
  callAgent: (
    method: "snapshot" | "act" | "query",
    args?: unknown,
  ) => Promise<unknown>;
}

export interface ArtifactRuntimeError {
  message: string;
  line?: number;
  col?: number;
  stack?: string;
}

export interface ArtifactRuntimeLog {
  level: "log" | "info" | "warn" | "error";
  text: string;
}

export interface KarliArtifactFrameProps {
  artifact: Artifact;
  collaborators?: ArtifactCollaborator[];
  reloadKey?: number;
  onStateChange?: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli?: (artifactId: string, text: string) => void;
  onTextSelect?: (artifactId: string, selectedText: string) => void;
  onCursorMove?: (artifactId: string, cursor: { x: number; y: number; section?: string }) => void;
  onRuntimeError?: (artifactId: string, error: ArtifactRuntimeError) => void;
  onRuntimeLog?: (artifactId: string, entry: ArtifactRuntimeLog) => void;
  className?: string;
}

/**
 * Renders a Karli interactive artifact inside a strictly sandboxed iframe
 * (`sandbox="allow-scripts"`) with bidirectional postMessage state sync,
 * real-time collaborator hydration & cursors, text selection quoting,
 * and live ui-sdk Agent Bridge invocation.
 */
export const KarliArtifactFrame = React.forwardRef<
  KarliArtifactFrameHandle,
  KarliArtifactFrameProps
>(function KarliArtifactFrame(
  {
    artifact,
    collaborators = [],
    reloadKey = 0,
    onStateChange,
    onSendToKarli,
    onTextSelect,
    onCursorMove,
    onRuntimeError,
    onRuntimeLog,
    className,
  },
  ref,
) {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const iframeReadyRef = React.useRef(false);
  const lastEmittedStateJsonRef = React.useRef<string>("");
  const lastHydratedStateJsonRef = React.useRef<string>("");
  const latestUiStateRef = React.useRef(artifact.uiState);
  latestUiStateRef.current = artifact.uiState;
  const latestCollaboratorsRef = React.useRef(collaborators);
  latestCollaboratorsRef.current = collaborators;

  const pendingCallsRef = React.useRef(
    new Map<
      string,
      { resolve: (val: unknown) => void; reject: (err: Error) => void }
    >(),
  );

  const srcDoc = React.useMemo(() => {
    iframeReadyRef.current = false;
    return artifact.kind === "preview-url" ? undefined : buildArtifactSrcDoc(artifact);
  }, [artifact.id, artifact.kind, artifact.version, artifact.sourceCode, artifact.title, reloadKey]);

  const postToIframe = React.useCallback((message: HostToArtifactMessage) => {
    iframeRef.current?.contentWindow?.postMessage(message, "*");
  }, []);

  // Push remote uiState updates (from teammates or Karli) live into the running iframe without reloading it
  React.useEffect(() => {
    if (!iframeReadyRef.current) return;
    const serialized = JSON.stringify(artifact.uiState ?? {});
    if (
      serialized === lastEmittedStateJsonRef.current ||
      serialized === lastHydratedStateJsonRef.current
    ) {
      return;
    }
    lastHydratedStateJsonRef.current = serialized;
    postToIframe({
      type: "karli:host:hydrate",
      artifactId: artifact.id,
      uiState: artifact.uiState ?? {},
    });
  }, [artifact.id, artifact.uiState, postToIframe]);

  // Push live collaborator presence & cursors into the running iframe
  React.useEffect(() => {
    if (!iframeReadyRef.current) return;
    postToIframe({
      type: "karli:host:collaborators",
      artifactId: artifact.id,
      collaborators,
    });
  }, [artifact.id, collaborators, postToIframe]);

  React.useImperativeHandle(
    ref,
    () => ({
      callAgent(method, args) {
        return new Promise((resolve, reject) => {
          const requestId = crypto.randomUUID();
          const timer = setTimeout(() => {
            pendingCallsRef.current.delete(requestId);
            reject(new Error(`Artifact agent call "${method}" timed out`));
          }, 5000);

          pendingCallsRef.current.set(requestId, {
            resolve: (value) => {
              clearTimeout(timer);
              resolve(value);
            },
            reject: (err) => {
              clearTimeout(timer);
              reject(err);
            },
          });

          postToIframe({
            type: "karli:host:agent-call",
            artifactId: artifact.id,
            requestId,
            method,
            args,
          });
        });
      },
    }),
    [artifact.id, postToIframe],
  );

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isArtifactToHostMessage(event.data)) return;
      const msg = event.data;
      if (msg.artifactId !== artifact.id) return;

      if (msg.type === "karli:artifact:ready") {
        iframeReadyRef.current = true;
        const currentUiState = latestUiStateRef.current ?? {};
        lastHydratedStateJsonRef.current = JSON.stringify(currentUiState);
        postToIframe({
          type: "karli:host:hydrate",
          artifactId: artifact.id,
          uiState: currentUiState,
        });
        postToIframe({
          type: "karli:host:collaborators",
          artifactId: artifact.id,
          collaborators: latestCollaboratorsRef.current,
        });
      } else if (msg.type === "karli:artifact:state-change") {
        lastEmittedStateJsonRef.current = JSON.stringify(msg.uiState ?? {});
        onStateChange?.(artifact.id, msg.uiState);
      } else if (msg.type === "karli:artifact:prompt") {
        onSendToKarli?.(artifact.id, msg.text);
      } else if (msg.type === "karli:artifact:text-select") {
        onTextSelect?.(artifact.id, msg.text);
      } else if (msg.type === "karli:artifact:cursor") {
        onCursorMove?.(artifact.id, { x: msg.x, y: msg.y, section: msg.section });
      } else if (msg.type === "karli:artifact:runtime-error") {
        onRuntimeError?.(artifact.id, {
          message: msg.message,
          line: msg.line,
          col: msg.col,
          stack: msg.stack,
        });
      } else if (msg.type === "karli:artifact:runtime-log") {
        onRuntimeLog?.(artifact.id, { level: msg.level, text: msg.text });
      } else if (msg.type === "karli:artifact:agent-response") {
        const pending = pendingCallsRef.current.get(msg.requestId);
        if (!pending) return;
        pendingCallsRef.current.delete(msg.requestId);
        if (msg.ok) {
          pending.resolve(msg.result);
        } else {
          pending.reject(new Error(msg.error ?? "Artifact agent call failed"));
        }
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [artifact.id, onCursorMove, onRuntimeError, onRuntimeLog, onSendToKarli, onStateChange, onTextSelect, postToIframe]);

  if (artifact.kind === "preview-url") {
    return (
      <iframe
        ref={iframeRef}
        title={artifact.title}
        src={artifact.sourceCode.trim()}
        sandbox="allow-scripts allow-forms allow-same-origin"
        className={className}
        style={{ width: "100%", height: "100%", border: "none", background: "var(--karli-bg)" }}
      />
    );
  }

  return (
    <iframe
      key={`${artifact.id}-${reloadKey}`}
      ref={iframeRef}
      title={artifact.title}
      srcDoc={srcDoc}
      sandbox="allow-scripts"
      className={className}
      style={{ width: "100%", height: "100%", border: "none", background: "var(--karli-bg)" }}
    />
  );
});
