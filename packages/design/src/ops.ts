import { clampBoardDim, isValidDesignId, nextBoardPlacement, slugifyBoardId } from "./model.js";
import type { DesignBoard, DesignCanvas, DesignNote, DesignOp } from "./types.js";

export type ApplyDesignResult =
  | {
      ok: true;
      canvas: DesignCanvas;
      revision: number;
      changed: string[];
      warnings: string[];
    }
  | {
      ok: false;
      refusal: string;
      detail: string;
      at?: number;
      revision: number;
    };

function cloneCanvas(c: DesignCanvas): DesignCanvas {
  return JSON.parse(JSON.stringify(c)) as DesignCanvas;
}

export function applyDesignOps(
  current: DesignCanvas,
  base: number,
  ops: DesignOp[],
): ApplyDesignResult {
  if (!Number.isFinite(base) || Math.floor(base) !== current.revision) {
    return {
      ok: false,
      refusal: "baseIsNotTheRevision",
      detail: `Your base (${base}) does not match the current revision (${current.revision}). Read the canvas again before updating.`,
      revision: current.revision,
    };
  }
  if (!Array.isArray(ops) || ops.length === 0) {
    return {
      ok: false,
      refusal: "noOps",
      detail: "Provide a non-empty `ops` array.",
      revision: current.revision,
    };
  }
  if (ops.length > 100) {
    return {
      ok: false,
      refusal: "tooManyOps",
      detail: "At most 100 ops per update.",
      revision: current.revision,
    };
  }

  const next = cloneCanvas(current);
  const changed: string[] = [];
  const warnings: string[] = [];
  const pageIds = new Set(next.pages.map((p) => p.id));

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op || typeof op !== "object" || typeof op.op !== "string") {
      return {
        ok: false,
        refusal: "invalidOp",
        detail: `Op at index ${i} is not a valid operation object.`,
        at: i,
        revision: current.revision,
      };
    }

    switch (op.op) {
      case "set_meta": {
        if (typeof op.title === "string" && op.title.trim()) {
          next.title = op.title.trim().slice(0, 120);
          changed.push(`meta:title`);
        }
        if (typeof op.sharedCss === "string") {
          next.sharedCss = op.sharedCss;
          changed.push(`meta:sharedCss`);
        }
        if (op.tokens && typeof op.tokens === "object") {
          next.tokens = {
            ...next.tokens,
            ...Object.fromEntries(
              Object.entries(op.tokens).filter(([, v]) => v !== undefined),
            ),
          };
          if (typeof next.tokens.radius === "number") {
            next.tokens.radius = Math.max(0, Math.min(48, Math.round(next.tokens.radius)));
          }
          changed.push(`meta:tokens`);
        }
        if (typeof op.activePageId === "string") {
          if (!pageIds.has(op.activePageId)) {
            return {
              ok: false,
              refusal: "noSuchPage",
              detail: `Page "${op.activePageId}" does not exist.`,
              at: i,
              revision: current.revision,
            };
          }
          next.activePageId = op.activePageId;
          changed.push(`meta:activePageId`);
        }
        if (op.launch && typeof op.launch === "object") {
          next.launch = op.launch;
          changed.push(`meta:launch`);
        }
        break;
      }

      case "add_page": {
        if (next.pages.length >= 40) {
          return {
            ok: false,
            refusal: "tooManyPages",
            detail: "A design canvas supports at most 40 pages.",
            at: i,
            revision: current.revision,
          };
        }
        const name = typeof op.name === "string" && op.name.trim() ? op.name.trim().slice(0, 80) : `Page ${next.pages.length + 1}`;
        const id =
          typeof op.id === "string" && isValidDesignId(op.id) && !pageIds.has(op.id)
            ? op.id
            : slugifyBoardId(op.id || name, pageIds);
        next.pages.push({ id, name });
        pageIds.add(id);
        if (op.activate) next.activePageId = id;
        changed.push(`page:+${id}`);
        break;
      }

      case "rename_page": {
        const page = next.pages.find((p) => p.id === op.id);
        if (!page) {
          return {
            ok: false,
            refusal: "noSuchPage",
            detail: `Page "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        if (typeof op.name !== "string" || !op.name.trim()) {
          return {
            ok: false,
            refusal: "invalidName",
            detail: "Page name cannot be empty.",
            at: i,
            revision: current.revision,
          };
        }
        page.name = op.name.trim().slice(0, 80);
        changed.push(`page:${op.id}`);
        break;
      }

      case "delete_page": {
        if (next.pages.length <= 1) {
          return {
            ok: false,
            refusal: "cannotDeleteLastPage",
            detail: "A design canvas must keep at least one page.",
            at: i,
            revision: current.revision,
          };
        }
        const idx = next.pages.findIndex((p) => p.id === op.id);
        if (idx === -1) {
          return {
            ok: false,
            refusal: "noSuchPage",
            detail: `Page "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        next.pages.splice(idx, 1);
        pageIds.delete(op.id);
        const fallbackPage = next.pages[Math.max(0, idx - 1)]!.id;
        if (next.activePageId === op.id) next.activePageId = fallbackPage;
        for (const bid of [...next.order]) {
          if (next.boards[bid]?.pageId === op.id) {
            delete next.boards[bid];
            next.order = next.order.filter((x) => x !== bid);
          }
        }
        for (const nid of Object.keys(next.notes)) {
          if (next.notes[nid]?.pageId === op.id) delete next.notes[nid];
        }
        changed.push(`page:-${op.id}`);
        break;
      }

      case "set_board": {
        if (typeof op.title !== "string" || !op.title.trim()) {
          return {
            ok: false,
            refusal: "invalidBoard",
            detail: "set_board requires a non-empty `title`.",
            at: i,
            revision: current.revision,
          };
        }
        if (typeof op.html !== "string") {
          return {
            ok: false,
            refusal: "invalidBoard",
            detail: "set_board requires `html` string.",
            at: i,
            revision: current.revision,
          };
        }
        const pageId = op.pageId && pageIds.has(op.pageId) ? op.pageId : next.activePageId;
        const id =
          typeof op.id === "string" && op.id.trim()
            ? isValidDesignId(op.id.trim())
              ? op.id.trim()
              : slugifyBoardId(op.id, Object.keys(next.boards))
            : slugifyBoardId(op.title, Object.keys(next.boards));
        const existing = next.boards[id];
        if (existing?.locked && op.locked !== false) {
          const moved =
            (typeof op.x === "number" && Math.round(op.x) !== existing.x) ||
            (typeof op.y === "number" && Math.round(op.y) !== existing.y) ||
            (typeof op.w === "number" && clampBoardDim(op.w, existing.w) !== existing.w) ||
            (typeof op.h === "number" && clampBoardDim(op.h, existing.h) !== existing.h);
          if (moved) {
            return {
              ok: false,
              refusal: "boardLocked",
              detail: `Artboard "${id}" is locked and cannot be moved or resized until unlocked.`,
              at: i,
              revision: current.revision,
            };
          }
        }
        const w = clampBoardDim(typeof op.w === "number" ? op.w : (existing?.w ?? 1280), 1280);
        const h = clampBoardDim(typeof op.h === "number" ? op.h : (existing?.h ?? 820), 820);
        const autoPos = existing ? { x: existing.x, y: existing.y } : nextBoardPlacement(next, pageId, w, h);
        const board: DesignBoard = {
          id,
          title: op.title.trim().slice(0, 120),
          pageId,
          x: typeof op.x === "number" && Number.isFinite(op.x) ? Math.round(op.x) : autoPos.x,
          y: typeof op.y === "number" && Number.isFinite(op.y) ? Math.round(op.y) : autoPos.y,
          w,
          h,
          html: op.html,
          ...(typeof op.css === "string" && op.css ? { css: op.css } : {}),
          ...(typeof op.radius === "number" && Number.isFinite(op.radius)
            ? { radius: Math.max(0, Math.min(80, Math.round(op.radius))) }
            : {}),
          ...(typeof op.background === "string" && op.background.trim() ? { background: op.background.trim() } : {}),
          ...(op.expand === "fill" ? { expand: "fill" } : {}),
          ...(op.isInteractive ? { isInteractive: true } : {}),
          ...(op.locked ? { locked: true } : {}),
          ...(Array.isArray(op.guides) && op.guides.length > 0 ? { guides: op.guides.slice(0, 6) } : {}),
        };
        next.boards[id] = board;
        if (!next.order.includes(id)) next.order.push(id);
        changed.push(`board:${existing ? "~" : "+"}${id}`);
        break;
      }

      case "update_board": {
        const board = next.boards[op.id];
        if (!board) {
          return {
            ok: false,
            refusal: "noSuchBoard",
            detail: `Artboard "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        const unlocking = op.locked === false;
        if (board.locked && !unlocking) {
          const wantsGeometry =
            (typeof op.x === "number" && Math.round(op.x) !== board.x) ||
            (typeof op.y === "number" && Math.round(op.y) !== board.y) ||
            (typeof op.w === "number" && clampBoardDim(op.w, board.w) !== board.w) ||
            (typeof op.h === "number" && clampBoardDim(op.h, board.h) !== board.h);
          if (wantsGeometry) {
            return {
              ok: false,
              refusal: "boardLocked",
              detail: `Artboard "${op.id}" is locked and cannot be moved or resized until unlocked.`,
              at: i,
              revision: current.revision,
            };
          }
        }
        if (typeof op.title === "string" && op.title.trim()) board.title = op.title.trim().slice(0, 120);
        if (typeof op.pageId === "string" && pageIds.has(op.pageId)) board.pageId = op.pageId;
        if (typeof op.x === "number" && Number.isFinite(op.x)) board.x = Math.round(op.x);
        if (typeof op.y === "number" && Number.isFinite(op.y)) board.y = Math.round(op.y);
        if (typeof op.w === "number" && Number.isFinite(op.w)) board.w = clampBoardDim(op.w, board.w);
        if (typeof op.h === "number" && Number.isFinite(op.h)) board.h = clampBoardDim(op.h, board.h);
        if (typeof op.html === "string") board.html = op.html;
        if (typeof op.css === "string") {
          if (op.css) board.css = op.css;
          else delete board.css;
        }
        if (op.radius === null) delete board.radius;
        else if (typeof op.radius === "number" && Number.isFinite(op.radius)) {
          board.radius = Math.max(0, Math.min(80, Math.round(op.radius)));
        }
        if (op.background === null) delete board.background;
        else if (typeof op.background === "string" && op.background.trim()) board.background = op.background.trim();
        if (op.expand === null) delete board.expand;
        else if (op.expand === "fill") board.expand = "fill";
        if (typeof op.isInteractive === "boolean") {
          if (op.isInteractive) board.isInteractive = true;
          else delete board.isInteractive;
        }
        if (typeof op.locked === "boolean") {
          if (op.locked) board.locked = true;
          else delete board.locked;
        }
        if (Array.isArray(op.guides)) {
          if (op.guides.length > 0) board.guides = op.guides.slice(0, 6);
          else delete board.guides;
        }
        changed.push(`board:~${op.id}`);
        break;
      }

      case "str_replace_board": {
        const board = next.boards[op.id];
        if (!board) {
          return {
            ok: false,
            refusal: "noSuchBoard",
            detail: `Artboard "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        const field = op.field === "css" ? "css" : "html";
        const source = field === "css" ? (board.css ?? "") : board.html;
        if (!op.old) {
          return {
            ok: false,
            refusal: "emptySearch",
            detail: "str_replace_board requires a non-empty `old` string.",
            at: i,
            revision: current.revision,
          };
        }
        const first = source.indexOf(op.old);
        if (first === -1) {
          return {
            ok: false,
            refusal: "notFound",
            detail: `Could not find \`old\` text in artboard "${op.id}" (${field}).`,
            at: i,
            revision: current.revision,
          };
        }
        const second = source.indexOf(op.old, first + op.old.length);
        if (second !== -1) {
          return {
            ok: false,
            refusal: "notUnique",
            detail: `\`old\` text appears more than once in artboard "${op.id}" (${field}); include more surrounding context.`,
            at: i,
            revision: current.revision,
          };
        }
        const replaced = source.slice(0, first) + op.new + source.slice(first + op.old.length);
        if (field === "css") board.css = replaced;
        else board.html = replaced;
        changed.push(`board:~${op.id}`);
        break;
      }

      case "delete_board": {
        const board = next.boards[op.id];
        if (!board) {
          return {
            ok: false,
            refusal: "noSuchBoard",
            detail: `Artboard "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        if (board.locked) {
          return {
            ok: false,
            refusal: "boardLocked",
            detail: `Artboard "${op.id}" is locked and cannot be deleted until unlocked.`,
            at: i,
            revision: current.revision,
          };
        }
        delete next.boards[op.id];
        next.order = next.order.filter((x) => x !== op.id);
        if (next.launch.view === "focused" && next.launch.boardId === op.id) {
          next.launch = { view: "canvas" };
        }
        changed.push(`board:-${op.id}`);
        break;
      }

      case "reorder_boards": {
        if (!Array.isArray(op.order)) {
          return {
            ok: false,
            refusal: "invalidOrder",
            detail: "reorder_boards requires an array of board ids.",
            at: i,
            revision: current.revision,
          };
        }
        const valid = op.order.filter((id) => Boolean(next.boards[id]));
        const rest = next.order.filter((id) => !valid.includes(id));
        next.order = [...valid, ...rest];
        changed.push(`order`);
        break;
      }

      case "set_note": {
        const pageId = op.pageId && pageIds.has(op.pageId) ? op.pageId : next.activePageId;
        const kind = op.kind ?? "sticky";
        const id =
          typeof op.id === "string" && isValidDesignId(op.id)
            ? op.id
            : slugifyBoardId(op.id || `${kind}-${Object.keys(next.notes).length + 1}`, Object.keys(next.notes));
        const existing = next.notes[id];
        const note: DesignNote = {
          id,
          pageId,
          kind,
          x: Math.round(op.x),
          y: Math.round(op.y),
          w: Math.max(40, Math.min(4000, Math.round(op.w ?? (kind === "title" ? 640 : 220)))),
          h: Math.max(24, Math.min(4000, Math.round(op.h ?? (kind === "title" ? 72 : 180)))),
          ...(typeof op.text === "string" ? { text: op.text } : {}),
          ...(typeof op.color === "string" ? { color: op.color } : {}),
          ...(typeof op.strokeColor === "string" ? { strokeColor: op.strokeColor } : {}),
          ...(typeof op.fontSize === "number" ? { fontSize: op.fontSize } : {}),
          ...(typeof op.bold === "boolean" ? { bold: op.bold } : {}),
          ...(typeof op.italic === "boolean" ? { italic: op.italic } : {}),
          ...(op.locked ? { locked: true } : {}),
          ...(typeof op.fromX === "number" ? { fromX: op.fromX } : {}),
          ...(typeof op.fromY === "number" ? { fromY: op.fromY } : {}),
          ...(typeof op.toX === "number" ? { toX: op.toX } : {}),
          ...(typeof op.toY === "number" ? { toY: op.toY } : {}),
          ...(typeof op.fromBoardId === "string" ? { fromBoardId: op.fromBoardId } : {}),
          ...(typeof op.toBoardId === "string" ? { toBoardId: op.toBoardId } : {}),
        };
        next.notes[id] = note;
        changed.push(`note:${existing ? "~" : "+"}${id}`);
        break;
      }

      case "update_note": {
        const note = next.notes[op.id];
        if (!note) {
          return {
            ok: false,
            refusal: "noSuchNote",
            detail: `Note "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        if (note.locked && op.locked !== false) {
          const moved =
            (typeof op.x === "number" && Math.round(op.x) !== note.x) ||
            (typeof op.y === "number" && Math.round(op.y) !== note.y);
          if (moved) {
            return {
              ok: false,
              refusal: "noteLocked",
              detail: `Note "${op.id}" is locked.`,
              at: i,
              revision: current.revision,
            };
          }
        }
        if (typeof op.pageId === "string" && pageIds.has(op.pageId)) note.pageId = op.pageId;
        if (typeof op.x === "number") note.x = Math.round(op.x);
        if (typeof op.y === "number") note.y = Math.round(op.y);
        if (typeof op.w === "number") note.w = Math.max(40, Math.min(4000, Math.round(op.w)));
        if (typeof op.h === "number") note.h = Math.max(24, Math.min(4000, Math.round(op.h)));
        if (typeof op.text === "string") note.text = op.text;
        if (typeof op.color === "string") note.color = op.color;
        if (typeof op.strokeColor === "string") note.strokeColor = op.strokeColor;
        if (typeof op.fontSize === "number") note.fontSize = op.fontSize;
        if (typeof op.bold === "boolean") note.bold = op.bold;
        if (typeof op.italic === "boolean") note.italic = op.italic;
        if (typeof op.locked === "boolean") {
          if (op.locked) note.locked = true;
          else delete note.locked;
        }
        if (typeof op.fromX === "number") note.fromX = op.fromX;
        if (typeof op.fromY === "number") note.fromY = op.fromY;
        if (typeof op.toX === "number") note.toX = op.toX;
        if (typeof op.toY === "number") note.toY = op.toY;
        if (op.fromBoardId === null) delete note.fromBoardId;
        else if (typeof op.fromBoardId === "string") note.fromBoardId = op.fromBoardId;
        if (op.toBoardId === null) delete note.toBoardId;
        else if (typeof op.toBoardId === "string") note.toBoardId = op.toBoardId;
        changed.push(`note:~${op.id}`);
        break;
      }

      case "delete_note": {
        const note = next.notes[op.id];
        if (!note) {
          return {
            ok: false,
            refusal: "noSuchNote",
            detail: `Note "${op.id}" does not exist.`,
            at: i,
            revision: current.revision,
          };
        }
        if (note.locked) {
          return {
            ok: false,
            refusal: "noteLocked",
            detail: `Note "${op.id}" is locked.`,
            at: i,
            revision: current.revision,
          };
        }
        delete next.notes[op.id];
        changed.push(`note:-${op.id}`);
        break;
      }

      default: {
        return {
          ok: false,
          refusal: "unknownOp",
          detail: `Unknown op "${String((op as { op?: unknown }).op)}".`,
          at: i,
          revision: current.revision,
        };
      }
    }
  }

  // Validate focused launch board if set
  if (next.launch.view === "focused" && !next.boards[next.launch.boardId]) {
    warnings.push(`Launch target board "${next.launch.boardId}" does not exist; resetting launch to canvas.`);
    next.launch = { view: "canvas" };
  }

  next.revision = current.revision + 1;
  return {
    ok: true,
    canvas: next,
    revision: next.revision,
    changed,
    warnings,
  };
}
