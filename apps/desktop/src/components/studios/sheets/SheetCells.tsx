import * as React from "react";
import {
  cellKey,
  colToLetters,
  DEFAULT_FONT_SIZE,
  formatValue,
  isError,
  parseCols,
  parseRange,
  parseRows,
  type BorderLine,
  type Calc,
  type CellRecord,
  type ConditionalFormatEvaluator,
  type Dropdown,
  type Rect,
  type Scalar,
  type SheetData,
} from "@karli/sheets";
import { chipColors, autoTextOn, fillHex, fontHex } from "./sheetColors";
import { fontPx, GUTTER, HEADER, lineHeightPx, measureText, PAD_TOP, PAD_X, type Layout } from "./sheetLayout";

/* ------------------------------------------------------------------ tables */

export interface TableBand {
  id: string;
  c1: number;
  c2: number;
  h1: number;
  h2: number;
  /** Last body row (inclusive), or h2 when the table has no rows yet. */
  last: number;
  f1: number | null;
  f2: number | null;
}

/** Where each table's header and rows are (rows run down to the first blank row). */
export function tableBands(sheet: SheetData): TableBand[] {
  return (sheet.tables ?? []).flatMap((t) => {
    const cols = parseCols(t.columns);
    const head = parseRows(t.headerRows);
    if (!cols || !head) return [];
    const foot = t.footerRows ? parseRows(t.footerRows) : null;
    let last = head[1];
    const stop = foot ? foot[0] - 1 : sheet.rowCount - 1;
    for (let r = head[1] + 1; r <= stop; r++) {
      let filled = false;
      for (let c = cols[0]; c <= cols[1] && !filled; c++) {
        const rec = sheet.cells[cellKey(r, c)];
        if (rec && (rec.v !== undefined || rec.f !== undefined || rec.md !== undefined)) filled = true;
      }
      if (!filled && !foot) break;
      last = r;
    }
    return [{ id: t.id, c1: cols[0], c2: cols[1], h1: head[0], h2: head[1], last, f1: foot?.[0] ?? null, f2: foot?.[1] ?? null }];
  });
}

/* --------------------------------------------------------------- markdown */

