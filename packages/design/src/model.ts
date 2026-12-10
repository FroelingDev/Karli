import { DEFAULT_DESIGN_TOKENS } from "./presets.js";
import type {
  DesignBoard,
  DesignCanvas,
  DesignGuide,
  DesignLaunch,
  DesignNote,
  DesignNoteKind,
  DesignPage,
  DesignTokens,
  DetectedNavLink,
} from "./types.js";

const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const NOTE_KINDS = new Set<DesignNoteKind>(["sticky", "title", "text", "rect", "oval", "arrow"]);

export function clampBoardDim(v: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(40, Math.min(8000, Math.round(v)));
}

export function slugifyBoardId(raw: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const base =
    raw
      .trim()
      .toLowerCase()
      .replace(/\.dc\.html$/i, "")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "artboard";
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

export function isValidDesignId(id: string): boolean {
  return VALID_ID.test(id);
}

export function blankDesignCanvas(title = "Untitled"): DesignCanvas {
  return {
    v: 1,
    revision: 0,
    title: title.trim() || "Untitled",
    pages: [{ id: "page-1", name: "Page 1" }],
    activePageId: "page-1",
    launch: { view: "canvas" },
    boards: {},
    order: [],
    notes: {},
    tokens: { ...DEFAULT_DESIGN_TOKENS },
    sharedCss: "",
  };
}

function sanitizeGuide(raw: unknown): DesignGuide | null {
  if (typeof raw !== "object" || raw === null) return null;
  const g = raw as Record<string, unknown>;
  const kind = g.kind;
  if (kind !== "columns" && kind !== "rows" && kind !== "grid") return null;
  const out: DesignGuide = { kind };
  if (typeof g.count === "number" && Number.isFinite(g.count)) {
    out.count = Math.max(1, Math.min(48, Math.round(g.count)));
  }
  if (typeof g.gutter === "number" && Number.isFinite(g.gutter)) {
    out.gutter = Math.max(0, Math.min(400, Math.round(g.gutter)));
  }
  if (typeof g.margin === "number" && Number.isFinite(g.margin)) {
    out.margin = Math.max(0, Math.min(600, Math.round(g.margin)));
  }
  if (typeof g.size === "number" && Number.isFinite(g.size)) {
    out.size = Math.max(4, Math.min(256, Math.round(g.size)));
  }
  if (typeof g.color === "string" && g.color.trim()) {
    out.color = g.color.trim().slice(0, 64);
  }
  if (typeof g.hidden === "boolean") {
    out.hidden = g.hidden;
  }
  return out;
}

function sanitizeTokens(raw: unknown): DesignTokens {
  const src = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const str = (k: keyof DesignTokens, fallback: string) =>
    typeof src[k] === "string" && (src[k] as string).trim() ? (src[k] as string).trim() : fallback;
  const radius =
    typeof src.radius === "number" && Number.isFinite(src.radius)
      ? Math.max(0, Math.min(48, Math.round(src.radius)))
      : DEFAULT_DESIGN_TOKENS.radius;
  return {
    bg: str("bg", DEFAULT_DESIGN_TOKENS.bg),
    surface: str("surface", DEFAULT_DESIGN_TOKENS.surface),
    ink: str("ink", DEFAULT_DESIGN_TOKENS.ink),
    muted: str("muted", DEFAULT_DESIGN_TOKENS.muted),
    accent: str("accent", DEFAULT_DESIGN_TOKENS.accent),
    accentInk: str("accentInk", DEFAULT_DESIGN_TOKENS.accentInk),
    border: str("border", DEFAULT_DESIGN_TOKENS.border),
    radius,
    fontDisplay: str("fontDisplay", DEFAULT_DESIGN_TOKENS.fontDisplay),
    fontBody: str("fontBody", DEFAULT_DESIGN_TOKENS.fontBody),
    fontMono: str("fontMono", DEFAULT_DESIGN_TOKENS.fontMono),
  };
}

export function parseDesignCanvas(uiState?: Record<string, unknown> | null): DesignCanvas | null {
  const raw = uiState?.design;
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1 && typeof obj.boards !== "object") return null;

  const rawPages = Array.isArray(obj.pages) ? obj.pages : [];
  const pages: DesignPage[] = [];
  const pageIds = new Set<string>();
  for (const p of rawPages) {
    if (typeof p !== "object" || p === null) continue;
    const rec = p as Record<string, unknown>;
    const id = typeof rec.id === "string" && isValidDesignId(rec.id) ? rec.id : null;
    if (!id || pageIds.has(id)) continue;
    pageIds.add(id);
    pages.push({
      id,
      name: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 80) : id,
    });
  }
  if (pages.length === 0) {
    pages.push({ id: "page-1", name: "Page 1" });
    pageIds.add("page-1");
  }
  const firstPageId = pages[0]!.id;
  const activePageId =
    typeof obj.activePageId === "string" && pageIds.has(obj.activePageId) ? obj.activePageId : firstPageId;

  const boards: Record<string, DesignBoard> = {};
  const rawBoards = typeof obj.boards === "object" && obj.boards !== null ? (obj.boards as Record<string, unknown>) : {};
  for (const [key, val] of Object.entries(rawBoards)) {
    if (typeof val !== "object" || val === null) continue;
    const b = val as Record<string, unknown>;
    const id = typeof b.id === "string" && isValidDesignId(b.id) ? b.id : isValidDesignId(key) ? key : null;
    if (!id) continue;
    const pageId = typeof b.pageId === "string" && pageIds.has(b.pageId) ? b.pageId : firstPageId;
    const guides = Array.isArray(b.guides)
      ? b.guides.map(sanitizeGuide).filter((g): g is DesignGuide => g !== null).slice(0, 6)
      : undefined;
    boards[id] = {
      id,
      title: typeof b.title === "string" && b.title.trim() ? b.title.trim().slice(0, 120) : id,
      pageId,
      x: typeof b.x === "number" && Number.isFinite(b.x) ? Math.round(b.x) : 0,
      y: typeof b.y === "number" && Number.isFinite(b.y) ? Math.round(b.y) : 0,
      w: clampBoardDim(typeof b.w === "number" ? b.w : 1280, 1280),
      h: clampBoardDim(typeof b.h === "number" ? b.h : 820, 820),
      html: typeof b.html === "string" ? b.html : "",
      ...(typeof b.css === "string" && b.css ? { css: b.css } : {}),
      ...(typeof b.radius === "number" && Number.isFinite(b.radius)
        ? { radius: Math.max(0, Math.min(80, Math.round(b.radius))) }
        : {}),
      ...(typeof b.background === "string" && b.background.trim() ? { background: b.background.trim() } : {}),
      ...(b.expand === "fill" ? { expand: "fill" } : {}),
      ...(b.isInteractive === true ? { isInteractive: true } : {}),
      ...(b.locked === true ? { locked: true } : {}),
      ...(guides && guides.length > 0 ? { guides } : {}),
    };
  }

  const rawOrder = Array.isArray(obj.order) ? obj.order.filter((x): x is string => typeof x === "string") : [];
  const order: string[] = [];
  const seen = new Set<string>();
  for (const id of rawOrder) {
    if (boards[id] && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of Object.keys(boards)) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  const notes: Record<string, DesignNote> = {};
  const rawNotes = typeof obj.notes === "object" && obj.notes !== null ? (obj.notes as Record<string, unknown>) : {};
  for (const [key, val] of Object.entries(rawNotes)) {
    if (typeof val !== "object" || val === null) continue;
    const n = val as Record<string, unknown>;
    const id = typeof n.id === "string" && isValidDesignId(n.id) ? n.id : isValidDesignId(key) ? key : null;
    if (!id) continue;
    const kind: DesignNoteKind =
      typeof n.kind === "string" && NOTE_KINDS.has(n.kind as DesignNoteKind)
        ? (n.kind as DesignNoteKind)
        : "sticky";
    const pageId = typeof n.pageId === "string" && pageIds.has(n.pageId) ? n.pageId : firstPageId;
    notes[id] = {
      id,
      pageId,
      kind,
      x: typeof n.x === "number" && Number.isFinite(n.x) ? Math.round(n.x) : 0,
      y: typeof n.y === "number" && Number.isFinite(n.y) ? Math.round(n.y) : 0,
      w: typeof n.w === "number" && Number.isFinite(n.w) ? Math.max(40, Math.min(4000, Math.round(n.w))) : kind === "title" ? 640 : 220,
      h: typeof n.h === "number" && Number.isFinite(n.h) ? Math.max(24, Math.min(4000, Math.round(n.h))) : kind === "title" ? 72 : 180,
      ...(typeof n.text === "string" ? { text: n.text } : {}),
      ...(typeof n.color === "string" ? { color: n.color } : {}),
      ...(typeof n.strokeColor === "string" ? { strokeColor: n.strokeColor } : {}),
      ...(typeof n.fontSize === "number" && Number.isFinite(n.fontSize) ? { fontSize: n.fontSize } : {}),
      ...(typeof n.bold === "boolean" ? { bold: n.bold } : {}),
      ...(typeof n.italic === "boolean" ? { italic: n.italic } : {}),
      ...(n.locked === true ? { locked: true } : {}),
      ...(typeof n.fromX === "number" ? { fromX: n.fromX } : {}),
      ...(typeof n.fromY === "number" ? { fromY: n.fromY } : {}),
      ...(typeof n.toX === "number" ? { toX: n.toX } : {}),
      ...(typeof n.toY === "number" ? { toY: n.toY } : {}),
      ...(typeof n.fromBoardId === "string" ? { fromBoardId: n.fromBoardId } : {}),
      ...(typeof n.toBoardId === "string" ? { toBoardId: n.toBoardId } : {}),
    };
  }

  let launch: DesignLaunch = { view: "canvas" };
  if (typeof obj.launch === "object" && obj.launch !== null) {
    const l = obj.launch as Record<string, unknown>;
    if (l.view === "focused" && typeof l.boardId === "string" && boards[l.boardId]) {
      launch = { view: "focused", boardId: l.boardId };
    } else if (l.view === "canvas" && typeof l.pageId === "string" && pageIds.has(l.pageId)) {
      launch = { view: "canvas", pageId: l.pageId };
    }
  }

  return {
    v: 1,
    revision: typeof obj.revision === "number" && Number.isFinite(obj.revision) ? Math.max(0, Math.floor(obj.revision)) : 0,
    title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : "Untitled",
    pages,
    activePageId,
    launch,
    boards,
    order,
    notes,
    tokens: sanitizeTokens(obj.tokens),
    sharedCss: typeof obj.sharedCss === "string" ? obj.sharedCss : "",
  };
}

