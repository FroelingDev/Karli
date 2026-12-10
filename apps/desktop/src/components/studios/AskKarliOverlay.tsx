import * as React from "react";
import type { AttachmentRef, KarliEvent } from "@karli/protocol";
import { ArrowUp, CaretDown, CaretUp, CrosshairSimple, ClockCounterClockwise, Plus } from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark.js";
import {
  CloseGlassIcon,
  FileAttachGlassIcon,
  PlusGlassIcon,
  SendGlassIcon,
} from "../GlassIcons.js";
import {
  InlineQuoteInput,
  type ComposerQuoteRef,
  type InlineQuoteInputHandle,
} from "../InlineQuoteInput.js";
import { MarkdownMessage } from "../MarkdownMessage.js";

export interface PointedElementRef {
  id: string;
  label: string;
}

export interface AskKarliOverlayProps {
  artifactTitle: string;
  visible: boolean;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  attachedQuotes: ComposerQuoteRef[];
  onRemoveQuote: (id: string) => void;
  onSyncQuotes: (survivingIds: string[]) => void;
  pointedElement: PointedElementRef | null;
  onPointedElementChange: (el: PointedElementRef | null) => void;
  pendingAttachments: AttachmentRef[];
  onAddAttachments: (files: File[]) => Promise<void>;
  onRemoveAttachment: (id: string) => void;
  chatMessages: KarliEvent[];
  streamingText: string;
  isKarliWorking: boolean;
  isConnected: boolean;
  canUndoVersion?: boolean;
  onUndoLastEdit?: () => void;
  onSend: () => void;
  /** Hide the collapsed corner pill (the canvas toolbar has its own Ask chip). */
  hidePill?: boolean;
  /**
   * "corner" is the draggable Ask Karli pill. "dock" is a centered composer pinned to the
   * bottom of the page, with a one-line preview of Karli's latest reply that expands into
   * the chat (used by Docs).
   */
  variant?: "corner" | "dock";
  /** Dock only: show the "point at something" button (canvas artifacts). */
  canPoint?: boolean;
  /** Dock variant: text shown in an empty chat. */
  emptyText?: string;
}

