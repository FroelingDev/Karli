import * as React from "react";
import { ArrowLeft, ArrowsOutSimple, ArrowsInSimple, CaretLeft, CaretRight, X } from "@phosphor-icons/react";
import type { DesignBoard, DesignTokens } from "@karli/design";
import { buildArtboardSrcDoc } from "./designFrame.js";

export interface DesignFocusedViewProps {
  board: DesignBoard;
  allBoards: DesignBoard[];
  tokens: DesignTokens;
  sharedCss: string;
  history: string[];
  onNavigate: (boardId: string, pushHistory?: boolean) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Full-window interactive Play / Prototype mode.
 * Supports clickable `data-nav` links between artboards, fluid scrolling for `expand: "fill"` pages,
 * or centered device-framed scaling for mobile/poster/card artboards.
 */
export function DesignFocusedView({
  board,
  allBoards,
  tokens,
  sharedCss,
  history,
  onNavigate,
  onBack,
  onClose,
}: DesignFocusedViewProps): React.ReactElement {
  const [fitMode, setFitMode] = React.useState<"fit" | "actual">("fit");
  const stageRef = React.useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = React.useState({ w: 1200, h: 800 });

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  React.useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.__karliDesign !== 1 || d.boardId !== board.id) return;
      if (d.type === "nav" && typeof d.target === "string") {
        if (allBoards.some((b) => b.id === d.target)) {
          onNavigate(d.target, true);
        }
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [allBoards, board.id, onNavigate]);

  const srcDoc = React.useMemo(
    () => buildArtboardSrcDoc(board, tokens, sharedCss, "play"),
    [board, sharedCss, tokens],
  );

  const currentIdx = allBoards.findIndex((b) => b.id === board.id);
  const isFill = board.expand === "fill";
  const padX = 56;
  const padY = 48;
  const availW = Math.max(240, stageSize.w - padX * 2);
  const availH = Math.max(240, stageSize.h - padY * 2);
  const scale =
    !isFill && fitMode === "fit"
      ? Math.min(1, availW / board.w, availH / board.h)
      : 1;

  return (
    <div className="kd-focused-overlay" role="dialog" aria-label={`Playing ${board.title}`}>
      <div className="kd-focused-bar">
        <div className="kd-focused-bar-left">
          <button type="button" className="kd-focused-btn" onClick={onClose}>
            <X size={14} weight="bold" />
            <span>Canvas</span>
          </button>
          {history.length > 0 ? (
            <button type="button" className="kd-focused-btn" onClick={onBack} title="Previous screen">
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          ) : null}
        </div>

        <div className="kd-focused-bar-center">
          {allBoards.length > 1 ? (
            <button
              type="button"
              className="kd-focused-icon-btn"
              disabled={currentIdx <= 0}
              onClick={() => {
                if (currentIdx > 0) onNavigate(allBoards[currentIdx - 1]!.id, false);
              }}
              aria-label="Previous artboard"
            >
              <CaretLeft size={14} weight="bold" />
            </button>
          ) : null}
          <span className="kd-focused-title">{board.title}</span>
          <span className="kd-focused-dims">
            {board.w} × {board.h}
          </span>
          {allBoards.length > 1 ? (
            <button
              type="button"
              className="kd-focused-icon-btn"
              disabled={currentIdx >= allBoards.length - 1}
              onClick={() => {
                if (currentIdx < allBoards.length - 1) onNavigate(allBoards[currentIdx + 1]!.id, false);
              }}
              aria-label="Next artboard"
            >
              <CaretRight size={14} weight="bold" />
            </button>
          ) : null}
        </div>

        <div className="kd-focused-bar-right">
          {!isFill ? (
            <button
              type="button"
              className="kd-focused-btn"
              onClick={() => setFitMode((m) => (m === "fit" ? "actual" : "fit"))}
            >
              {fitMode === "fit" ? <ArrowsOutSimple size={14} /> : <ArrowsInSimple size={14} />}
              <span>{fitMode === "fit" ? "100%" : "Fit"}</span>
            </button>
          ) : null}
        </div>
      </div>

      <div ref={stageRef} className={isFill ? "kd-focused-stage kd-focused-fill" : "kd-focused-stage"}>
        {isFill ? (
          <iframe
            key={board.id}
            title={board.title}
            className="kd-focused-iframe-fill"
            sandbox="allow-scripts"
            srcDoc={srcDoc}
          />
        ) : (
          <div
            className="kd-focused-frame-shell"
            style={{
              width: `${Math.round(board.w * scale)}px`,
              height: `${Math.round(board.h * scale)}px`,
            }}
          >
            <div
              className="kd-focused-frame-inner"
              style={{
                width: `${board.w}px`,
                height: `${board.h}px`,
                borderRadius: `${board.radius ?? 12}px`,
                transform: `scale(${scale})`,
              }}
            >
              <iframe
                key={board.id}
                title={board.title}
                className="kd-focused-iframe"
                sandbox="allow-scripts"
                srcDoc={srcDoc}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
