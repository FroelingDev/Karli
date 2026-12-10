import * as React from "react";
import type { ArtifactComment, ArtifactCommentAnchor } from "@karli/protocol";
import {
  BrandGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  CommentGlassIcon,
  MoreDotsGlassIcon,
  RenameGlassIcon,
  SendGlassIcon,
  TrashGlassIcon,
} from "../GlassIcons.js";

export interface SpatialCommentsLayerProps {
  artifactId: string;
  artifactTitle: string;
  activePageId?: string;
  comments: ArtifactComment[];
  currentUserName: string;
  commentMode: boolean;
  showResolved: boolean;
  activeCommentId: string | null;
  disabled?: boolean;
  /**
   * Pan/zoom transform of an infinite canvas (whiteboard, design). When set, new pins are
   * stored in canvas coordinates and projected back on every pan/zoom so they stay attached
   * to the content instead of the screen.
   */
  viewport?: { x: number; y: number; zoom: number } | null;
  /** Opens a draft pin programmatically (e.g. "Comment" on a selected canvas element). */
  draftRequest?: { anchor: ArtifactCommentAnchor; key: number } | null;
  onExitCommentMode: () => void;
  onSelectComment: (commentId: string | null) => void;
  onCreateComment: (input: {
    body: string;
    quote?: string;
    anchor?: ArtifactCommentAnchor;
    sendToKarli?: boolean;
  }) => Promise<ArtifactComment | null>;
  onUpdateComment?: (
    commentId: string,
    patch: {
      resolved?: boolean;
      body?: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
      addReply?: { authorName: string; authorColor?: string; body: string };
      toggleReaction?: { emoji: string; authorName: string };
    },
  ) => Promise<void>;
  onDeleteComment?: (commentId: string) => Promise<void>;
  onSendCommentToKarli: (comment: ArtifactComment, extraPrompt?: string) => void;
}

interface DraftPinState {
  anchor: ArtifactCommentAnchor;
}

const QUICK_EMOJIS = ["👍", "❤️", "🔥", "👀"];

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "Just now";
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function getInitial(name: string): string {
  const clean = name.trim();
  return clean ? clean.charAt(0).toUpperCase() : "Y";
}

