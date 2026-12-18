import * as React from "react";
import { Button } from "@ui-sdk/react/button";
import { ArrowUp, Stop } from "@phosphor-icons/react";

export type ComposerActionMode =
  | "send"
  | "stop"
  | "stop-and-send"
  | "disabled";

export interface ComposerActionModeInput {
  isWorking: boolean;
  canSend: boolean;
  isStopping?: boolean;
}

export interface ComposerActionButtonProps {
  isWorking: boolean;
  canSend: boolean;
  isStopping?: boolean;
  onSend: () => void;
  onStop: () => void;
  className?: string;
}

/**
 * Resolves which action control(s) should appear in the composer's right slot.
 * - Idle with no draft/attachments: `"disabled"` (disabled Send disc)
 * - Idle with draft/attachments: `"send"` (active Send disc)
 * - Working with no draft/attachments: `"stop"` (primary Stop disc)
 * - Working with draft/attachments: `"stop-and-send"` (secondary Stop + active Send)
 */
export function resolveComposerActionMode({
  isWorking,
  canSend,
}: ComposerActionModeInput): ComposerActionMode {
  if (isWorking && canSend) {
    return "stop-and-send";
  }
  if (isWorking) {
    return "stop";
  }
  if (canSend) {
    return "send";
  }
  return "disabled";
}

export function ComposerActionButton({
  isWorking,
  canSend,
  isStopping = false,
  onSend,
  onStop,
  className,
}: ComposerActionButtonProps): React.ReactElement {
  const mode = resolveComposerActionMode({ isWorking, canSend, isStopping });
  const containerClassName = className
    ? `karli-composer-actions ${className}`
    : "karli-composer-actions karli-composer-send-slot";

  const stopAriaLabel = isStopping ? "Stopping Karli" : "Stop Karli";
  const stopTitle = isStopping ? "Stopping…" : "Stop generating (Esc)";

  const handleStopClick = (): void => {
    if (isStopping) return;
    onStop();
  };

  if (mode === "stop") {
    return (
      <div className={containerClassName} data-mode={mode}>
        <Button
          aria-label={stopAriaLabel}
          title={stopTitle}
          className="karli-stop-btn"
          disabled={isStopping}
          focusableWhenDisabled
          aria-busy={isStopping || undefined}
          data-stopping={isStopping ? "true" : undefined}
          onClick={handleStopClick}
        >
          <span className="karli-glass-icon" aria-hidden="true">
            <Stop size={12} weight="fill" />
          </span>
        </Button>
      </div>
    );
  }

  if (mode === "stop-and-send") {
    return (
      <div className={containerClassName} data-mode={mode}>
        <Button
          aria-label={stopAriaLabel}
          title={stopTitle}
          className="karli-stop-btn-secondary"
          disabled={isStopping}
          focusableWhenDisabled
          aria-busy={isStopping || undefined}
          data-stopping={isStopping ? "true" : undefined}
          onClick={handleStopClick}
        >
          <span className="karli-glass-icon" aria-hidden="true">
            <Stop size={12} weight="fill" />
          </span>
        </Button>

        <Button
          aria-label="Send message"
          title="Send follow-up message"
          className="karli-send-btn"
          disabled={!canSend}
          onClick={onSend}
        >
          <span className="karli-glass-icon" aria-hidden="true">
            <ArrowUp size={15} weight="regular" />
          </span>
        </Button>
      </div>
    );
  }

  return (
    <div className={containerClassName} data-mode={mode}>
      <Button
        aria-label="Send message"
        className="karli-send-btn"
        disabled={!canSend}
        onClick={onSend}
      >
        <span className="karli-glass-icon" aria-hidden="true">
          <ArrowUp size={15} weight="regular" />
        </span>
      </Button>
    </div>
  );
}
