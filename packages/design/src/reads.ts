import { DESIGN_GUIDE } from "./guide.js";
import { extractNavLinks } from "./model.js";
import type { DesignCanvas, DesignCheck } from "./types.js";

export interface DesignReadContext {
  check?: DesignCheck | null;
}

/** Answers a `karli_design_read` payload. */
export function designRead(
  canvas: DesignCanvas,
  payload: Record<string, unknown>,
  ctx: DesignReadContext = {},
): Record<string, unknown> {
  const kind = typeof payload.kind === "string" ? payload.kind : "overview";

  switch (kind) {
    case "guide":
      return {
        revision: canvas.revision,
        guide: DESIGN_GUIDE,
      };

    case "overview": {
      const boards = canvas.order
        .map((id) => canvas.boards[id])
        .filter((b): b is NonNullable<typeof b> => Boolean(b))
        .map((b) => ({
          id: b.id,
          title: b.title,
          pageId: b.pageId,
          x: b.x,
          y: b.y,
          w: b.w,
          h: b.h,
          ...(b.radius !== undefined ? { radius: b.radius } : {}),
          ...(b.background ? { background: b.background } : {}),
          ...(b.expand ? { expand: b.expand } : {}),
          ...(b.isInteractive ? { isInteractive: true } : {}),
          ...(b.locked ? { locked: true } : {}),
          ...(b.guides?.length ? { guidesCount: b.guides.length } : {}),
          htmlBytes: b.html.length,
        }));

      const notes = Object.values(canvas.notes).map((n) => ({
        id: n.id,
        pageId: n.pageId,
        kind: n.kind,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        ...(n.text ? { text: n.text.slice(0, 120) } : {}),
        ...(n.fromBoardId ? { fromBoardId: n.fromBoardId } : {}),
        ...(n.toBoardId ? { toBoardId: n.toBoardId } : {}),
      }));

      const check = ctx.check ?? null;
      const checkSummary = check
        ? {
            revision: check.revision,
            upToDate: check.revision === canvas.revision,
            mode: check.mode,
            selectedBoardIds: check.selectedBoardIds,
            selectedElement: check.selectedElement ?? null,
            erroredBoards: Object.values(check.boards)
              .filter((b) => b.status === "error")
              .map((b) => ({ boardId: b.boardId, errors: b.errors })),
          }
        : null;

      return {
        revision: canvas.revision,
        title: canvas.title,
        pages: canvas.pages,
        activePageId: canvas.activePageId,
        launch: canvas.launch,
        tokens: canvas.tokens,
        sharedCssBytes: canvas.sharedCss.length,
        boards,
        navLinks: extractNavLinks(canvas),
        notes,
        check: checkSummary,
      };
    }

    case "get_board": {
      const id = typeof payload.id === "string" ? payload.id : "";
      const board = canvas.boards[id];
      if (!board) {
        return {
          revision: canvas.revision,
          refusal: "noSuchBoard",
          detail: `No artboard with id "${id}". Available: ${canvas.order.join(", ") || "(none)"}.`,
        };
      }
      return {
        revision: canvas.revision,
        board,
      };
    }

    case "get_tokens":
      return {
        revision: canvas.revision,
        tokens: canvas.tokens,
        sharedCss: canvas.sharedCss,
      };

    case "check": {
      const check = ctx.check ?? null;
      if (!check) {
        return {
          revision: canvas.revision,
          check: null,
          note: "No live browser check has been reported yet (the Design studio may not be open).",
        };
      }
      return {
        revision: canvas.revision,
        upToDate: check.revision === canvas.revision,
        check,
      };
    }

    default:
      return {
        revision: canvas.revision,
        refusal: "unknownKind",
        detail: `Unknown read kind "${kind}". Use: guide, overview, get_board, get_tokens, check.`,
      };
  }
}
