import * as React from "react";
import type { ComputerSignInRequest, VirtualComputerStatus } from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  CheckGlassIcon,
  ConsoleGlassIcon,
  ExpandGlassIcon,
  ShieldCheckGlassIcon,
} from "./GlassIcons.js";

export interface InlineSignInCardProps {
  request: ComputerSignInRequest;
  computerStatus: VirtualComputerStatus | null;
  onComplete: (requestId: string) => Promise<void>;
  onCancel: (requestId: string) => Promise<void>;
  onExpandComputer: () => void;
}

function displayHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
}

/**
 * Inline Muse-style browser sign-in card rendered right inside the chat stream
 * when Karli calls `karli_computer_request_sign_in`.
 * - In Linux Virtual Computer mode: embeds the live interactive noVNC browser directly in chat.
 * - In Host Mac mode: explains that the private headed browser window opened on this Mac.
 * All agent screenshots, browser tools, desktop tools, and shell access stay paused until hand-back.
 */
export function InlineSignInCard({
  request,
  computerStatus,
  onComplete,
  onCancel,
  onExpandComputer,
}: InlineSignInCardProps): React.ReactElement {
  const [busy, setBusy] = React.useState<"complete" | "cancel" | null>(null);

  const isLinuxVncReady =
    computerStatus?.mode === "linux-vm" &&
    computerStatus?.state === "running" &&
    Boolean(computerStatus?.vncUrl);
  const host = displayHost(request.url);
  const serviceName = request.service || host || "website";

  const handleComplete = async () => {
    setBusy("complete");
    try {
      await onComplete(request.requestId);
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    setBusy("cancel");
    try {
      await onCancel(request.requestId);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      className="karli-inline-signin-card"
      role="region"
      aria-label={`Sign in to ${serviceName}`}
    >
      <header className="karli-inline-signin-head">
        <div className="karli-inline-signin-title-group">
          <span className="karli-inline-signin-icon" aria-hidden="true">
            <ShieldCheckGlassIcon size={16} />
          </span>
          <div className="karli-inline-signin-copy">
            <div className="karli-inline-signin-heading-row">
              <strong>Take control to sign in to {serviceName}</strong>
              <span className="karli-inline-signin-badge">
                <span className="karli-inline-signin-dot" aria-hidden="true" />
                Agent paused
              </span>
            </div>
            <span className="karli-inline-signin-sub">
              {request.reason || `Sign in on ${host} so Karli can continue in this session.`}
            </span>
          </div>
        </div>

        {isLinuxVncReady ? (
          <Button
            className="karli-glass-btn karli-glass-pill karli-inline-signin-expand"
            title="Open full screen computer viewer"
            onClick={onExpandComputer}
          >
            <ExpandGlassIcon size={13} />
            <span>Expand</span>
          </Button>
        ) : null}
      </header>

      <div className="karli-inline-signin-stage">
        {isLinuxVncReady && computerStatus?.vncUrl ? (
          <iframe
            title={`Sign in to ${serviceName}`}
            src={computerStatus.vncUrl}
            className="karli-inline-signin-iframe"
          />
        ) : (
          <div className="karli-inline-signin-host-box">
            <span className="karli-inline-signin-host-icon" aria-hidden="true">
              <ConsoleGlassIcon size={20} />
            </span>
            <div className="karli-inline-signin-host-copy">
              <strong>Private browser opened on your Mac</strong>
              <span>
                Finish signing in to <code>{host}</code> in the browser window that just opened.
                Your session stays persisted for this chat.
              </span>
            </div>
          </div>
        )}
      </div>

      <footer className="karli-inline-signin-foot">
        <span className="karli-inline-signin-privacy">
          Passwords, passkeys &amp; 2FA stay invisible to Karli
        </span>
        <div className="karli-inline-signin-actions">
          <Button
            className="karli-glass-btn karli-glass-pill"
            disabled={busy !== null}
            onClick={() => handleCancel().catch(() => undefined)}
          >
            <span>{busy === "cancel" ? "Cancelling…" : "Cancel"}</span>
          </Button>
          <Button
            className="karli-glass-primary-btn karli-glass-pill"
            disabled={busy !== null}
            onClick={() => handleComplete().catch(() => undefined)}
          >
            <CheckGlassIcon size={14} />
            <span>{busy === "complete" ? "Handing back…" : "I'm signed in"}</span>
          </Button>
        </div>
      </footer>
    </section>
  );
}