function inlineMarkdown(md: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let i = 0;
  for (const m of md.matchAll(re)) {
    if (m.index! > last) out.push(md.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**") || t.startsWith("__")) out.push(<strong key={i++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("~~")) out.push(<s key={i++}>{t.slice(2, -2)}</s>);
    else if (t.startsWith("`")) out.push(<code key={i++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const lm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      out.push(
        <a key={i++} href={lm[2]} target="_blank" rel="noreferrer" className="sh-link">
          {lm[1]}
        </a>,
      );
    } else out.push(<em key={i++}>{t.slice(1, -1)}</em>);
    last = m.index! + t.length;
  }
  if (last < md.length) out.push(md.slice(last));
  return out;
}

function MarkdownText({ md }: { md: string }): React.ReactElement {
  const lines = md.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const bullet = /^\s*[-*]\s+/.exec(line);
        const num = /^\s*(\d+)\.\s+/.exec(line);
        const body = bullet ? line.slice(bullet[0].length) : num ? line.slice(num[0].length) : line;
        return (
          <React.Fragment key={i}>
            {i > 0 ? "\n" : null}
            {bullet ? "• " : num ? `${num[1]}. ` : null}
            {inlineMarkdown(body)}
          </React.Fragment>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------- cells */

export interface CellsContext {
  sheet: SheetData;
  si: number;
  calc: Calc;
  layout: Layout;
  dark: boolean;
  showFormulas: boolean;
  dropdowns: Record<string, Dropdown>;
  bands: TableBand[];
  /** Cell being typed in: its own text is hidden under the editor. */
  editingKey: string | null;
  merges: Rect[];
  condEval?: ConditionalFormatEvaluator | null;
}

function mixHex(a: string, b: string, t: number): string {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  const r = Math.round(pa[0]! + (pb[0]! - pa[0]!) * t);
  const g = Math.round(pa[1]! + (pb[1]! - pa[1]!) * t);
  const bl = Math.round(pa[2]! + (pb[2]! - pa[2]!) * t);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

const LINE_WIDTH: Record<string, number> = { thin: 1, medium: 2, thick: 3, dashed: 1, dotted: 1, double: 3 };
const LINE_STYLE: Record<string, string> = { thin: "solid", medium: "solid", thick: "solid", dashed: "dashed", dotted: "dotted", double: "double" };

function lineCss(line: BorderLine | undefined, dark: boolean, zoom: number): string | undefined {
  if (!line || line.kind !== "line") return undefined;
  const w = Math.max(1, Math.round(LINE_WIDTH[line.style]! * Math.min(1, zoom) * 10) / 10);
  const color = fontHex(line.color, dark) ?? (dark ? "rgba(255,255,255,0.8)" : "#0b0b0b");
  return `${w}px ${LINE_STYLE[line.style]} ${color}`;
}

function isBlankAt(ctx: CellsContext, row: number, col: number): boolean {
  const rec = ctx.sheet.cells[cellKey(row, col)];
  if (rec && (rec.v !== undefined || rec.f !== undefined || rec.md !== undefined || rec.cb || rec.dd)) return false;
  if (ctx.calc.spilledFrom(ctx.si, row, col)) return false;
  return !ctx.merges.some((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2);
}

function bandAt(bands: TableBand[], row: number, col: number): { band: TableBand; part: "head" | "body" | "foot" } | null {
  for (const b of bands) {
    if (col < b.c1 || col > b.c2) continue;
    if (row >= b.h1 && row <= b.h2) return { band: b, part: "head" };
    if (b.f1 !== null && b.f2 !== null && row >= b.f1 && row <= b.f2) return { band: b, part: "foot" };
    if (row > b.h2 && row <= b.last) return { band: b, part: "body" };
  }
  return null;
}

export interface CellLayerProps {
  ctx: CellsContext;
  rows: [number, number];
  cols: [number, number];
  /** Layer origin: what to add to colX / rowY. */
  ox: number;
  oy: number;
}

/** Grounds, borders and contents of a block of cells, positioned in a layer. */
export function CellLayer({ ctx, rows, cols, ox, oy }: CellLayerProps): React.ReactElement {
  const { sheet, si, calc, layout, dark, showFormulas } = ctx;
  const z = layout.zoom;
  const grounds: React.ReactNode[] = [];
  const borders: React.ReactNode[] = [];
  const contents: React.ReactNode[] = [];
  const [r1, r2] = rows;
  const [c1, c2] = cols;
  if (r2 < r1 || c2 < c1) return <></>;

  // Merges reaching into the block draw from their top-left cell.
  const anchors = new Map<string, Rect>();
  const covered = new Set<string>();
  for (const m of ctx.merges) {
    if (m.r2 < r1 || m.r1 > r2 || m.c2 < c1 || m.c1 > c2) continue;
    anchors.set(cellKey(m.r1, m.c1), m);
    for (let r = Math.max(m.r1, r1); r <= Math.min(m.r2, r2); r++)
      for (let c = Math.max(m.c1, c1); c <= Math.min(m.c2, c2); c++) if (r !== m.r1 || c !== m.c1) covered.add(cellKey(r, c));
  }
  const extraAnchors = [...anchors.entries()].filter(([, m]) => m.r1 < r1 || m.c1 < c1);

  const drawCell = (r: number, c: number, merge: Rect | undefined, hideRightLine: boolean, overflow: { left: number; right: number; cut: boolean } | null) => {
    const key = cellKey(r, c);
    const rec: CellRecord | undefined = sheet.cells[key];
    const x = ox + layout.colX[c]!;
    const y = oy + layout.rowY[r]!;
    const w = (merge ? layout.colX[merge.c2 + 1]! : layout.colX[c + 1]!) - layout.colX[c]!;
    const h = (merge ? layout.rowY[merge.r2 + 1]! : layout.rowY[r + 1]!) - layout.rowY[r]!;
    if (w <= 0 || h <= 0) return;
    const s = rec?.s;
    const cond = ctx.condEval?.evalCell(r, c) ?? null;
    const band = bandAt(ctx.bands, r, c);
    let fill = (cond?.fillColor ? fillHex(cond.fillColor, dark) : undefined) ?? fillHex(s?.fillColor, dark);
    if (cond?.scaleRatio !== undefined) {
      const lo = fillHex(cond.scaleMinColor, dark) ?? (dark ? "#4b2222" : "#fee2e2");
      const hi = fillHex(cond.scaleMaxColor, dark) ?? (dark ? "#164e3b" : "#bbf7d0");
      fill = mixHex(lo, hi, cond.scaleRatio);
    }
    const barBg =
      cond?.dataBarRatio !== undefined
        ? (() => {
            const cHex = fillHex(cond.dataBarColor, dark) ?? (dark ? "#165c50" : "#99f6e4");
            const pct = Math.round(cond.dataBarRatio * 100);
            return `linear-gradient(90deg, ${cHex} ${pct}%, ${fill ?? "transparent"} ${pct}%)`;
          })()
        : undefined;
    const headBand = band?.part === "head" && !fill && !barBg;
    const lineColor = fill
      ? `color-mix(in srgb, #0b0b0b 10%, ${fill})`
      : band?.part === "head" && r === band.band.h2
        ? "var(--sh-table-head-line)"
        : band && band.part !== "head"
          ? "var(--sh-table-row-line)"
          : sheet.gridlinesHidden
            ? "transparent"
            : "var(--sh-grid-line)";
    grounds.push(
      <div
        key={`g${key}`}
        className={headBand ? "sh-ground sh-ground-head" : "sh-ground"}
        style={{
          left: x,
          top: y,
          width: w,
          height: h,
          background: barBg ?? fill ?? undefined,
          borderRightColor: hideRightLine ? "transparent" : lineColor,
          borderBottomColor: lineColor,
        }}
      />,
    );
    // Own borders: right and bottom always; top and left unless the neighbour already draws them.
    const b = s?.border;
    if (b) {
      const above = r > 0 ? sheet.cells[cellKey(r - 1, c)]?.s?.border?.bottom : undefined;
      const left = c > 0 ? sheet.cells[cellKey(r, c - 1)]?.s?.border?.right : undefined;
      const top = above?.kind === "line" ? undefined : lineCss(b.top, dark, z);
      const lft = left?.kind === "line" ? undefined : lineCss(b.left, dark, z);
      const right = lineCss(b.right, dark, z);
      const bottom = lineCss(b.bottom, dark, z);
      if (top || lft || right || bottom)
        borders.push(
          <div
            key={`b${key}`}
            className="sh-border"
            style={{ left: x - 1, top: y - 1, width: w + 1, height: h + 1, borderTop: top, borderLeft: lft, borderRight: right, borderBottom: bottom }}
          />,
        );
    }

    if (ctx.editingKey === key) return;
    const v: Scalar = calc.value(si, r, c);
    const showFormula = showFormulas && rec?.f;
    if (v === null && !rec?.cb && !rec?.dd && !showFormula) return;

    const pt = s?.font?.size ?? DEFAULT_FONT_SIZE;
    const px = fontPx(pt) * z;
    const lh = lineHeightPx(pt) * z;
    const pattern = calc.effectivePattern(si, r, c);
    const style: React.CSSProperties = {
      left: x,
      top: y,
      width: w,
      height: h,
      fontSize: px,
      lineHeight: `${lh}px`,
      paddingTop: PAD_TOP * z,
      paddingLeft: PAD_X * z,
      paddingRight: PAD_X * z,
    };
    if (s?.font?.bold || cond?.bold) style.fontWeight = 600;
    if (s?.font?.italic) style.fontStyle = "italic";
    const deco = [s?.font?.underline && s.font.underline !== "none" ? "underline" : "", s?.font?.strikethrough ? "line-through" : ""].filter(Boolean).join(" ");
    if (deco) style.textDecoration = deco;
    if (s?.font?.underline === "double") style.textDecorationStyle = "double";
    const fontColor = (cond?.textColor ? fontHex(cond.textColor, dark) : undefined) ?? fontHex(s?.font?.color, dark);
    if (fontColor) style.color = fontColor;
    else if (fill) style.color = autoTextOn(fill);
    else if (band?.part === "head") style.color = "var(--sh-table-head-text)";
    if (band?.part === "head" && !s?.font?.bold) style.fontWeight = 600;
    const vert = s?.alignment?.vertical ?? "top";
    style.alignItems = vert === "center" ? "center" : vert === "bottom" ? "flex-end" : "flex-start";
    if (vert !== "top") style.paddingTop = 0;
    if (vert === "bottom") style.paddingBottom = 4 * z;

    // Checkbox
    if (rec?.cb && !showFormula) {
      const checked = v === true;
      contents.push(
        <div key={`c${key}`} className="sh-content sh-content-center" style={{ ...style, justifyContent: "center", alignItems: "center", paddingTop: 0 }}>
          <span className="sh-checkbox" data-checked={checked ? "true" : "false"} data-sh-checkbox={key} style={{ width: 16 * z, height: 16 * z }}>
            {checked ? (
              <svg viewBox="0 0 16 16" width={12 * z} height={12 * z} aria-hidden>
                <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : null}
          </span>
        </div>,
      );
      return;
    }

    // Dropdown chips
    if (rec?.dd && (typeof v === "string" || v === null) && !showFormula) {
      const dd = ctx.dropdowns[rec.dd];
      const labels = v === null ? [] : dd?.allowsSeveral ? v.split(",").map((p) => p.trim()).filter(Boolean) : [v];
      contents.push(
        <div key={`c${key}`} className="sh-content sh-content-chips" style={{ ...style, paddingRight: 22 * z }}>
          {labels.map((label) => {
            const opt = dd?.options.find((o) => o.label === label);
            const colors = chipColors(opt?.color, dark);
            return (
              <span
                key={label}
                className="sh-chip"
                style={{ background: colors?.bg, color: colors?.fg, fontSize: px * 0.92, height: Math.min(lh, h - 6 * z), paddingInline: 6 * z }}
              >
                {label}
              </span>
            );
          })}
          <span className="sh-chip-caret" data-sh-dropdown={key} style={{ right: 4 * z }} aria-hidden>
            <svg viewBox="0 0 12 12" width={10 * z} height={10 * z}>
              <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>,
      );
      return;
    }

    let text: string;
    let color: string | undefined;
    let numeric = false;
    if (showFormula) text = rec!.f!;
    else if (rec?.md !== undefined && rec.f === undefined) text = rec.md;
    else if (isError(v)) text = v.error;
    else {
      const shown = formatValue(v, pattern);
      text = shown.text;
      color = shown.color;
      numeric = typeof v === "number";
    }
    const err = !showFormula && isError(v);
    if (err) style.color = "var(--sh-danger)";
    else if (color) style.color = color;

    const horiz = s?.alignment?.horizontal ?? "general";
    const align = horiz === "general" ? (showFormula ? "left" : typeof v === "boolean" || err ? "center" : numeric ? "right" : "left") : horiz;
    style.justifyContent = align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start";
    style.textAlign = align as React.CSSProperties["textAlign"];
    const wrap = s?.alignment?.wrap ?? "overflow";
    let cls = "sh-content";
    if (wrap === "wrap") cls += " sh-content-wrap";
    if (numeric && !showFormula && wrap !== "wrap") {
      const tw = measureText(text, pt, Boolean(s?.font?.bold)) * z;
      if (tw > w - PAD_X * 2 * z) text = "#".repeat(Math.max(1, Math.floor((w - PAD_X * 2 * z) / (measureText("#", pt) * z))));
    }
    if (overflow && wrap === "overflow") {
      style.left = x - overflow.left;
      style.width = w + overflow.left + overflow.right;
      if (overflow.cut) cls += align === "right" ? " sh-fade-left" : " sh-fade-right";
    }
    contents.push(
      <div key={`c${key}`} className={cls} style={style}>
        {err ? <span className="sh-error-mark" aria-hidden /> : null}
        <span className="sh-text">{rec?.md !== undefined && rec.f === undefined && !showFormula ? <MarkdownText md={text} /> : text}</span>
      </div>,
    );
  };

  // Out-of-block merge anchors first, so their box sits under the block's own cells.
  for (const [k, m] of extraAnchors) {
    const [ar, ac] = k.split(":").map(Number) as [number, number];
    drawCell(ar, ac, m, false, null);
  }

  for (let r = r1; r <= r2; r++) {
    if (layout.rowY[r + 1] === layout.rowY[r]) continue;
    // Overflowing text runs into the empty cells beside it.
    const hideRight = new Set<number>();
    const overflow = new Map<number, { left: number; right: number; cut: boolean }>();
    for (let c = c1; c <= c2; c++) {
      const rec = sheet.cells[cellKey(r, c)];
      if (!rec || rec.cb || rec.dd || covered.has(cellKey(r, c)) || anchors.has(cellKey(r, c))) continue;
      const wrap = rec.s?.alignment?.wrap ?? "overflow";
      if (wrap !== "overflow") continue;
      const v = calc.value(si, r, c);
      if (typeof v !== "string" && !(showFormulas && rec.f)) continue;
      const text = showFormulas && rec.f ? rec.f : rec.md !== undefined ? rec.md : String(v);
      const pt = rec.s?.font?.size ?? DEFAULT_FONT_SIZE;
      const need = (measureText(text.split("\n")[0] ?? "", pt, Boolean(rec.s?.font?.bold)) + PAD_X * 2) * z;
      const own = layout.colX[c + 1]! - layout.colX[c]!;
      if (need <= own) continue;
      const horiz = rec.s?.alignment?.horizontal ?? "general";
      let extra = 0;
      let cut = false;
      if (horiz === "right") {
        let cc = c - 1;
        while (extra + own < need) {
          if (cc < c1 || !isBlankAt(ctx, r, cc)) {
            cut = true;
            break;
          }
          hideRight.add(cc);
          extra += layout.colX[cc + 1]! - layout.colX[cc]!;
          cc--;
        }
        overflow.set(c, { left: extra, right: 0, cut });
      } else if (horiz !== "center") {
        let cc = c + 1;
        while (extra + own < need) {
          if (cc > c2 || cc >= sheet.columnCount || !isBlankAt(ctx, r, cc)) {
            cut = true;
            break;
          }
          hideRight.add(cc - 1);
          extra += layout.colX[cc + 1]! - layout.colX[cc]!;
          cc++;
        }
        overflow.set(c, { left: 0, right: extra, cut });
      }
    }
    for (let c = c1; c <= c2; c++) {
      if (layout.colX[c + 1] === layout.colX[c]) continue;
      const key = cellKey(r, c);
      if (covered.has(key)) continue;
      drawCell(r, c, anchors.get(key), hideRight.has(c), overflow.get(c) ?? null);
    }
  }

  return (
    <>
      {grounds}
      {borders}
      {contents}
    </>
  );
}

/* ----------------------------------------------------------------- headers */

export interface HeaderProps {
  layout: Layout;
  from: number;
  to: number;
  origin: number;
  activeFrom: number[];
  activeTo: number[];
  /** Whole columns/rows are selected. */
  full: (i: number) => boolean;
  hidden: (i: number) => boolean;
}

export function ColumnHeaders({ layout, from, to, origin, activeFrom, activeTo, full }: HeaderProps): React.ReactElement {
  const out: React.ReactNode[] = [];
  for (let c = from; c <= to; c++) {
    const w = layout.colX[c + 1]! - layout.colX[c]!;
    if (w <= 0) continue;
    const active = activeFrom.some((a, i) => c >= a && c <= activeTo[i]!);
    out.push(
      <div
        key={c}
        className="sh-col-header"
        data-active={active ? (full(c) ? "full" : "true") : undefined}
        data-col={c}
        style={{ left: origin + layout.colX[c]!, width: w, height: HEADER }}
      >
        {colToLetters(c)}
        <span className="sh-resize-col" data-resize-col={c} />
      </div>,
    );
  }
  return <>{out}</>;
}

export function RowHeaders({ layout, from, to, origin, activeFrom, activeTo, full }: HeaderProps): React.ReactElement {
  const out: React.ReactNode[] = [];
  for (let r = from; r <= to; r++) {
    const h = layout.rowY[r + 1]! - layout.rowY[r]!;
    if (h <= 0) continue;
    const active = activeFrom.some((a, i) => r >= a && r <= activeTo[i]!);
    out.push(
      <div
        key={r}
        className="sh-row-header"
        data-active={active ? (full(r) ? "full" : "true") : undefined}
        data-row={r}
        style={{ top: origin + layout.rowY[r]!, height: h, width: GUTTER, lineHeight: `${Math.min(h, HEADER) - 1}px` }}
      >
        {r + 1}
        <span className="sh-resize-row" data-resize-row={r} />
      </div>,
    );
  }
  return <>{out}</>;
}

export function mergesOf(sheet: SheetData): Rect[] {
  return (sheet.merges ?? []).map((m) => parseRange(m)).filter((r): r is Rect => r !== null);
}
