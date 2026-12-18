import * as React from "react";
import { UploadGlassIcon } from "./GlassIcons.js";
import "../styles/chat-drop.css";

export interface ChatDropOverlayProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
}

export function ChatDropOverlay({
  visible,
  title = "Drop files to attach",
  subtitle = "Images, PDFs, audio, video, or code",
}: ChatDropOverlayProps): React.ReactElement | null {
  if (!visible) return null;

  return (
    <div
      className="karli-drop-overlay"
      role="status"
      aria-live="polite"
      aria-label={title}
      data-visible="true"
    >
      <div className="karli-drop-overlay-card">
        <div className="karli-drop-overlay-icon" aria-hidden="true">
          <UploadGlassIcon size={22} />
        </div>
        <div className="karli-drop-overlay-title">{title}</div>
        <div className="karli-drop-overlay-subtitle">{subtitle}</div>
      </div>
    </div>
  );
}
