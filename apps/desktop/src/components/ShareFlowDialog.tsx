import * as React from "react";
import type { KarliEvent, Thread } from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  CheckGlassIcon,
  CloseGlassIcon,
  CopyGlassIcon,
  ShareGlassIcon,
} from "./GlassIcons.js";

export interface ShareFlowDialogProps {
  thread: Thread | undefined;
  events: KarliEvent[];
}

/**
 * Floating top-right Share Flow Liquid Glass button & modal.
 * Exports the current Karli flow as a shareable link payload or clean Markdown transcript.
 */
export function ShareFlowDialog({
  thread,
  events,
}: ShareFlowDialogProps): React.ReactElement {
  const [copiedMode, setCopiedMode] = React.useState<"link" | "markdown" | null>(null);

  const flowMarkdown = React.useMemo(() => {
    const title = thread?.title ?? "Karli Flow";
    const lines: string[] = [`# ${title}`, ""];
    for (const ev of events) {
      if (ev.kind === "user_message") {
        lines.push(`**You:** ${ev.payload.text}`, "");
      } else if (ev.kind === "karli_message") {
        lines.push(`**Karli:** ${ev.payload.text}`, "");
      }
    }
    return lines.join("\n").trim();
  }, [thread?.title, events]);

  const shareUrl = React.useMemo(() => {
    const slug = (thread?.id ?? "main").slice(0, 12);
    return `karli://flow/${slug}`;
  }, [thread?.id]);

  const copyText = async (mode: "link" | "markdown", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const messageCount = events.filter(
    (e) => e.kind === "user_message" || e.kind === "karli_message",
  ).length;

  return (
    <Dialog>
      <DialogTrigger className="karli-glass-btn karli-glass-pill karli-share-pill">
        <ShareGlassIcon size={14} />
        <span>Share</span>
      </DialogTrigger>

      <DialogBackdrop className="karli-dialog-backdrop" />
      <DialogContent className="karli-dialog-content">
        <div className="karli-dialog-header">
          <div>
            <DialogTitle className="karli-dialog-title">Share Flow</DialogTitle>
            <DialogDescription className="karli-dialog-desc">
              Share this Karli conversation flow and its steps with someone else.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close share dialog" className="karli-glass-icon-btn">
            <CloseGlassIcon size={16} />
          </DialogClose>
        </div>

        <div className="karli-schedule-card" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
          <div className="karli-schedule-info">
            <div className="karli-schedule-name">{thread?.title ?? "Main Chat"}</div>
            <div className="karli-schedule-meta">
              <span>{messageCount} messages</span>
              <span>· {thread?.activeDriver ?? "karli"}</span>
            </div>
          </div>

          <div className="karli-share-link-box">
            <code>{shareUrl}</code>
          </div>

          <div className="karli-share-actions">
            <Button
              className="karli-glass-primary-btn karli-glass-pill"
              onClick={() => copyText("link", shareUrl).catch(() => undefined)}
            >
              {copiedMode === "link" ? (
                <>
                  <CheckGlassIcon size={15} />
                  <span>Flow Link Copied</span>
                </>
              ) : (
                <>
                  <ShareGlassIcon size={15} />
                  <span>Copy Flow Link</span>
                </>
              )}
            </Button>

            <Button
              className="karli-glass-btn karli-glass-pill"
              onClick={() => copyText("markdown", flowMarkdown).catch(() => undefined)}
            >
              {copiedMode === "markdown" ? (
                <>
                  <CheckGlassIcon size={15} />
                  <span>Copied Flow</span>
                </>
              ) : (
                <>
                  <CopyGlassIcon size={15} />
                  <span>Copy as Markdown</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