/** One line of plain text from a Markdown reply, for the collapsed chat preview. */
function previewLine(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

type DockCorner = "br" | "bl" | "tr" | "tl";

export function AskKarliOverlay({
  hidePill = false,
  variant = "corner",
  canPoint = false,
  emptyText,
  artifactTitle,
  visible,
  expanded,
  onExpandedChange,
  draft,
  onDraftChange,
  attachedQuotes,
  onRemoveQuote,
  onSyncQuotes,
  pointedElement,
  onPointedElementChange,
  pendingAttachments,
  onAddAttachments,
  onRemoveAttachment,
  chatMessages,
  streamingText,
  isKarliWorking,
  isConnected,
  canUndoVersion = false,
  onUndoLastEdit,
  onSend,
}: AskKarliOverlayProps): React.ReactElement | null {
  const [corner, setCorner] = React.useState<DockCorner>("br");
  const [showHistory, setShowHistory] = React.useState(false);
  const [pointing, setPointing] = React.useState(false);
  const [hoveredTarget, setHoveredTarget] = React.useState<{
    id: string;
    label: string;
    rect: { left: number; top: number; width: number; height: number };
  } | null>(null);

  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const inputRef = React.useRef<InlineQuoteInputHandle>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const messagesRef = React.useRef<HTMLDivElement>(null);
  const pointerOverlayRef = React.useRef<HTMLDivElement>(null);
  const dragStartRef = React.useRef<{ x: number; y: number; moved: boolean } | null>(null);

  React.useEffect(() => {
    if (expanded && !pointing) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [expanded, pointing]);

  React.useEffect(() => {
    if (isKarliWorking || streamingText) {
      setShowHistory(true);
    }
  }, [isKarliWorking, streamingText]);

  React.useEffect(() => {
    if (showHistory && messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [showHistory, chatMessages.length, streamingText, isKarliWorking]);

  React.useEffect(() => {
    if (variant === "dock" && expanded && messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [variant, expanded, chatMessages.length, streamingText, isKarliWorking]);

  // Studios keep their own floating bars clear of the docked message box: tell them how tall it is.
  const dockObserver = React.useRef<ResizeObserver | null>(null);
  const dockRef = React.useCallback((el: HTMLDivElement | null) => {
    dockObserver.current?.disconnect();
    dockObserver.current = null;
    const shell = (el ?? document.querySelector(".karli-artifact-fullpage"))?.closest<HTMLElement>(".karli-artifact-fullpage");
    if (!el) {
      shell?.style.setProperty("--karli-dock-h", "0px");
      return;
    }
    if (!shell || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      shell.style.setProperty("--karli-dock-h", `${Math.round(el.hidden ? 0 : el.getBoundingClientRect().height)}px`);
    });
    ro.observe(el);
    dockObserver.current = ro;
  }, []);

  // Escape exits pointing mode first, then closes Ask Karli
  React.useEffect(() => {
    if (!pointing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPointing(false);
        setHoveredTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [pointing]);

  const inspectElement = React.useCallback((clientX: number, clientY: number) => {
    const overlay = pointerOverlayRef.current;
    if (!overlay) return null;
    const overlayRect = overlay.getBoundingClientRect();
    const prev = overlay.style.pointerEvents;
    overlay.style.pointerEvents = "none";
    let el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    // Slides render inside shadow roots: look through them to the box under the pointer.
    for (let depth = 0; el?.shadowRoot && depth < 4; depth++) {
      const inner = el.shadowRoot.elementFromPoint(clientX, clientY) as HTMLElement | null;
      if (!inner || inner === el) break;
      el = inner;
    }
    overlay.style.pointerEvents = prev;
    const target = el?.closest<HTMLElement>("[data-karli-element-id]");
    if (!target || !target.dataset.karliElementId) return null;
    const r = target.getBoundingClientRect();
    return {
      id: target.dataset.karliElementId,
      label: target.dataset.karliElementLabel || "Element",
      rect: {
        left: r.left - overlayRect.left,
        top: r.top - overlayRect.top,
        width: r.width,
        height: r.height,
      },
    };
  }, []);

  const handlePillPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
    const onMove = (ev: PointerEvent) => {
      if (!dragStartRef.current) return;
      if (Math.hypot(ev.clientX - dragStartRef.current.x, ev.clientY - dragStartRef.current.y) > 10) {
        dragStartRef.current.moved = true;
      }
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (dragStartRef.current?.moved) {
        const horiz = ev.clientX < window.innerWidth / 2 ? "l" : "r";
        const vert = ev.clientY < window.innerHeight / 2 ? "t" : "b";
        setCorner(`${vert}${horiz}` as DockCorner);
      }
      setTimeout(() => {
        dragStartRef.current = null;
      }, 0);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pointingOverlay = pointing ? (
        <div
          ref={pointerOverlayRef}
          className="karli-ask-point-overlay"
          onPointerMove={(e) => setHoveredTarget(inspectElement(e.clientX, e.clientY))}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const found = inspectElement(e.clientX, e.clientY);
            if (found) {
              onPointedElementChange({ id: found.id, label: found.label });
            }
            setPointing(false);
            setHoveredTarget(null);
            onExpandedChange(true);
          }}
        >
          <div className="karli-comment-mode-pill" role="status">
            <CrosshairSimple size={14} />
            <span>
              {hoveredTarget
                ? `Point at ${hoveredTarget.label}`
                : "Click any element on the canvas to point at it"}
            </span>
            <span className="karli-comment-mode-kbd">Esc</span>
            <button
              type="button"
              className="karli-comment-mode-done"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setPointing(false);
                setHoveredTarget(null);
              }}
            >
              Cancel
            </button>
          </div>
          {hoveredTarget ? (
            <div
              className="karli-ask-point-ring"
              style={{
                left: hoveredTarget.rect.left,
                top: hoveredTarget.rect.top,
                width: hoveredTarget.rect.width,
                height: hoveredTarget.rect.height,
              }}
            >
              <span className="karli-ask-point-badge">{hoveredTarget.label}</span>
            </div>
          ) : null}
        </div>
      ) : null;

  if (variant === "dock") {
    if (!visible && !pointing) return null;
    const lastKarli = [...chatMessages].reverse().find((ev) => ev.kind === "karli_message");
    const preview = streamingText
      ? previewLine(streamingText.slice(-400))
      : isKarliWorking
        ? "Karli is working…"
        : lastKarli && lastKarli.kind === "karli_message"
          ? previewLine(lastKarli.payload.text)
          : "";
    const canSend =
      (draft.trim().length > 0 || attachedQuotes.length > 0 || pendingAttachments.length > 0) &&
      isConnected &&
      !isKarliWorking;
    return (
      <>
      {pointingOverlay}
      <div ref={dockRef} className="karli-ask-dock" data-open={expanded ? "true" : "false"} hidden={pointing}>
        <section
          className="karli-ask-dock-card"
          aria-label={`Chat with Karli about ${artifactTitle}`}
          onKeyDown={(e) => {
            if (e.key === "Escape" && expanded && !e.defaultPrevented) {
              e.stopPropagation();
              onExpandedChange(false);
            }
          }}
        >
          {expanded ? (
            <>
              <header className="karli-ask-dock-head">
                <KarliMark size={20} working={isKarliWorking} />
                <strong>Karli</strong>
                <span className="karli-ask-dock-spacer" />
                {canUndoVersion && onUndoLastEdit ? (
                  <button
                    type="button"
                    className="karli-ask-dock-mini"
                    title="Restore the version before Karli's last edit"
                    onClick={onUndoLastEdit}
                  >
                    <ClockCounterClockwise size={13} />
                    <span>Undo last edit</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="karli-ask-dock-round"
                  aria-label="Collapse chat"
                  title="Collapse chat"
                  onClick={() => onExpandedChange(false)}
                >
                  <CaretDown size={14} weight="bold" />
                </button>
              </header>
              <div ref={messagesRef} className="karli-ask-dock-messages">
                {chatMessages.length === 0 && !streamingText && !isKarliWorking ? (
                  <p className="karli-ask-dock-empty">
                    {emptyText ?? "Ask Karli to write, edit or explain anything in this document."}
                  </p>
                ) : null}
                {chatMessages.slice(-40).map((ev) => {
                  if (ev.kind === "user_message") {
                    return (
                      <div key={ev.id} className="karli-ask-dock-msg" data-from="user">
                        {ev.payload.text}
                      </div>
                    );
                  }
                  if (ev.kind === "karli_message") {
                    return (
                      <div key={ev.id} className="karli-ask-dock-msg" data-from="karli">
                        <MarkdownMessage text={ev.payload.text} />
                      </div>
                    );
                  }
                  return null;
                })}
                {streamingText ? (
                  <div className="karli-ask-dock-msg" data-from="karli">
                    <MarkdownMessage text={streamingText} />
                  </div>
                ) : isKarliWorking ? (
                  <div className="karli-ask-dock-msg karli-ask-dock-typing" data-from="karli" aria-label="Karli is working">
                    <span /><span /><span />
                  </div>
                ) : null}
              </div>
            </>
          ) : preview ? (
            <button
              type="button"
              className="karli-ask-dock-peek"
              aria-expanded="false"
              aria-label="Show chat"
              onClick={() => onExpandedChange(true)}
            >
              <KarliMark size={20} working={isKarliWorking} />
              <span className="karli-ask-dock-peek-text">{preview}</span>
              <span className="karli-ask-dock-round" aria-hidden="true">
                <CaretUp size={14} weight="bold" />
              </span>
            </button>
          ) : null}

          {pendingAttachments.length > 0 || pointedElement ? (
            <div className="karli-ask-dock-chips">
              {pointedElement ? (
                <span className="karli-pointed-pill">
                  <CrosshairSimple size={12} />
                  <span>{pointedElement.label}</span>
                  <button
                    type="button"
                    aria-label="Clear pointed element"
                    onClick={() => onPointedElementChange(null)}
                  >
                    <CloseGlassIcon size={11} />
                  </button>
                </span>
              ) : null}
              {pendingAttachments.map((att) => (
                <span key={att.id} className="karli-attachment-chip">
                  <FileAttachGlassIcon size={12} />
                  <span className="karli-attachment-chip-name">{att.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    className="karli-attachment-remove"
                    onClick={() => onRemoveAttachment(att.id)}
                  >
                    <CloseGlassIcon size={11} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="karli-ask-dock-composer">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="karli-hidden-file-input"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length > 0) void onAddAttachments(files);
              }}
            />
            <button
              type="button"
              className="karli-ask-dock-round karli-ask-dock-plus"
              aria-label="Add files"
              title="Add files"
              onClick={() => fileInputRef.current?.click()}
            >
              <Plus size={17} />
            </button>
            {canPoint ? (
              <button
                type="button"
                className="karli-ask-dock-round"
                aria-label="Point at something on the canvas"
                title="Point at something"
                data-active={Boolean(pointedElement) ? "true" : "false"}
                onClick={() => {
                  setPointing(true);
                  setHoveredTarget(null);
                }}
              >
                <CrosshairSimple size={16} />
              </button>
            ) : null}
            <InlineQuoteInput
              ref={inputRef}
              ariaLabel="Message Karli"
              value={draft}
              references={attachedQuotes}
              enterToSend
              placeholder={
                isKarliWorking
                  ? "Karli is working…"
                  : pointedElement
                    ? `Ask about ${pointedElement.label.slice(0, 40)}`
                    : "Message Karli"
              }
              className="karli-ask-dock-input"
              onChangeValue={onDraftChange}
              onRemoveReference={onRemoveQuote}
              onSyncReferences={onSyncQuotes}
              onSubmit={() => {
                if (canSend) onSend();
              }}
            />
            <button
              type="button"
              className="karli-ask-dock-send"
              aria-label="Send to Karli"
              disabled={!canSend}
              onClick={onSend}
            >
              <ArrowUp size={16} weight="bold" />
            </button>
          </div>
        </section>
      </div>
      </>
    );
  }

  if (!visible && !expanded) return null;
  if (hidePill && !expanded && !pointing) return null;

  return (
    <>
      {pointingOverlay}

      <div
        className="karli-artifact-chat-dock"
        data-corner={corner}
        data-expanded={expanded ? "true" : "false"}
      >
        {!expanded ? (
          <button
            ref={triggerRef}
            type="button"
            className="karli-artifact-ask-trigger"
            data-working={isKarliWorking ? "true" : "false"}
            aria-expanded="false"
            title="Ask Karli (drag to move corner)"
            onPointerDown={handlePillPointerDown}
            onClick={() => {
              if (dragStartRef.current?.moved) return;
              onExpandedChange(true);
            }}
          >
            <KarliMark size={18} working={isKarliWorking} />
            <span>
              {isKarliWorking
                ? "Karli is working…"
                : pointedElement
                  ? `Ask about ${pointedElement.label.slice(0, 22)}`
                  : "Ask Karli"}
            </span>
          </button>
        ) : (
          <section
            className="karli-artifact-chat-shell"
            aria-label={`Ask Karli about ${artifactTitle}`}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.defaultPrevented) {
                e.stopPropagation();
                onExpandedChange(false);
                requestAnimationFrame(() => triggerRef.current?.focus());
              }
            }}
          >
            <header className="karli-artifact-chat-toggle">
              <KarliMark size={18} working={isKarliWorking} />
              <strong className="karli-artifact-chat-preview">
                {isKarliWorking ? "Karli is editing…" : "Ask Karli"}
              </strong>

              {canUndoVersion && onUndoLastEdit ? (
                <button
                  type="button"
                  className="karli-ask-mini-btn"
                  title="Restore previous version"
                  onClick={onUndoLastEdit}
                >
                  <ClockCounterClockwise size={13} />
                  <span>Undo</span>
                </button>
              ) : null}

              {chatMessages.length > 0 ? (
                <button
                  type="button"
                  className="karli-ask-mini-btn"
                  data-active={showHistory ? "true" : "false"}
                  onClick={() => setShowHistory((prev) => !prev)}
                >
                  {showHistory ? "Hide" : `History (${chatMessages.length})`}
                </button>
              ) : null}

              <button
                type="button"
                className="karli-studio-icon-pill"
                aria-label="Close Ask Karli"
                onClick={() => {
                  onExpandedChange(false);
                  requestAnimationFrame(() => triggerRef.current?.focus());
                }}
              >
                <CloseGlassIcon size={14} />
              </button>
            </header>

            {showHistory && (chatMessages.length > 0 || streamingText || isKarliWorking) ? (
              <div ref={messagesRef} className="karli-artifact-chat-messages">
                {chatMessages.slice(-8).map((ev) => {
                  if (ev.kind === "user_message") {
                    return (
                      <div key={ev.id} className="karli-imessage-row karli-imessage-row-user">
                        <div className="karli-imessage-bubble karli-imessage-user" data-tail="true">
                          {ev.payload.text}
                        </div>
                      </div>
                    );
                  }
                  if (ev.kind === "karli_message") {
                    return (
                      <div key={ev.id} className="karli-imessage-row karli-imessage-row-karli">
                        <div className="karli-imessage-bubble karli-imessage-karli" data-tail="true">
                          <MarkdownMessage text={ev.payload.text} />
                        </div>
                      </div>
                    );
                  }
                  return null;
                })}
                {streamingText ? (
                  <div className="karli-imessage-row karli-imessage-row-karli">
                    <div className="karli-imessage-bubble karli-imessage-karli" data-tail="true">
                      <MarkdownMessage text={streamingText} />
                    </div>
                  </div>
                ) : isKarliWorking ? (
                  <div className="karli-imessage-row karli-imessage-row-karli">
                    <div className="karli-imessage-bubble karli-imessage-karli karli-typing-bubble">
                      <span className="karli-typing-dot" />
                      <span className="karli-typing-dot" />
                      <span className="karli-typing-dot" />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Pointed Element Pill & Attachments */}
            {pointedElement || pendingAttachments.length > 0 ? (
              <div className="karli-artifact-chat-chips">
                {pointedElement ? (
                  <span className="karli-pointed-pill">
                    <CrosshairSimple size={12} />
                    <span>{pointedElement.label}</span>
                    <button
                      type="button"
                      aria-label="Clear pointed element"
                      onClick={() => onPointedElementChange(null)}
                    >
                      <CloseGlassIcon size={11} />
                    </button>
                  </span>
                ) : null}
                {pendingAttachments.map((att) => (
                  <span key={att.id} className="karli-attachment-chip">
                    <FileAttachGlassIcon size={12} />
                    <span className="karli-attachment-chip-name">{att.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${att.name}`}
                      className="karli-attachment-remove"
                      onClick={() => onRemoveAttachment(att.id)}
                    >
                      <CloseGlassIcon size={11} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div
              className="karli-artifact-composer-row"
              data-has-refs={attachedQuotes.length > 0 ? "true" : "false"}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="karli-hidden-file-input"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length > 0) {
                    void onAddAttachments(files);
                  }
                }}
              />
              <div className="karli-ask-left-tools karli-composer-attach-slot">
                <button
                  type="button"
                  aria-label="Add files"
                  title="Add files"
                  className="karli-studio-icon-pill"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <PlusGlassIcon size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Point at something on the canvas"
                  title="Point at something"
                  className="karli-studio-icon-pill"
                  data-active={pointing || Boolean(pointedElement) ? "true" : "false"}
                  onClick={() => {
                    setPointing(true);
                    setHoveredTarget(null);
                  }}
                >
                  <CrosshairSimple size={14} />
                </button>
              </div>
              <InlineQuoteInput
                ref={inputRef}
                ariaLabel="Ask Karli to edit this artifact"
                value={draft}
                references={attachedQuotes}
                enterToSend
                placeholder={
                  pointedElement ? "Describe a change" : "Describe a change or ask Karli"
                }
                className="karli-composer-input karli-composer-editor-slot"
                onChangeValue={onDraftChange}
                onRemoveReference={onRemoveQuote}
                onSyncReferences={onSyncQuotes}
                onSubmit={onSend}
              />
              <button
                type="button"
                aria-label="Send to Karli"
                className="karli-send-btn karli-composer-send-slot"
                disabled={
                  (!draft.trim() &&
                    attachedQuotes.length === 0 &&
                    pendingAttachments.length === 0) ||
                  !isConnected ||
                  isKarliWorking
                }
                onClick={onSend}
              >
                <SendGlassIcon size={15} />
              </button>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
