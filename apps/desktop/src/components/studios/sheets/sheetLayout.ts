import {
  cellKey,
  DEFAULT_COL_WIDTH,
  DEFAULT_FONT_SIZE,
  formatValue,
  isColHidden,
  isError,
  isRowHidden,
  parseKey,
  parseRange,
  stripMarkdown,
  type Calc,
  type Rect,
  type SheetData,
} from "@karli/sheets";

export const GUTTER = 48;
export const HEADER = 28;
export const PAD_X = 6;
export const PAD_TOP = 5;

/** Text px for a point size (10pt → 13px). */
export function fontPx(pt: number): number {
  return Math.round((13 * pt) / 10);
}

export function lineHeightPx(pt: number): number {
  return Math.max(18, Math.ceil(1.3 * fontPx(pt)));
}

/** A row tall enough for one line of `pt` text. */
export function rowHeightFor(pt: number): number {
  return Math.min(2000, 5 + lineHeightPx(pt) + 4 + 1);
}

export const FONT_STACK = `"Anthropic Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif`;

let measureCtx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();

/** Text width in px (unzoomed). */
export function measureText(text: string, pt: number, bold = false, italic = false): number {
  const key = `${pt}|${bold ? 1 : 0}${italic ? 1 : 0}|${text}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement("canvas").getContext("2d");
  let w = text.length * 7;
  if (measureCtx) {
    measureCtx.font = `${italic ? "italic " : ""}${bold ? "600 " : ""}${fontPx(pt)}px ${FONT_STACK}`;
    w = measureCtx.measureText(text).width;
  }
  if (widthCache.size > 20_000) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

/** Lines `text` wraps into at `width`. */
export function wrapLines(text: string, width: number, pt: number, bold: boolean): number {
  let lines = 0;
  for (const para of text.split("\n")) {
    let line = 0;
    lines += 1;
    for (const word of para.split(/(\s+)/)) {
      const w = measureText(word, pt, bold);
      if (line + w > width && line > 0 && word.trim()) {
        lines += 1;
        line = w;
      } else line += w;
    }
  }
  return lines;
}

export interface Layout {
  /** Prefix sums: colX[c] is column c's left edge (zoomed, without the gutter). */
  colX: Float64Array;
  rowY: Float64Array;
  zoom: number;
  frozenRows: number;
  frozenCols: number;
  frozenW: number;
  frozenH: number;
  totalW: number;
  totalH: number;
}

/** Row heights that differ from the default: manual, bigger fonts, wrapped text. */
export function autoRowHeights(sheet: SheetData, calc: Calc, si: number, defaultRow: number): Map<number, number> {
  const out = new Map<number, number>();
  const merged = (sheet.merges ?? []).map((m) => parseRange(m)).filter((r): r is Rect => r !== null);
  for (const [key, rec] of Object.entries(sheet.cells)) {
    const s = rec.s;
    const size = s?.font?.size ?? DEFAULT_FONT_SIZE;
    const wrap = s?.alignment?.wrap === "wrap";
    if (size === DEFAULT_FONT_SIZE && !wrap) continue;
    const { row, col } = parseKey(key);
    if (sheet.rowHeights?.[String(row)] !== undefined) continue;
    if (merged.some((m) => m.r1 !== m.r2 && row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2)) continue;
    let h = Math.max(defaultRow, rowHeightFor(size));
    if (wrap) {
      const v = calc.value(si, row, col);
      if (v !== null) {
        const text = rec.md !== undefined ? stripMarkdown(rec.md) : formatValue(v, calc.effectivePattern(si, row, col)).text;
        const width = (sheet.colWidths?.[String(col)] ?? DEFAULT_COL_WIDTH) - PAD_X * 2;
        const lines = wrapLines(text, width, size, Boolean(s?.font?.bold));
        h = Math.max(h, Math.min(2000, PAD_TOP + lines * lineHeightPx(size) + 5));
      }
    }
    if (h !== defaultRow) out.set(row, Math.max(out.get(row) ?? 0, h));
  }
  return out;
}

export function buildLayout(
  sheet: SheetData,
  auto: Map<number, number>,
  zoom: number,
  defaultRow: number,
  hiddenRows?: Set<number>,
): Layout {
  const cols = sheet.columnCount;
  const rows = sheet.rowCount;
  const colX = new Float64Array(cols + 1);
  for (let c = 0; c < cols; c++) {
    const w = isColHidden(sheet, c) ? 0 : (sheet.colWidths?.[String(c)] ?? DEFAULT_COL_WIDTH) * zoom;
    colX[c + 1] = colX[c]! + w;
  }
  const rowY = new Float64Array(rows + 1);
  for (let r = 0; r < rows; r++) {
    const h =
      isRowHidden(sheet, r) || hiddenRows?.has(r)
        ? 0
        : (sheet.rowHeights?.[String(r)] ?? auto.get(r) ?? defaultRow) * zoom;
    rowY[r + 1] = rowY[r]! + h;
  }
  const frozenRows = Math.min(sheet.frozenRows ?? 0, rows);
  const frozenCols = Math.min(sheet.frozenCols ?? 0, cols);
  return {
    colX,
    rowY,
    zoom,
    frozenRows,
    frozenCols,
    frozenW: colX[frozenCols]!,
    frozenH: rowY[frozenRows]!,
    totalW: colX[cols]!,
    totalH: rowY[rows]!,
  };
}

/** Index whose span holds `x` (clamped). */
export function indexAt(prefix: Float64Array, x: number): number {
  const n = prefix.length - 1;
  if (x <= 0) return 0;
  if (x >= prefix[n]!) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (prefix[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  // skip zero-size (hidden) entries
  while (lo < n - 1 && prefix[lo + 1] === prefix[lo]) lo++;
  return lo;
}

export interface Viewport {
  scrollLeft: number;
  scrollTop: number;
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Which edges are the rectangle's own (not cut by a frozen boundary or the view). */
  edges: { top: boolean; right: boolean; bottom: boolean; left: boolean };
}

/** Viewport x of a content x (without gutter) for frozen or scrolling columns. */
function spans(
  prefix: Float64Array,
  a: number,
  b: number,
  frozen: number,
  frozenSize: number,
  scroll: number,
  head: number,
  view: number,
): Array<{ start: number; end: number; cutStart: boolean; cutEnd: boolean }> {
  const out: Array<{ start: number; end: number; cutStart: boolean; cutEnd: boolean }> = [];
  if (a < frozen) {
    const e = Math.min(b, frozen - 1);
    out.push({ start: head + prefix[a]!, end: head + prefix[e + 1]!, cutStart: false, cutEnd: e < b });
  }
  if (b >= frozen) {
    const s = Math.max(a, frozen);
    const lo = head + frozenSize;
    const rawStart = head + prefix[s]! - scroll;
    const rawEnd = head + prefix[b + 1]! - scroll;
    const start = Math.max(lo, rawStart);
    const end = Math.min(view, rawEnd);
    if (end > start) out.push({ start, end, cutStart: s > a || rawStart < lo, cutEnd: rawEnd > view });
  }
  return out;
}

/** The on-screen pieces of a cell rectangle (split at frozen boundaries, clipped to the view). */
export function rectBoxes(layout: Layout, vp: Viewport, rect: Rect): Box[] {
  const xs = spans(layout.colX, rect.c1, rect.c2, layout.frozenCols, layout.frozenW, vp.scrollLeft, GUTTER, vp.width);
  const ys = spans(layout.rowY, rect.r1, rect.r2, layout.frozenRows, layout.frozenH, vp.scrollTop, HEADER, vp.height);
  const out: Box[] = [];
  for (const y of ys)
    for (const x of xs) {
      if (x.end <= x.start || y.end <= y.start) continue;
      out.push({
        left: x.start,
        top: y.start,
        width: x.end - x.start,
        height: y.end - y.start,
        edges: { top: !y.cutStart, bottom: !y.cutEnd, left: !x.cutStart, right: !x.cutEnd },
      });
    }
  return out;
}

/** The cell under a viewport point, or a header hit. */
export function hitTest(
  layout: Layout,
  vp: Viewport,
  x: number,
  y: number,
): { row: number; col: number; inColHeader: boolean; inRowHeader: boolean } {
  const cx = x - GUTTER;
  const cy = y - HEADER;
  const contentX = cx < layout.frozenW ? cx : cx + vp.scrollLeft;
  const contentY = cy < layout.frozenH ? cy : cy + vp.scrollTop;
  return {
    col: indexAt(layout.colX, Math.max(0, contentX)),
    row: indexAt(layout.rowY, Math.max(0, contentY)),
    inColHeader: y < HEADER,
    inRowHeader: x < GUTTER,
  };
}

/** First and last scrolling row and column in view. */
export function visibleRange(layout: Layout, vp: Viewport): { r1: number; r2: number; c1: number; c2: number } {
  const n = layout.rowY.length - 1;
  const m = layout.colX.length - 1;
  const r1 = Math.max(layout.frozenRows, indexAt(layout.rowY, vp.scrollTop + layout.frozenH));
  const r2 = Math.min(n - 1, indexAt(layout.rowY, vp.scrollTop + vp.height - HEADER) + 1);
  const c1 = Math.max(layout.frozenCols, indexAt(layout.colX, vp.scrollLeft + layout.frozenW));
  const c2 = Math.min(m - 1, indexAt(layout.colX, vp.scrollLeft + vp.width - GUTTER) + 1);
  return { r1, r2, c1, c2 };
}

/** The value as the cell shows it, for the selection figures and fitting. */
export function shownText(calc: Calc, si: number, row: number, col: number): string {
  const v = calc.value(si, row, col);
  if (v === null) return "";
  if (isError(v)) return v.error;
  return formatValue(v, calc.effectivePattern(si, row, col)).text;
}

export function keyOf(row: number, col: number): string {
  return cellKey(row, col);
}

export type Quadrant = "main" | "top" | "left" | "corner";

export const LAYER_ORIGIN: Record<Quadrant, { ox: number; oy: number }> = {
  main: { ox: GUTTER, oy: HEADER },
  top: { ox: GUTTER, oy: 0 },
  left: { ox: 0, oy: HEADER },
  corner: { ox: 0, oy: 0 },
};

export interface Piece extends Box {
  quadrant: Quadrant;
}

/** A rectangle split at the frozen boundaries, in each layer's own coordinates. */
export function rectPieces(layout: Layout, rect: Rect): Piece[] {
  const fr = layout.frozenRows;
  const fc = layout.frozenCols;
  const rowParts: Array<{ a: number; b: number; frozen: boolean }> = [];
  if (rect.r1 < fr) rowParts.push({ a: rect.r1, b: Math.min(rect.r2, fr - 1), frozen: true });
  if (rect.r2 >= fr) rowParts.push({ a: Math.max(rect.r1, fr), b: rect.r2, frozen: false });
  const colParts: Array<{ a: number; b: number; frozen: boolean }> = [];
  if (rect.c1 < fc) colParts.push({ a: rect.c1, b: Math.min(rect.c2, fc - 1), frozen: true });
  if (rect.c2 >= fc) colParts.push({ a: Math.max(rect.c1, fc), b: rect.c2, frozen: false });
  const out: Piece[] = [];
  for (const rp of rowParts)
    for (const cp of colParts) {
      const quadrant: Quadrant = rp.frozen ? (cp.frozen ? "corner" : "top") : cp.frozen ? "left" : "main";
      const { ox, oy } = LAYER_ORIGIN[quadrant];
      const left = ox + layout.colX[cp.a]!;
      const top = oy + layout.rowY[rp.a]!;
      const width = layout.colX[cp.b + 1]! - layout.colX[cp.a]!;
      const height = layout.rowY[rp.b + 1]! - layout.rowY[rp.a]!;
      if (width <= 0 || height <= 0) continue;
      out.push({
        quadrant,
        left,
        top,
        width,
        height,
        edges: { top: rp.a === rect.r1, bottom: rp.b === rect.r2, left: cp.a === rect.c1, right: cp.b === rect.c2 },
      });
    }
  return out;
}
