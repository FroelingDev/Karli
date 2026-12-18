import * as React from "react";
import { Microphone, MicrophoneSlash } from "@phosphor-icons/react";

export interface VoiceDictationButtonProps {
  supported: boolean;
  listening: boolean;
  onToggle: () => void;
  disabled?: boolean;
  error?: string | null;
  hideWhenUnsupported?: boolean;
  className?: string;
}

const UNSUPPORTED_TOOLTIP = "Voice input unavailable in this environment";

/**
 * Flat 32x32 Muse-style circular voice dictation button for the chat composer.
 */
export function VoiceDictationButton({
  supported,
  listening,
  onToggle,
  disabled = false,
  error = null,
  hideWhenUnsupported = false,
  className,
}: VoiceDictationButtonProps): React.ReactElement | null {
  if (!supported && hideWhenUnsupported) {
    return null;
  }

  const isDisabled = disabled || !supported;
  const label = !supported
    ? UNSUPPORTED_TOOLTIP
    : listening
      ? "Stop voice dictation"
      : "Start voice dictation";
  const tooltip = !supported
    ? UNSUPPORTED_TOOLTIP
    : error
      ? error
      : listening
        ? "Listening… click to stop"
        : "Voice input";

  return (
    <button
      type="button"
      className={className ? `karli-voice-btn ${className}` : "karli-voice-btn"}
      data-listening={listening ? "true" : "false"}
      data-supported={supported ? "true" : "false"}
      aria-label={label}
      aria-pressed={supported ? listening : undefined}
      title={tooltip}
      disabled={isDisabled}
      onClick={onToggle}
    >
      <span className="karli-glass-icon" aria-hidden="true">
        {!supported ? (
          <MicrophoneSlash size={16} weight="light" />
        ) : listening ? (
          <Microphone size={16} weight="fill" />
        ) : (
          <Microphone size={16} weight="light" />
        )}
      </span>
      {listening ? <span className="karli-voice-btn-dot" aria-hidden="true" /> : null}
    </button>
  );
}

export interface VoiceInterimPillProps {
  listening: boolean;
  interimText: string;
  error?: string | null;
  onStop?: () => void;
}

/**
 * Compact flat status pill rendered above the composer while dictating live speech
 * or surfacing a brief voice dictation error.
 */
export function VoiceInterimPill({
  listening,
  interimText,
  error,
  onStop,
}: VoiceInterimPillProps): React.ReactElement | null {
  if (!listening && !interimText && !error) {
    return null;
  }

  const isError = !listening && Boolean(error);
  const text = isError
    ? error
    : interimText || "Listening…";

  return (
    <div
      className="karli-voice-interim-pill"
      data-state={isError ? "error" : "listening"}
      role="status"
      aria-live="polite"
    >
      <span className="karli-voice-interim-dot" aria-hidden="true" />
      <span className="karli-voice-interim-text">{text}</span>
      {listening && onStop ? (
        <button
          type="button"
          className="karli-voice-interim-stop"
          onClick={onStop}
        >
          Stop
        </button>
      ) : null}
    </div>
  );
}