export function SpatialCommentsLayer({
  artifactTitle,
  activePageId,
  comments,
  currentUserName,
  commentMode,
  showResolved,
  activeCommentId,
  disabled = false,
  viewport = null,
  draftRequest = null,
  onExitCommentMode,
  onSelectComment,
  onCreateComment,
  onUpdateComment,
  onDeleteComment,
  onSendCommentToKarli,
}: SpatialCommentsLayerProps): React.ReactElement {
  const layerRef = React.useRef<HTMLDivElement>(null);
  const [draftPin, setDraftPin] = React.useState<DraftPinState | null>(null);
  const [draftText, setDraftText] = React.useState("");
  const [draftSending, setDraftSending] = React.useState(false);

  // Region drag in comment mode
  const [dragStart, setDragStart] = React.useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = React.useState<{ x: number; y: number } | null>(null);
  const [hoveredTarget, setHoveredTarget] = React.useState<{
    rect: { left: number; top: number; width: number; height: number };
    id: string;
    label: string;
  } | null>(null);

  // Active thread card editing / replying
  const [replyText, setReplyText] = React.useState("");
  const [replySending, setReplySending] = React.useState(false);
  const [editingCommentId, setEditingCommentId] = React.useState<string | null>(null);
  const [editDraft, setEditDraft] = React.useState("");
  const [menuOpenFor, setMenuOpenFor] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!draftRequest) return;
    onSelectComment(null);
    setDraftPin({ anchor: draftRequest.anchor });
    setDraftText("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftRequest?.key]);

  React.useEffect(() => {
    setReplyText("");
    setEditingCommentId(null);
    setMenuOpenFor(null);
  }, [activeCommentId]);

  React.useEffect(() => {
    if (!commentMode) {
      setHoveredTarget(null);
      setDragStart(null);
      setDragCurrent(null);
    }
  }, [commentMode]);

  // Escape exits comment mode or closes open draft/card
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (draftPin) {
        setDraftPin(null);
        setDraftText("");
        return;
      }
      if (activeCommentId) {
        onSelectComment(null);
        return;
      }
      if (commentMode) {
        onExitCommentMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draftPin, activeCommentId, commentMode, onSelectComment, onExitCommentMode]);

  const [layerSize, setLayerSize] = React.useState({ width: 1, height: 1 });
  React.useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const update = () =>
      setLayerSize({ width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Project any stored anchor into layer-relative percent space for rendering. */
  const toLayerAnchor = React.useCallback(
    (anchor: ArtifactCommentAnchor): ArtifactCommentAnchor => {
      if (anchor.space !== "canvas") return anchor;
      const vp = viewport ?? { x: 0, y: 0, zoom: 1 };
      return {
        ...anchor,
        space: "percent",
        x: (anchor.x * vp.zoom + vp.x) / layerSize.width,
        y: (anchor.y * vp.zoom + vp.y) / layerSize.height,
        width: anchor.width ? (anchor.width * vp.zoom) / layerSize.width : undefined,
        height: anchor.height ? (anchor.height * vp.zoom) / layerSize.height : undefined,
      };
    },
    [viewport, layerSize],
  );

  /** Convert a freshly placed (percent) anchor into the storage space for this surface. */
  const toStorageAnchor = React.useCallback(
    (anchor: ArtifactCommentAnchor): ArtifactCommentAnchor => {
      if (!viewport || anchor.space === "canvas") return anchor;
      const px = anchor.x * layerSize.width;
      const py = anchor.y * layerSize.height;
      return {
        ...anchor,
        space: "canvas",
        x: Math.round((px - viewport.x) / viewport.zoom),
        y: Math.round((py - viewport.y) / viewport.zoom),
        width: anchor.width
          ? Math.round((anchor.width * layerSize.width) / viewport.zoom)
          : undefined,
        height: anchor.height
          ? Math.round((anchor.height * layerSize.height) / viewport.zoom)
          : undefined,
      };
    },
    [viewport, layerSize],
  );

  const visiblePins = React.useMemo(() => {
    return comments.filter((c) => {
      if (!c.anchor) return false;
      if (!showResolved && c.resolved) return false;
      if (activePageId && c.anchor.pageId && c.anchor.pageId !== activePageId) return false;
      return true;
    });
  }, [comments, showResolved, activePageId]);

  const inspectElementUnderPoint = React.useCallback(
    (clientX: number, clientY: number) => {
      const layer = layerRef.current;
      if (!layer) return null;
      const layerRect = layer.getBoundingClientRect();
      const prevPointer = layer.style.pointerEvents;
      layer.style.pointerEvents = "none";
      const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      layer.style.pointerEvents = prevPointer;
      const tagged = hit?.closest<HTMLElement>("[data-karli-element-id]");
      if (!tagged) return null;
      const id = tagged.dataset.karliElementId;
      const label = tagged.dataset.karliElementLabel || "Element";
      if (!id) return null;
      const rect = tagged.getBoundingClientRect();
      return {
        id,
        label,
        rect: {
          left: rect.left - layerRect.left,
          top: rect.top - layerRect.top,
          width: rect.width,
          height: rect.height,
        },
      };
    },
    [],
  );

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!commentMode || !layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    if (dragStart) {
      setDragCurrent({ x, y });
      setHoveredTarget(null);
      return;
    }
    const found = inspectElementUnderPoint(e.clientX, e.clientY);
    setHoveredTarget(found);
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!commentMode || disabled || e.button !== 0 || !layerRef.current) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-comment-card]") || target.closest("[data-comment-pin]")) {
      return;
    }
    e.preventDefault();
    const rect = layerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragStart({ x, y });
    setDragCurrent({ x, y });
    onSelectComment(null);
    setDraftPin(null);
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!commentMode || !dragStart || !layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    const endX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const endY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const wPx = Math.abs(endX - dragStart.x);
    const hPx = Math.abs(endY - dragStart.y);
    const isRegion = wPx >= 16 && hPx >= 16;

    const hit = !isRegion ? inspectElementUnderPoint(e.clientX, e.clientY) : null;

    const anchor: ArtifactCommentAnchor = isRegion
      ? {
          x: Math.min(dragStart.x, endX) / Math.max(1, rect.width),
          y: Math.min(dragStart.y, endY) / Math.max(1, rect.height),
          width: wPx / Math.max(1, rect.width),
          height: hPx / Math.max(1, rect.height),
          space: "percent",
          elementLabel: "Selected region",
          pageId: activePageId,
        }
      : {
          x: endX / Math.max(1, rect.width),
          y: endY / Math.max(1, rect.height),
          space: "percent",
          elementId: hit?.id,
          elementLabel: hit?.label,
          pageId: activePageId,
        };

    setDragStart(null);
    setDragCurrent(null);
    setHoveredTarget(null);
    setDraftPin({ anchor });
    setDraftText("");
  };

  const handleSubmitDraft = async (sendToKarli: boolean) => {
    const clean = draftText.trim();
    if (!draftPin || !clean || draftSending) return;
    const mentionsKarli = sendToKarli || /@karli\b/i.test(clean);
    setDraftSending(true);
    try {
      const created = await onCreateComment({
        body: clean,
        quote: draftPin.anchor.elementLabel,
        anchor: toStorageAnchor(draftPin.anchor),
        sendToKarli: mentionsKarli,
      });
      setDraftPin(null);
      setDraftText("");
      onExitCommentMode();
      if (created) {
        onSelectComment(created.id);
      }
    } finally {
      setDraftSending(false);
    }
  };

  const handleSubmitReply = async (comment: ArtifactComment, sendToKarli: boolean) => {
    const clean = replyText.trim();
    if (!clean || replySending || !onUpdateComment) return;
    const mentionsKarli = sendToKarli || /@karli\b/i.test(clean);
    setReplySending(true);
    try {
      await onUpdateComment(comment.id, {
        addReply: {
          authorName: currentUserName,
          authorColor: "#0e9f84",
          body: clean,
        },
        ...(mentionsKarli ? { aiStatus: "working" as const } : {}),
      });
      setReplyText("");
      if (mentionsKarli) {
        onSendCommentToKarli(comment, clean);
      }
    } finally {
      setReplySending(false);
    }
  };

  const activeComment = visiblePins.find((c) => c.id === activeCommentId) ?? null;

  const computeCardPosition = (anchor: ArtifactCommentAnchor): React.CSSProperties => {
    const pinX = (anchor.width ? anchor.x + anchor.width : anchor.x) * 100;
    const pinY = anchor.y * 100;
    const openLeft = pinX > 58;
    const openUp = pinY > 62;
    return {
      left: openLeft ? undefined : `clamp(12px, calc(${pinX}% + 24px), calc(100% - 316px))`,
      right: openLeft ? `clamp(12px, calc(${100 - pinX}% + 24px), calc(100% - 316px))` : undefined,
      top: openUp ? undefined : `clamp(12px, calc(${pinY}% - 14px), calc(100% - 240px))`,
      bottom: openUp ? `clamp(12px, ${100 - pinY}%, calc(100% - 240px))` : undefined,
    };
  };

  return (
    <div
      ref={layerRef}
      className="karli-spatial-comments-layer"
      data-comment-mode={commentMode ? "true" : "false"}
      onPointerMove={handleOverlayPointerMove}
      onPointerDown={handleOverlayPointerDown}
      onPointerUp={handleOverlayPointerUp}
    >
      {/* Subtle banner while Comment Mode (C) is active */}
      {commentMode ? (
        <div className="karli-comment-mode-pill" role="status">
          <CommentGlassIcon size={13} />
          <span>Click anywhere or drag a region to comment</span>
          <span className="karli-comment-mode-kbd">Esc</span>
          <button
            type="button"
            className="karli-comment-mode-done"
            onClick={(e) => {
              e.stopPropagation();
              onExitCommentMode();
            }}
          >
            Done
          </button>
        </div>
      ) : null}

      {/* Hover target ring over canvas elements while placing a pin */}
      {commentMode && hoveredTarget ? (
        <div
          className="karli-comment-target-ring"
          style={{
            left: hoveredTarget.rect.left,
            top: hoveredTarget.rect.top,
            width: hoveredTarget.rect.width,
            height: hoveredTarget.rect.height,
          }}
        >
          <span className="karli-comment-target-chip">{hoveredTarget.label}</span>
        </div>
      ) : null}

      {/* Live drag rectangle when drawing a region comment */}
      {dragStart && dragCurrent ? (
        <div
          className="karli-comment-drag-area"
          style={{
            left: Math.min(dragStart.x, dragCurrent.x),
            top: Math.min(dragStart.y, dragCurrent.y),
            width: Math.abs(dragCurrent.x - dragStart.x),
            height: Math.abs(dragCurrent.y - dragStart.y),
          }}
        />
      ) : null}

      {/* Existing spatial regions + teardrop avatar pins */}
      {visiblePins.map((c, idx) => {
        const anchor = toLayerAnchor(c.anchor!);
        const isActive = c.id === activeCommentId;
        const isWorking = c.aiStatus === "working" || c.aiStatus === "queued";
        const replyCount = c.replies?.length ?? 0;

        return (
          <React.Fragment key={c.id}>
            {anchor.width && anchor.height ? (
              <div
                className="karli-comment-region-box"
                data-active={isActive ? "true" : "false"}
                data-resolved={c.resolved ? "true" : "false"}
                style={{
                  left: `${anchor.x * 100}%`,
                  top: `${anchor.y * 100}%`,
                  width: `${anchor.width * 100}%`,
                  height: `${anchor.height * 100}%`,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectComment(isActive ? null : c.id);
                }}
              />
            ) : null}

            <button
              type="button"
              data-comment-pin={isActive ? "open" : "rest"}
              data-resolved={c.resolved ? "true" : "false"}
              data-working={isWorking ? "true" : "false"}
              className="karli-comment-pin"
              style={{
                left: `${(anchor.width ? anchor.x + anchor.width : anchor.x) * 100}%`,
                top: `${anchor.y * 100}%`,
                ["--pin-color" as string]: c.authorColor || "#0e9f84",
              }}
              aria-label={`Comment from ${c.authorName}: ${c.body.slice(0, 60)}`}
              title={`${c.authorName}: ${c.body}`}
              onClick={(e) => {
                e.stopPropagation();
                setDraftPin(null);
                onSelectComment(isActive ? null : c.id);
              }}
            >
              <span className="karli-comment-pin-avatar">
                {isWorking ? <BrandGlassIcon size={12} /> : getInitial(c.authorName)}
              </span>
              {replyCount > 0 ? (
                <span className="karli-comment-pin-count">{replyCount + 1}</span>
              ) : (
                <span className="karli-comment-pin-index">{idx + 1}</span>
              )}
            </button>
          </React.Fragment>
        );
      })}

      {/* Draft pin & floating composer card */}
      {draftPin ? (
        <>
          {draftPin.anchor.width && draftPin.anchor.height ? (
            <div
              className="karli-comment-region-box"
              data-active="true"
              style={{
                left: `${draftPin.anchor.x * 100}%`,
                top: `${draftPin.anchor.y * 100}%`,
                width: `${draftPin.anchor.width * 100}%`,
                height: `${draftPin.anchor.height * 100}%`,
              }}
            />
          ) : null}
          <div
            className="karli-comment-pin karli-comment-pin-draft"
            data-comment-pin="draft"
            style={{
              left: `${(draftPin.anchor.width ? draftPin.anchor.x + draftPin.anchor.width : draftPin.anchor.x) * 100}%`,
              top: `${draftPin.anchor.y * 100}%`,
              ["--pin-color" as string]: "#0e9f84",
            }}
          >
            <span className="karli-comment-pin-avatar">{getInitial(currentUserName)}</span>
          </div>

          <div
            data-comment-card="draft"
            className="karli-comment-card"
            style={computeCardPosition(draftPin.anchor)}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="karli-comment-card-head">
              <span className="karli-comment-card-target">
                {draftPin.anchor.elementLabel || `Comment on ${artifactTitle}`}
              </span>
              <button
                type="button"
                aria-label="Discard comment"
                className="karli-comment-card-icon-btn"
                onClick={() => {
                  setDraftPin(null);
                  setDraftText("");
                }}
              >
                <CloseGlassIcon size={13} />
              </button>
            </div>
            <textarea
              autoFocus
              rows={2}
              className="karli-comment-card-input"
              placeholder="Add your comment"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmitDraft(false);
                }
              }}
            />
            <div className="karli-comment-card-foot">
              <button
                type="button"
                className="karli-comment-karli-btn"
                disabled={!draftText.trim() || draftSending}
                onClick={() => void handleSubmitDraft(true)}
                title="Post comment and send directly to Karli"
              >
                <BrandGlassIcon size={12} />
                <span>Send to Karli</span>
              </button>
              <button
                type="button"
                className="karli-comment-send-btn"
                disabled={!draftText.trim() || draftSending}
                onClick={() => void handleSubmitDraft(false)}
                aria-label="Post comment"
              >
                <SendGlassIcon size={13} />
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* Open Floating Comment Thread Card (300px Claude Desktop card) */}
      {activeComment && activeComment.anchor ? (
        <div
          data-comment-card="thread"
          className="karli-comment-card"
          style={computeCardPosition(toLayerAnchor(activeComment.anchor))}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="karli-comment-card-head">
            <div className="karli-comment-card-author">
              <span
                className="karli-comment-mini-avatar"
                style={{ background: activeComment.authorColor || "#0e9f84" }}
              >
                {getInitial(activeComment.authorName)}
              </span>
              <span className="karli-comment-card-name">{activeComment.authorName}</span>
              <span className="karli-comment-card-time">
                {formatRelativeTime(activeComment.createdAt)}
              </span>
            </div>
            <div className="karli-comment-card-tools">
              {onUpdateComment ? (
                <button
                  type="button"
                  className="karli-comment-card-icon-btn"
                  title={activeComment.resolved ? "Reopen thread" : "Resolve thread"}
                  aria-label={activeComment.resolved ? "Reopen" : "Resolve"}
                  onClick={() =>
                    void onUpdateComment(activeComment.id, {
                      resolved: !activeComment.resolved,
                    })
                  }
                >
                  <CheckGlassIcon size={13} />
                </button>
              ) : null}
              <div className="karli-comment-menu-wrap">
                <button
                  type="button"
                  className="karli-comment-card-icon-btn"
                  aria-label="Comment actions"
                  onClick={() =>
                    setMenuOpenFor((cur) => (cur === activeComment.id ? null : activeComment.id))
                  }
                >
                  <MoreDotsGlassIcon size={13} />
                </button>
                {menuOpenFor === activeComment.id ? (
                  <div className="karli-comment-card-menu" role="menu">
                    {onUpdateComment ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setEditingCommentId(activeComment.id);
                          setEditDraft(activeComment.body);
                          setMenuOpenFor(null);
                        }}
                      >
                        <RenameGlassIcon size={13} />
                        <span>Edit</span>
                      </button>
                    ) : null}
                    {onDeleteComment ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => {
                          setMenuOpenFor(null);
                          onSelectComment(null);
                          void onDeleteComment(activeComment.id);
                        }}
                      >
                        <TrashGlassIcon size={13} />
                        <span>Delete</span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Close comment"
                className="karli-comment-card-icon-btn"
                onClick={() => onSelectComment(null)}
              >
                <CloseGlassIcon size={13} />
              </button>
            </div>
          </div>

          {activeComment.anchor.elementLabel || activeComment.quote ? (
            <div className="karli-comment-card-context">
              {activeComment.anchor.elementLabel || activeComment.quote}
            </div>
          ) : null}

          {editingCommentId === activeComment.id ? (
            <form
              className="karli-comment-edit-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!editDraft.trim() || !onUpdateComment) return;
                void onUpdateComment(activeComment.id, { body: editDraft.trim() }).then(() =>
                  setEditingCommentId(null),
                );
              }}
            >
              <textarea
                autoFocus
                rows={2}
                className="karli-comment-card-input"
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
              />
              <div className="karli-comment-edit-btns">
                <button
                  type="button"
                  className="karli-studio-inline-btn"
                  onClick={() => setEditingCommentId(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="karli-studio-inline-brand-btn">
                  Save
                </button>
              </div>
            </form>
          ) : (
            <div className="karli-comment-card-body">{activeComment.body}</div>
          )}

          {/* Working status pill if Karli is acting on this thread */}
          {activeComment.aiStatus === "working" ? (
            <div className="karli-comment-ai-working">
              <BrandGlassIcon size={12} />
              <span>Karli is working on this…</span>
            </div>
          ) : null}

          {/* Reactions strip */}
          <div className="karli-comment-reactions-row">
            {(activeComment.reactions ?? []).map((r) => {
              const reacted = r.authors.includes(currentUserName);
              return (
                <button
                  key={r.emoji}
                  type="button"
                  className="karli-comment-reaction-chip"
                  data-reacted={reacted ? "true" : "false"}
                  onClick={() =>
                    void onUpdateComment?.(activeComment.id, {
                      toggleReaction: { emoji: r.emoji, authorName: currentUserName },
                    })
                  }
                >
                  <span>{r.emoji}</span>
                  <span>{r.authors.length}</span>
                </button>
              );
            })}
            <div className="karli-comment-quick-emojis">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`React with ${emoji}`}
                  className="karli-comment-emoji-btn"
                  onClick={() =>
                    void onUpdateComment?.(activeComment.id, {
                      toggleReaction: { emoji, authorName: currentUserName },
                    })
                  }
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Replies */}
          {(activeComment.replies ?? []).length > 0 ? (
            <div className="karli-comment-replies">
              {(activeComment.replies ?? []).map((rep) => (
                <div key={rep.id} className="karli-comment-reply-row">
                  <span
                    className="karli-comment-mini-avatar"
                    style={{ background: rep.authorColor || "#0e9f84" }}
                  >
                    {rep.authorName === "Karli" ? (
                      <BrandGlassIcon size={10} />
                    ) : (
                      getInitial(rep.authorName)
                    )}
                  </span>
                  <div className="karli-comment-reply-content">
                    <div className="karli-comment-reply-head">
                      <strong>{rep.authorName}</strong>
                      <span>{formatRelativeTime(rep.createdAt)}</span>
                    </div>
                    <p>{rep.body}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Action / Reply Footer */}
          {!disabled ? (
            <div className="karli-comment-reply-composer">
              <input
                type="text"
                placeholder="Reply"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmitReply(activeComment, false);
                  }
                }}
              />
              <button
                type="button"
                className="karli-comment-karli-icon"
                title="Send thread to Karli"
                aria-label="Send to Karli"
                onClick={() => {
                  if (replyText.trim()) {
                    void handleSubmitReply(activeComment, true);
                  } else {
                    void onUpdateComment?.(activeComment.id, { aiStatus: "working" });
                    onSendCommentToKarli(activeComment);
                  }
                }}
              >
                <BrandGlassIcon size={13} />
              </button>
              <button
                type="button"
                className="karli-comment-send-btn"
                disabled={!replyText.trim() || replySending}
                aria-label="Send reply"
                onClick={() => void handleSubmitReply(activeComment, false)}
              >
                <SendGlassIcon size={12} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
