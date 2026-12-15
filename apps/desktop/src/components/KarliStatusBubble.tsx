import * as React from "react";
import type { ThreadActivityStatus } from "@karli/client-runtime";
import { BrandGlassIcon } from "./GlassIcons.js";

export interface KarliStatusBubbleProps {
  activity: ThreadActivityStatus;
  isConnected: boolean;
  inspectorOpen?: boolean;
  onClick?: () => void;
  /** Animated character avatar rendered inside the floating circular medallion. */
  mascot?: React.ReactNode;
  /** The character's name; defaults to "Karli". */
  name?: string;
}

/**
 * Clickable floating Muse-style Karli medallion hovering over the top-center of
 * the chat stream: a circular animated character portrait with a compact name
 * pill tucked over its bottom rim. Clicking opens Karli's right-hand Inspector.
 */
export function KarliStatusBubble({
  activity,
  isConnected,
  inspectorOpen = false,
  onClick,
  mascot,
  name = "Karli",
}: KarliStatusBubbleProps): React.ReactElement {
  const isWorking = activity.state === "running";
  const isError = activity.state === "failed";
  const showStatus = !isConnected || isWorking || isError;
  const statusText = !isConnected ? "Connecting…" : activity.label;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={inspectorOpen}
      aria-label={`Open ${name} info panel`}
      className="karli-floating-bubble"
      data-state={isWorking ? "running" : isError ? "failed" : "idle"}
      data-open={inspectorOpen ? "true" : "false"}
      aria-live="polite"
    >
      <div className="karli-floating-medallion">
        <div
          className="karli-floating-mascot-slot"
          data-slot="karli-mascot"
          aria-label={`${name} mascot`}
        >
          {mascot ?? <BrandGlassIcon size={24} />}
        </div>

        <div className="karli-floating-name-pill">{name}</div>
      </div>

      {showStatus ? (
        <div
          className="karli-floating-status"
          data-state={isWorking ? "running" : isError ? "failed" : "idle"}
        >
          <span className="karli-presence-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
      ) : null}
    </button>
  );
}