/** Places a new artboard cleanly to the right of existing boards on the same page (80px gap). */
export function nextBoardPlacement(
  canvas: DesignCanvas,
  pageId: string,
  _w: number,
  _h: number,
): { x: number; y: number } {
  const onPage = canvas.order
    .map((id) => canvas.boards[id])
    .filter((b): b is DesignBoard => Boolean(b && b.pageId === pageId));
  if (onPage.length === 0) return { x: 0, y: 0 };
  let rightMost = onPage[0]!;
  for (const b of onPage) {
    if (b.x + b.w > rightMost.x + rightMost.w) rightMost = b;
  }
  return { x: rightMost.x + rightMost.w + 80, y: rightMost.y };
}

/** Generates CSS custom properties injected into every artboard iframe. */
export function tokensToCssVars(tokens: DesignTokens): string {
  return [
    ":root {",
    `  --ds-bg: ${tokens.bg};`,
    `  --ds-surface: ${tokens.surface};`,
    `  --ds-ink: ${tokens.ink};`,
    `  --ds-muted: ${tokens.muted};`,
    `  --ds-accent: ${tokens.accent};`,
    `  --ds-accent-ink: ${tokens.accentInk};`,
    `  --ds-border: ${tokens.border};`,
    `  --ds-radius: ${tokens.radius}px;`,
    `  --ds-font-display: ${tokens.fontDisplay};`,
    `  --ds-font-body: ${tokens.fontBody};`,
    `  --ds-font-mono: ${tokens.fontMono};`,
    "}",
  ].join("\n");
}

/**
 * Extracts prototype navigation links declared in board HTML via:
 *   data-nav="targetBoardId"
 *   href="#artboard-targetBoardId"
 */
export function extractNavLinks(canvas: DesignCanvas, pageId?: string): DetectedNavLink[] {
  const links: DetectedNavLink[] = [];
  const seen = new Set<string>();
  const re = /(?:data-nav=["']([^"']+)["']|href=["']#artboard-([^"']+)["'])/gi;
  for (const id of canvas.order) {
    const board = canvas.boards[id];
    if (!board) continue;
    if (pageId && board.pageId !== pageId) continue;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(board.html)) !== null) {
      const target = (m[1] || m[2] || "").trim();
      if (!target || target === id || !canvas.boards[target]) continue;
      if (pageId && canvas.boards[target]!.pageId !== pageId) continue;
      const key = `${id}->${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({
        fromBoardId: id,
        toBoardId: target,
        label: canvas.boards[target]!.title,
      });
    }
  }
  return links;
}
