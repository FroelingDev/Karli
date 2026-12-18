import * as React from "react";
import type { AttachmentRef } from "@karli/protocol";
import { Waveform } from "@phosphor-icons/react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  CloseGlassIcon,
  DownloadGlassIcon,
  FileAttachGlassIcon,
} from "./GlassIcons.js";

export type AttachmentMediaKind = "image" | "video" | "audio" | "file";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".avif",
  ".bmp",
  ".heic",
]);

const VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".webm",
  ".mov",
  ".m4v",
  ".ogv",
]);

const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".aac",
  ".flac",
  ".opus",
  ".oga",
]);

function extractExtension(name: string): string {
  const clean = name.trim().split(/[?#]/)[0] ?? "";
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "";
  return clean.slice(dot).toLowerCase();
}

export function classifyAttachmentMedia(
  att: Pick<AttachmentRef, "mimeType" | "name">,
): AttachmentMediaKind {
  const mime = (att.mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";

  const ext = extractExtension(att.name ?? "");
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  return "file";
}

export function buildAttachmentUrl(
  daemonUrl: string,
  att: Pick<AttachmentRef, "storagePath" | "name">,
): string | null {
  const rawPath = (att.storagePath ?? "").trim();
  if (!rawPath) return null;

  if (/^(?:https?:\/\/|data:)/i.test(rawPath)) {
    return rawPath;
  }

  const segments = rawPath.replace(/\\/g, "/").split("/").filter(Boolean);
  const fileName = segments[segments.length - 1] ?? "";
  if (!fileName || fileName === "." || fileName === "..") {
    return null;
  }

  const base = daemonUrl.trim().replace(/\/+$/, "");
  if (!base) return null;

  return `${base}/api/attachments/${encodeURIComponent(fileName)}`;
}

export interface InlineMediaAttachmentsProps {
  attachments: readonly AttachmentRef[];
  daemonUrl: string;
  variant?: "user" | "karli";
}

interface ResolvedAttachment {
  att: AttachmentRef;
  kind: AttachmentMediaKind;
  url: string | null;
}

/**
 * Renders chat attachments inline: clickable images with a flat lightbox modal,
 * playable video bubbles, compact audio player cards, and file attachment chips.
 */
export function InlineMediaAttachments({
  attachments,
  daemonUrl,
  variant = "user",
}: InlineMediaAttachmentsProps): React.ReactElement | null {
  const [lightboxImage, setLightboxImage] = React.useState<{
    url: string;
    name: string;
  } | null>(null);

  if (!attachments || attachments.length === 0) {
    return null;
  }

  const resolved: ResolvedAttachment[] = attachments.map((att) => ({
    att,
    kind: classifyAttachmentMedia(att),
    url: buildAttachmentUrl(daemonUrl, att),
  }));

  const mediaItems = resolved.filter(
    (item): item is ResolvedAttachment & { url: string } =>
      item.kind !== "file" && Boolean(item.url),
  );
  const fileItems = resolved.filter(
    (item) => item.kind === "file" || !item.url,
  );

  return (
    <>
      <div className="karli-media-stack" data-variant={variant}>
        {mediaItems.map(({ att, kind, url }) => {
          if (kind === "image") {
            return (
              <button
                key={att.id}
                type="button"
                className="karli-media-image-btn"
                aria-label={`View image ${att.name}`}
                onClick={() => setLightboxImage({ url, name: att.name })}
              >
                <img
                  className="karli-media-image"
                  src={url}
                  alt={att.name}
                  loading="lazy"
                />
              </button>
            );
          }

          if (kind === "video") {
            return (
              <video
                key={att.id}
                className="karli-media-video"
                src={url}
                controls
                playsInline
                preload="metadata"
                aria-label={att.name}
              />
            );
          }

          return (
            <div key={att.id} className="karli-media-audio-card">
              <div className="karli-media-audio-meta">
                <span className="karli-glass-icon" aria-hidden="true">
                  <Waveform size={14} weight="light" />
                </span>
                <span className="karli-media-audio-name" title={att.name}>
                  {att.name}
                </span>
              </div>
              <audio
                className="karli-media-audio"
                src={url}
                controls
                preload="metadata"
                aria-label={att.name}
              />
            </div>
          );
        })}

        {fileItems.length > 0 ? (
          <div className="karli-bubble-attachments">
            {fileItems.map(({ att }) => (
              <span key={att.id} className="karli-bubble-attachment-pill">
                <FileAttachGlassIcon size={13} />
                <span>{att.name}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <Dialog
        open={lightboxImage !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxImage(null);
        }}
      >
        <DialogBackdrop className="karli-media-lightbox-backdrop" />
        <DialogContent className="karli-media-lightbox">
          {lightboxImage ? (
            <>
              <div className="karli-media-lightbox-header">
                <DialogTitle className="karli-media-lightbox-title">
                  {lightboxImage.name}
                </DialogTitle>
                <div className="karli-media-lightbox-actions">
                  <a
                    className="karli-media-lightbox-btn"
                    href={lightboxImage.url}
                    download={lightboxImage.name}
                    aria-label={`Download ${lightboxImage.name}`}
                    title="Download"
                  >
                    <DownloadGlassIcon size={15} />
                  </a>
                  <DialogClose
                    className="karli-media-lightbox-btn"
                    aria-label="Close image preview"
                    title="Close"
                  >
                    <CloseGlassIcon size={15} />
                  </DialogClose>
                </div>
              </div>
              <div className="karli-media-lightbox-stage">
                <img
                  className="karli-media-lightbox-img"
                  src={lightboxImage.url}
                  alt={lightboxImage.name}
                />
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
