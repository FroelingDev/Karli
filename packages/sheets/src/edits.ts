import {
  addrToA1,
  cellKey,
  colToLetters,
  lettersToCol,
  normalizeRect,
  parseCell,
  parseCols,
  parseKey,
  parseRange,
  parseRows,
  quoteSheetName,
  rectToA1,
  rectsIntersect,
  type Rect,
} from "./address.js";
import { Calc, stripMarkdown } from "./calc.js";
import {
  deleteSheetRefs,
  renameSheetRefs,
  shiftForCopy,
  shiftForDelete,
  shiftForInsert,
  shiftForMove,
  transformRefs,
  type RefInfo,
} from "./formula/refs.js";
import { sortCompare } from "./formula/values.js";
import { blankSheet, DEFAULT_COL_WIDTH, DEFAULT_FONT_SIZE, hasContent, newId } from "./model.js";
import { formatValue, isValidPattern } from "./numfmt.js";
import type {
  BorderLine,
  CellFormat,
  CellRecord,
  CellTable,
  ConditionalFormatKind,
  ConditionalFormatRule,
  DropdownOption,
  RowColGroup,
  Scalar,
  SheetChart,
  SheetChartType,
  SheetColor,
  SheetData,
  SheetFilter,
  Workbook,
} from "./types.js";
import { dateToSerial, isDatePattern, parseDateTime, parseTyped, timeToSerial } from "./values.js";

/* ------------------------------------------------------------------ types */

export type Edit = { kind: string } & Record<string, unknown>;

export interface EditChange {
  sheetId: string;
  /** What changed, as A1 ranges (for the page to mark). */
  ranges: string[];
}

export interface ApplyOk {
  ok: true;
  workbook: Workbook;
  revision: number;
  changes: EditChange[];
  changedNothing?: number[];
}

export interface ApplyRefused {
  ok: false;
  refusal: string;
  detail: string;
  editIndex?: number;
  address?: string;
  range?: string;
}

export type ApplyResult = ApplyOk | ApplyRefused;

export interface ApplyOptions {
  /** Width in px of `text` at `sizePt` (for fitColumns). */
  measureText?: (text: string, sizePt: number, bold: boolean) => number;
  /** Skip the revision check (the page's own edits). */
  force?: boolean;
}

class Refusal extends Error {
  constructor(
    readonly refusal: string,
    detail: string,
    readonly extra: { address?: string; range?: string } = {},
  ) {
    super(detail);
  }
}

function refuse(refusal: string, detail: string, extra?: { address?: string; range?: string }): never {
  throw new Refusal(refusal, detail, extra);
}

/* ---------------------------------------------------------------- helpers */

const STD_HUES = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "magenta"];
const STD_SHADES = [100, 200, 300, 400, 600, 800];

function checkColor(c: unknown, where: string): SheetColor {
  const o = c as SheetColor;
  if (!o || typeof o !== "object") refuse("badColor", `${where}: a color is {"kind":"none"}, {"kind":"standard","hue","shade"} or {"kind":"rgb","hex"}.`);
  if (o.kind === "none") return o;
  if (o.kind === "standard") {
    if (!STD_HUES.includes(o.hue) || !STD_SHADES.includes(o.shade))
      refuse("badColor", `${where}: hue is one of ${STD_HUES.join(", ")} and shade one of ${STD_SHADES.join(", ")}.`);
    return { kind: "standard", hue: o.hue, shade: o.shade };
  }
  if (o.kind === "rgb") {
    if (typeof o.hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(o.hex)) refuse("badColor", `${where}: hex is # and six digits.`);
    return { kind: "rgb", hex: o.hex.toLowerCase() };
  }
  return refuse("badColor", `${where}: unknown color kind.`);
}

function str(v: unknown, key: string): string {
  if (typeof v !== "string" || !v) refuse("missingKey", `"${key}" must be a non-empty string.`);
  return v as string;
}

function rangeOf(text: unknown, key = "range"): Rect {
  const r = parseRange(str(text, key));
  if (!r) refuse("badRange", `"${String(text)}" is not a range such as A1:C4 or B2.`);
  return r!;
}

function rowsOf(text: unknown): [number, number] {
  const r = typeof text === "number" ? ([text - 1, text - 1] as [number, number]) : parseRows(str(text, "rows"));
  if (!r || r[0] < 0) refuse("badRows", `"${String(text)}" is not rows such as 3:4 or 3.`);
  return r!;
}

function colsOf(text: unknown): [number, number] {
  const r = parseCols(str(text, "columns"));
  if (!r) refuse("badColumns", `"${String(text)}" is not columns such as B:C or B.`);
  return r!;
}

function deepMerge<T extends object>(base: T | undefined, patch: Partial<T>): T {
  const out: Record<string, unknown> = { ...(base ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === "object" && !Array.isArray(v) && !("kind" in (v as object))) {
      out[k] = deepMerge(out[k] as object | undefined, v as object);
    } else out[k] = v;
  }
  return out as T;
}

/** Drops parts of a format that equal a never-formatted cell. */
export function pruneFormat(f: CellFormat | undefined): CellFormat | undefined {
  if (!f) return undefined;
  const out: CellFormat = {};
  if (f.font) {
    const font = { ...f.font };
    if (font.bold === false) delete font.bold;
    if (font.italic === false) delete font.italic;
    if (font.strikethrough === false) delete font.strikethrough;
    if (font.underline === "none") delete font.underline;
    if (font.size === DEFAULT_FONT_SIZE) delete font.size;
    if (font.color?.kind === "none") delete font.color;
    if (Object.keys(font).length) out.font = font;
  }
  if (f.alignment) {
    const a = { ...f.alignment };
    if (a.horizontal === "general") delete a.horizontal;
    if (a.vertical === "top") delete a.vertical;
    if (a.wrap === "overflow") delete a.wrap;
    if (Object.keys(a).length) out.alignment = a;
  }
  if (f.fillColor && f.fillColor.kind !== "none") out.fillColor = f.fillColor;
  if (f.numberFormat && f.numberFormat.pattern !== "General") out.numberFormat = f.numberFormat;
  if (f.border) {
    const b: Record<string, BorderLine> = {};
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const line = f.border[side];
      if (line && line.kind !== "none") b[side] = line;
    }
    if (Object.keys(b).length) out.border = b;
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanRecord(rec: CellRecord): CellRecord | undefined {
  if (rec.s) {
    const s = pruneFormat(rec.s);
    if (s) rec.s = s;
    else delete rec.s;
  }
  return Object.keys(rec).length ? rec : undefined;
}

/* --------------------------------------------------------------- the editor */

class Editor {
  wb: Workbook;
  changes = new Map<string, string[]>();
  private calc: Calc | null = null;

  constructor(
    wb: Workbook,
    readonly opts: ApplyOptions,
  ) {
    this.wb = wb;
  }

  calcNow(): Calc {
    this.calc ??= new Calc(this.wb);
    return this.calc;
  }

  dirty(): void {
    this.calc = null;
  }

  mark(sheet: SheetData, range: string): void {
    const list = this.changes.get(sheet.id) ?? [];
    if (list.length < 200) list.push(range);
    this.changes.set(sheet.id, list);
  }

  sheet(name: unknown): SheetData {
    const n = str(name, "sheet");
    const s = this.wb.sheets.find((x) => x.name.toLowerCase() === n.toLowerCase());
    if (!s) refuse("noSuchSheet", `There is no sheet named "${n}". Sheets: ${this.wb.sheets.map((x) => x.name).join(", ")}.`);
    return s!;
  }

  nextSeq(): number {
    this.wb.seq = (this.wb.seq ?? 0) + 1;
    return this.wb.seq;
  }

  /** Grows the sheet so `rect` fits. */
  grow(sheet: SheetData, rect: Rect): void {
    if (rect.r2 + 1 > sheet.rowCount) sheet.rowCount = rect.r2 + 1;
    if (rect.c2 + 1 > sheet.columnCount) sheet.columnCount = rect.c2 + 1;
  }

  inBounds(sheet: SheetData, rect: Rect, what: string): void {
    if (rect.r2 >= sheet.rowCount || rect.c2 >= sheet.columnCount)
      refuse(
        "pastTheSheet",
        `${what} reaches past the sheet's last row (${sheet.rowCount}) or column (${colToLetters(sheet.columnCount - 1)}). Write a null at the far corner first, or insert rows or columns.`,
      );
  }

  get(sheet: SheetData, row: number, col: number): CellRecord | undefined {
    return sheet.cells[cellKey(row, col)];
  }

  put(sheet: SheetData, row: number, col: number, rec: CellRecord | undefined): void {
    const k = cellKey(row, col);
    const cleaned = rec ? cleanRecord(rec) : undefined;
    if (cleaned) sheet.cells[k] = cleaned;
    else delete sheet.cells[k];
  }

  /** Rewrites every formula in the workbook. */
  rewriteFormulas(fn: (ref: RefInfo) => RefInfo | null, only?: (sheet: SheetData) => boolean): void {
    for (const sh of this.wb.sheets) {
      if (only && !only(sh)) continue;
      for (const rec of Object.values(sh.cells)) {
        if (rec.f) rec.f = transformRefs(rec.f, sh.name, fn);
      }
    }
    // named ranges
    for (const nr of this.wb.namedRanges ?? []) {
      const next = transformRefs(`=${nr.range}`, "", fn);
      nr.range = next.slice(1);
    }
    this.dirty();
  }

  mergedRects(sheet: SheetData): Rect[] {
    return (sheet.merges ?? []).map((m) => parseRange(m)!).filter(Boolean);
  }
}

/* ------------------------------------------------------- writing one cell */

interface WriteOpts {
  ed: Editor;
  sheet: SheetData;
  row: number;
  col: number;
}

function optionLabel(ed: Editor, ddId: string, value: string, addr: string): string {
  const dd = ed.wb.dropdowns?.[ddId];
  if (!dd) return value;
  const parts = dd.allowsSeveral ? value.split(",").map((p) => p.trim()).filter(Boolean) : [value];
  const labels = parts.map((p) => {
    const hit = dd.options.find((o) => o.label.toLowerCase() === p.toLowerCase());
    if (!hit)
      refuse(
        "notAnOption",
        `${addr} has a dropdown, and "${p}" is not one of its options (${dd.options.map((o) => o.label).join(", ")}). Add the option first, or write null.`,
        { address: addr },
      );
    return hit!.label;
  });
  return labels.join(", ");
}

export function writeValue({ ed, sheet, row, col }: WriteOpts, raw: unknown): void {
  const addr = addrToA1(row, col);
  const prev = ed.get(sheet, row, col);
  const rec: CellRecord = { ...(prev ?? {}) };
  delete rec.v;
  delete rec.f;
  delete rec.md;
  const pattern = rec.s?.numberFormat?.pattern;
  const setPattern = (p: string | undefined) => {
    if (!p) return;
    rec.s = { ...(rec.s ?? {}), numberFormat: { pattern: p } };
  };
  if (raw === null || raw === undefined || raw === "") {
    ed.put(sheet, row, col, rec);
    return;
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) refuse("badValue", `${addr}: numbers must be finite.`, { address: addr });
    rec.v = raw;
  } else if (typeof raw === "boolean") {
    rec.v = raw;
  } else if (typeof raw === "string") {
    const t = parseTyped(raw, pattern);
    if (t.formula) {
      if (t.formula.length > 8192) refuse("formulaTooLong", `${addr}: a formula holds at most 8,192 bytes.`, { address: addr });
      rec.f = t.formula;
    } else if (t.value === null) {
      /* cleared */
    } else {
      rec.v = t.value;
      // The cell's own format stays, unless typing moves it between dates and numbers.
      if (t.pattern && (!pattern || pattern === "General" || isDatePattern(pattern) !== isDatePattern(t.pattern))) setPattern(t.pattern);
    }
  } else if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (typeof o.formula === "string") {
      rec.f = o.formula.startsWith("=") ? o.formula : `=${o.formula}`;
    } else if (typeof o.markdown === "string") {
      rec.md = o.markdown;
    } else if (typeof o.date === "string") {
      const d = parseDateTime(o.date);
      if (!d || !d.hasDate) refuse("badValue", `${addr}: "${o.date}" is not a date such as 2026-03-15.`, { address: addr });
      rec.v = Math.floor(d!.serial);
      if (!pattern || !isDatePattern(pattern)) setPattern("yyyy-mm-dd");
    } else if (typeof o.time === "string") {
      const d = parseDateTime(o.time);
      if (!d || !d.hasTime) refuse("badValue", `${addr}: "${o.time}" is not a time such as 14:30:00.`, { address: addr });
      rec.v = d!.serial % 1;
      if (!pattern || !isDatePattern(pattern)) setPattern("h:mm AM/PM");
    } else if (typeof o.dateTime === "string") {
      const d = parseDateTime(o.dateTime);
      if (!d) refuse("badValue", `${addr}: "${o.dateTime}" is not a date with a time.`, { address: addr });
      rec.v = d!.serial;
      if (!pattern || !isDatePattern(pattern)) setPattern("yyyy-mm-dd hh:mm");
    } else if (typeof o.number === "number") {
      rec.v = o.number;
    } else if (typeof o.name === "string") {
      rec.v = o.name;
    } else if ("spilledFrom" in o) {
      /* not the cell's own: leave blank */
    } else if (typeof o.error === "string") {
      rec.f = `=${o.error}`;
    } else {
      refuse("badValue", `${addr}: unknown cell value ${JSON.stringify(raw).slice(0, 80)}.`, { address: addr });
    }
  } else {
    refuse("badValue", `${addr}: unknown cell value.`, { address: addr });
  }
  // Cell controls
  if (rec.dd && (rec.v !== undefined || rec.f !== undefined || rec.md !== undefined)) {
    if (rec.f) refuse("notAnOption", `${addr} has a dropdown, which takes no formula.`, { address: addr });
    const text = rec.md !== undefined ? stripMarkdown(rec.md) : String(rec.v);
    rec.v = optionLabel(ed, rec.dd, typeof rec.v === "boolean" ? (rec.v ? "TRUE" : "FALSE") : text, addr);
    delete rec.md;
  }
  ed.put(sheet, row, col, rec);
}

/* ------------------------------------------------------------- the edits */

type Handler = (ed: Editor, e: Record<string, unknown>) => void;

const handlers: Record<string, Handler> = {
  writeCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const tl = parseCell(str(e.topLeft, "topLeft"));
    if (!tl) refuse("badRange", `"${String(e.topLeft)}" is not a cell such as A1.`);
    const rows = e.rows;
    if (!Array.isArray(rows) || rows.length === 0 || !rows.every(Array.isArray))
      refuse("badRows", `"rows" is a list of rows, each a list of cells.`);
    const w = (rows as unknown[][])[0]!.length;
    if (w === 0 || !(rows as unknown[][]).every((r) => r.length === w)) refuse("unevenRows", "Every row of a writeCells has the same length.");
    const rect: Rect = { r1: tl!.row, c1: tl!.col, r2: tl!.row + rows.length - 1, c2: tl!.col + w - 1 };
    ed.grow(sheet, rect);
    (rows as unknown[][]).forEach((row, i) => row.forEach((v, j) => writeValue({ ed, sheet, row: rect.r1 + i, col: rect.c1 + j }, v)));
    ed.mark(sheet, rectToA1(rect));
    ed.dirty();
  },

  copyCells(ed, e) {
    const from = ed.sheet(e.sheet);
    const to = ed.sheet(e.toSheet);
    const src = rangeOf(e.range);
    const tl = parseCell(str(e.toTopLeft, "toTopLeft"));
    if (!tl) refuse("badRange", `"${String(e.toTopLeft)}" is not a cell.`);
    const dr = tl!.row - src.r1;
    const dc = tl!.col - src.c1;
    const dest: Rect = { r1: tl!.row, c1: tl!.col, r2: src.r2 + dr, c2: src.c2 + dc };
    ed.grow(to, dest);
    const snapshot: Array<[number, number, CellRecord | undefined]> = [];
    for (let r = src.r1; r <= src.r2; r++) for (let c = src.c1; c <= src.c2; c++) snapshot.push([r, c, from.cells[cellKey(r, c)]]);
    for (const [r, c, rec] of snapshot) {
      let next: CellRecord | undefined = rec ? structuredClone(rec) : undefined;
      if (next?.f) next.f = transformRefs(next.f, from.name, shiftForCopy(dr, dc));
      if (next && to !== from && next.dd) delete next.dd;
      ed.put(to, r + dr, c + dc, next);
    }
    ed.mark(to, rectToA1(dest));
    ed.dirty();
  },

  addSheet(ed, e) {
    const name = str(e.name, "name").trim();
    if (ed.wb.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) refuse("sheetNameTaken", `A sheet named "${name}" is there already.`);
    if (/[\[\]*?/\\:]/.test(name) || name.length > 100) refuse("badSheetName", `A sheet's name has no [ ] * ? / \\ : and at most 100 characters.`);
    if (ed.wb.sheets.length >= 200) refuse("tooManySheets", "A workbook holds 200 sheets.");
    const sh = blankSheet(name);
    ed.wb.sheets.push(sh);
    ed.mark(sh, "A1");
    ed.dirty();
  },

  renameSheet(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const name = str(e.name, "name").trim();
    if (ed.wb.sheets.some((s) => s !== sheet && s.name.toLowerCase() === name.toLowerCase())) refuse("sheetNameTaken", `A sheet named "${name}" is there already.`);
    if (/[\[\]*?/\\:]/.test(name) || name.length > 100) refuse("badSheetName", `A sheet's name has no [ ] * ? / \\ : and at most 100 characters.`);
    const old = sheet.name;
    if (old === name) return;
    ed.rewriteFormulas(renameSheetRefs(old, name));
    for (const nr of ed.wb.namedRanges ?? []) {
      const bang = nr.range.lastIndexOf("!");
      const sn = nr.range.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'");
      if (sn.toLowerCase() === old.toLowerCase()) nr.range = `${quoteSheetName(name)}!${nr.range.slice(bang + 1)}`;
    }
    sheet.name = name;
    ed.dirty();
  },

  moveSheets(ed, e) {
    const names = e.sheets;
    if (!Array.isArray(names) || !names.length) refuse("missingKey", `"sheets" is a list of sheet names.`);
    const moving = (names as unknown[]).map((n) => ed.sheet(n));
    const rest = ed.wb.sheets.filter((s) => !moving.includes(s));
    let at = 0;
    if (e.afterSheet !== null && e.afterSheet !== undefined) {
      const after = ed.sheet(e.afterSheet);
      if (moving.includes(after)) refuse("badMove", "afterSheet cannot be one of the sheets that move.");
      at = rest.indexOf(after) + 1;
    }
    rest.splice(at, 0, ...moving);
    ed.wb.sheets = rest;
    ed.dirty();
  },

  deleteSheet(ed, e) {
    const sheet = ed.sheet(e.sheet);
    if (ed.wb.sheets.length === 1) refuse("lastSheet", "A workbook keeps one sheet: add another first.");
    ed.wb.sheets = ed.wb.sheets.filter((s) => s !== sheet);
    ed.rewriteFormulas(deleteSheetRefs(sheet.name));
    ed.dirty();
  },

  setSheetSettings(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const s = (e.settings ?? {}) as Record<string, unknown>;
    if ("lastFrozenRow" in s) {
      const v = s.lastFrozenRow;
      if (v === null) delete sheet.frozenRows;
      else if (typeof v === "number" && v >= 1 && v <= 100) sheet.frozenRows = Math.trunc(v);
      else refuse("badSetting", "lastFrozenRow is a row number from 1 to 100, or null.");
    }
    if ("lastFrozenColumn" in s) {
      const v = s.lastFrozenColumn;
      if (v === null) delete sheet.frozenCols;
      else if (typeof v === "string" && lettersToCol(v) >= 0 && lettersToCol(v) < 30) sheet.frozenCols = lettersToCol(v) + 1;
      else refuse("badSetting", "lastFrozenColumn is a column such as A, or null.");
    }
    if ("areGridlinesHidden" in s) {
      if (s.areGridlinesHidden) sheet.gridlinesHidden = true;
      else delete sheet.gridlinesHidden;
    }
    if ("isHidden" in s) {
      if (s.isHidden) {
        if (ed.wb.sheets.filter((x) => !x.hidden && x !== sheet).length === 0) refuse("lastVisibleSheet", "At least one sheet stays visible.");
        sheet.hidden = true;
      } else delete sheet.hidden;
    }
  },

  formatCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const ranges = e.ranges;
    if (!Array.isArray(ranges) || !ranges.length) refuse("missingKey", `"ranges" is a list of ranges.`);
    if (ranges.length > 1000) refuse("tooManyRanges", "One formatCells takes up to 1,000 ranges.");
    const rects = (ranges as unknown[]).map((r) => rangeOf(r, "ranges"));
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++)
        if (rectsIntersect(rects[i]!, rects[j]!)) refuse("rangesShareACell", `${rectToA1(rects[i]!)} and ${rectToA1(rects[j]!)} share a cell.`);
    const fmt = (e.format ?? {}) as Record<string, unknown>;
    const patch: CellFormat = {};
    if (fmt.font) {
      const f = fmt.font as Record<string, unknown>;
      patch.font = {};
      if ("bold" in f) patch.font.bold = Boolean(f.bold);
      if ("italic" in f) patch.font.italic = Boolean(f.italic);
      if ("strikethrough" in f) patch.font.strikethrough = Boolean(f.strikethrough);
      if ("underline" in f) {
        if (!["none", "single", "double"].includes(String(f.underline))) refuse("badFormat", "underline is none, single or double.");
        patch.font.underline = f.underline as "none";
      }
      if ("size" in f) {
        const n = Number(f.size);
        if (!Number.isInteger(n) || n < 6 || n > 96) refuse("badFormat", "size is whole points, 6 to 96.");
        patch.font.size = n;
      }
      if ("color" in f) patch.font.color = checkColor(f.color, "font.color");
    }
    if (fmt.alignment) {
      const a = fmt.alignment as Record<string, unknown>;
      patch.alignment = {};
      if ("horizontal" in a) {
        if (!["general", "left", "center", "right"].includes(String(a.horizontal))) refuse("badFormat", "horizontal is general, left, center or right.");
        patch.alignment.horizontal = a.horizontal as "left";
      }
      if ("vertical" in a) {
        if (!["top", "center", "bottom"].includes(String(a.vertical))) refuse("badFormat", "vertical is top, center or bottom.");
        patch.alignment.vertical = a.vertical as "top";
      }
      if ("wrap" in a) {
        if (!["overflow", "wrap", "clip"].includes(String(a.wrap))) refuse("badFormat", "wrap is overflow, wrap or clip.");
        patch.alignment.wrap = a.wrap as "wrap";
      }
    }
    if ("fillColor" in fmt) patch.fillColor = checkColor(fmt.fillColor, "fillColor");
    if (fmt.numberFormat) {
      const p = (fmt.numberFormat as Record<string, unknown>).pattern;
      if (typeof p !== "string" || !p || !isValidPattern(p)) refuse("badPattern", `"${String(p)}" is not a number format pattern.`);
      patch.numberFormat = { pattern: p as string };
    }
    if (fmt.border) {
      const b = fmt.border as Record<string, unknown>;
      patch.border = {};
      for (const side of ["top", "right", "bottom", "left"] as const) if (side in b) patch.border[side] = checkBorder(b[side]);
    }
    const control = fmt.cellControl as Record<string, unknown> | undefined;
    if (control && !["checkbox", "dropdown", "none"].includes(String(control.kind))) refuse("badFormat", "cellControl is checkbox, dropdown or none.");
    if (control?.kind === "dropdown") {
      const id = String(control.dropdownId ?? "");
      if (!ed.wb.dropdowns?.[id]) refuse("noSuchDropdown", `There is no dropdown ${id}.`);
    }
    for (const rect of rects) {
      ed.grow(sheet, rect);
      for (let r = rect.r1; r <= rect.r2; r++)
        for (let c = rect.c1; c <= rect.c2; c++) {
          const rec: CellRecord = { ...(ed.get(sheet, r, c) ?? {}) };
          if (Object.keys(patch).length) {
            rec.s = deepMerge(rec.s ?? {}, patch);
            // whole-cell looks take matching marks off rich text
            if (rec.md !== undefined && patch.font && ("bold" in patch.font || "italic" in patch.font || "strikethrough" in patch.font || "underline" in patch.font)) {
              rec.md = stripMarkdown(rec.md);
            }
          }
          if (control?.kind === "checkbox") {
            delete rec.dd;
            rec.cb = true;
            if (rec.v === undefined && rec.f === undefined && rec.md === undefined) rec.v = false;
          } else if (control?.kind === "dropdown") {
            delete rec.cb;
            const id = String(control.dropdownId);
            if (rec.v !== undefined) rec.v = optionLabel(ed, id, String(rec.v), addrToA1(r, c));
            rec.dd = id;
          } else if (control?.kind === "none") {
            delete rec.cb;
            delete rec.dd;
          }
          ed.put(sheet, r, c, rec);
        }
      ed.mark(sheet, rectToA1(rect));
    }
    ed.dirty();
  },

  setBorders(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rect = rangeOf(e.range);
    const edges = String(e.edges);
    if (!["all", "inner", "innerHorizontal", "innerVertical", "outer", "left", "top", "right", "bottom"].includes(edges))
      refuse("badEdges", "edges is all, inner, innerHorizontal, innerVertical, outer, left, top, right or bottom.");
    const line = checkBorder(e.border);
    ed.grow(sheet, rect);
    const set = (r: number, c: number, side: "top" | "right" | "bottom" | "left") => {
      if (r < 0 || c < 0 || r >= sheet.rowCount || c >= sheet.columnCount) return;
      const rec: CellRecord = { ...(ed.get(sheet, r, c) ?? {}) };
      rec.s = { ...(rec.s ?? {}), border: { ...(rec.s?.border ?? {}), [side]: line } };
      ed.put(sheet, r, c, rec);
    };
    // A shared edge is written on both cells so either side reads the same line.
    const hLine = (r: number, c: number) => {
      set(r, c, "top");
      set(r - 1, c, "bottom");
    };
    const vLine = (r: number, c: number) => {
      set(r, c, "left");
      set(r, c - 1, "right");
    };
    const { r1, c1, r2, c2 } = rect;
    const is = (...k: string[]) => k.includes(edges);
    for (let r = r1; r <= r2 + 1; r++) {
      const outer = r === r1 || r === r2 + 1;
      const pick = is("all") || (outer && is("outer")) || (r === r1 && is("top")) || (r === r2 + 1 && is("bottom")) || (!outer && is("inner", "innerHorizontal"));
      if (pick) for (let c = c1; c <= c2; c++) hLine(r, c);
    }
    for (let c = c1; c <= c2 + 1; c++) {
      const outer = c === c1 || c === c2 + 1;
      const pick = is("all") || (outer && is("outer")) || (c === c1 && is("left")) || (c === c2 + 1 && is("right")) || (!outer && is("inner", "innerVertical"));
      if (pick) for (let r = r1; r <= r2; r++) vLine(r, c);
    }
    ed.mark(sheet, rectToA1(rect));
  },

  setColumnWidths(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = colsOf(e.columns);
    const w = Number(e.widthInPixels);
    if (!Number.isFinite(w) || w < 8 || w > 2000) refuse("badWidth", "widthInPixels is 8 to 2000.");
    sheet.colWidths ??= {};
    for (let c = a; c <= b; c++) {
      if (Math.round(w) === DEFAULT_COL_WIDTH) delete sheet.colWidths[String(c)];
      else sheet.colWidths[String(c)] = Math.round(w);
    }
  },

  fitColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = colsOf(e.columns);
    const calc = ed.calcNow();
    const si = ed.wb.sheets.indexOf(sheet);
    const m = ed.opts.measureText ?? approxMeasure;
    const widths = new Map<number, number>();
    const merged = ed.mergedRects(sheet);
    for (const [key, rec] of Object.entries(sheet.cells)) {
      const { row, col } = parseKey(key);
      if (col < a || col > b) continue;
      if (merged.some((mr) => mr.c1 !== mr.c2 && row >= mr.r1 && row <= mr.r2 && col >= mr.c1 && col <= mr.c2)) continue;
      const v: Scalar = calc.value(si, row, col);
      if (v === null && !rec.dd) continue;
      const shown = formatValue(v, calc.effectivePattern(si, row, col)).text;
      const size = rec.s?.font?.size ?? DEFAULT_FONT_SIZE;
      const bold = Boolean(rec.s?.font?.bold);
      const wrap = rec.s?.alignment?.wrap === "wrap";
      let px: number;
      if (wrap) {
        const longest = shown.split(/\s+/).reduce((x, w) => (w.length > x.length ? w : x), "");
        px = m(longest, size, bold);
      } else {
        px = Math.min(360, Math.max(...shown.split("\n").map((line) => m(line, size, bold))));
      }
      if (rec.dd) px += 28;
      if (rec.cb) px = Math.max(px, 24);
      widths.set(col, Math.max(widths.get(col) ?? 0, px + 18));
    }
    sheet.colWidths ??= {};
    for (let c = a; c <= b; c++) {
      const w = Math.max(40, Math.min(2000, Math.ceil(widths.get(c) ?? DEFAULT_COL_WIDTH)));
      if (w === DEFAULT_COL_WIDTH) delete sheet.colWidths[String(c)];
      else sheet.colWidths[String(c)] = w;
    }
  },

  setRowHeights(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = rowsOf(e.rows);
    const h = e.heightInPixels;
    sheet.rowHeights ??= {};
    for (let r = a; r <= b; r++) {
      if (h === null) delete sheet.rowHeights[String(r)];
      else {
        const n = Number(h);
        if (!Number.isFinite(n) || n < 8 || n > 2000) refuse("badHeight", "heightInPixels is 8 to 2000, or null.");
        sheet.rowHeights[String(r)] = Math.round(n);
      }
    }
  },

  mergeCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rects = ((e.ranges as unknown[]) ?? []).map((r) => rangeOf(r, "ranges"));
    const existing = ed.mergedRects(sheet);
    for (const rect of rects) {
      if (rect.r1 === rect.r2 && rect.c1 === rect.c2) continue;
      for (let r = rect.r1; r <= rect.r2; r++)
        for (let c = rect.c1; c <= rect.c2; c++)
          if ((r !== rect.r1 || c !== rect.c1) && hasContent(ed.get(sheet, r, c)))
            refuse("mergeWouldLoseCells", `${addrToA1(r, c)} holds something: only the first cell of a merged range may.`, { address: addrToA1(r, c) });
      const clash = existing.find((x) => rectsIntersect(x, rect));
      if (clash) refuse("mergedRangesOverlap", `${rectToA1(rect)} shares a cell with the merged range ${rectToA1(clash)}.`, { range: rectToA1(clash) });
      existing.push(rect);
      ed.mark(sheet, rectToA1(rect));
    }
    sheet.merges = existing.map(rectToA1);
    ed.dirty();
  },

  unmergeCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rects = ((e.ranges as unknown[]) ?? []).map((r) => rangeOf(r, "ranges"));
    sheet.merges = ed.mergedRects(sheet).filter((m) => !rects.some((r) => rectsIntersect(r, m))).map(rectToA1);
    if (!sheet.merges.length) delete sheet.merges;
    ed.dirty();
  },

  insertRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const beside = Number(e.besideRow) - 1;
    const count = Math.trunc(Number(e.count ?? 1));
    if (!Number.isInteger(beside) || beside < 0 || beside >= sheet.rowCount) refuse("badRows", "besideRow is a row of the sheet.");
    if (count < 1 || count > 10000) refuse("badCount", "count is 1 to 10,000.");
    const at = e.side === "below" ? beside + 1 : beside;
    structural(ed, sheet, "row", (i) => (i >= at ? i + count : i));
    sheet.rowCount += count;
    ed.rewriteFormulas(shiftForInsert("row", sheet.name, at, count));
    // new rows look like besideRow (shifted if it moved)
    const model = e.side === "below" ? beside : beside + count;
    for (let c = 0; c < sheet.columnCount; c++) {
      const src = ed.get(sheet, model, c);
      if (!src || (!src.s && !src.dd && !src.cb)) continue;
      for (let r = at; r < at + count; r++) {
        const rec: CellRecord = {};
        if (src.s) rec.s = structuredClone(src.s);
        if (src.dd) rec.dd = src.dd;
        if (src.cb) {
          rec.cb = true;
          rec.v = false;
        }
        ed.put(sheet, r, c, rec);
      }
    }
    ed.mark(sheet, `${at + 1}:${at + count}`);
  },

  insertColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const beside = lettersToCol(str(e.besideColumn, "besideColumn"));
    const count = Math.trunc(Number(e.count ?? 1));
    if (beside < 0 || beside >= sheet.columnCount) refuse("badColumns", "besideColumn is a column of the sheet.");
    if (count < 1 || count > 1000) refuse("badCount", "count is 1 to 1,000.");
    const at = e.side === "right" ? beside + 1 : beside;
    structural(ed, sheet, "col", (i) => (i >= at ? i + count : i));
    sheet.columnCount += count;
    ed.rewriteFormulas(shiftForInsert("col", sheet.name, at, count));
    const model = e.side === "right" ? beside : beside + count;
    for (let r = 0; r < sheet.rowCount; r++) {
      const src = ed.get(sheet, r, model);
      if (!src?.s) continue;
      for (let c = at; c < at + count; c++) ed.put(sheet, r, c, { s: structuredClone(src.s) });
    }
    ed.mark(sheet, `${colToLetters(at)}:${colToLetters(at + count - 1)}`);
  },

  deleteRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = rowsOf(e.rows);
    if (b >= sheet.rowCount) refuse("badRows", "Those rows are past the sheet's end.");
    if (b - a + 1 >= sheet.rowCount) refuse("lastRow", "A sheet keeps one row.");
    const n = b - a + 1;
    structural(ed, sheet, "row", (i) => (i < a ? i : i > b ? i - n : null));
    sheet.rowCount -= n;
    ed.rewriteFormulas(shiftForDelete("row", sheet.name, a, b));
  },

  deleteColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = colsOf(e.columns);
    if (b >= sheet.columnCount) refuse("badColumns", "Those columns are past the sheet's end.");
    if (b - a + 1 >= sheet.columnCount) refuse("lastColumn", "A sheet keeps one column.");
    const n = b - a + 1;
    structural(ed, sheet, "col", (i) => (i < a ? i : i > b ? i - n : null));
    sheet.columnCount -= n;
    ed.rewriteFormulas(shiftForDelete("col", sheet.name, a, b));
  },

  moveRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = rowsOf(e.rows);
    const after = e.afterRow === null || e.afterRow === undefined ? -1 : Number(e.afterRow) - 1;
    if (after >= a && after <= b) refuse("badMove", "afterRow cannot be one of the rows that move.");
    const map = moveMap(a, b, after);
    checkMergesForMove(ed, sheet, "row", a, b);
    structural(ed, sheet, "row", map);
    ed.rewriteFormulas(shiftForMove("row", sheet.name, map));
    const n = b - a + 1;
    const start = map(a);
    ed.mark(sheet, `${start + 1}:${start + n}`);
  },

  moveColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = colsOf(e.columns);
    const after = e.afterColumn === null || e.afterColumn === undefined ? -1 : lettersToCol(String(e.afterColumn));
    if (after >= a && after <= b) refuse("badMove", "afterColumn cannot be one of the columns that move.");
    const map = moveMap(a, b, after);
    checkMergesForMove(ed, sheet, "col", a, b);
    structural(ed, sheet, "col", map);
    ed.rewriteFormulas(shiftForMove("col", sheet.name, map));
    const start = map(a);
    ed.mark(sheet, `${colToLetters(start)}:${colToLetters(start + b - a)}`);
  },

  sortRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const [a, b] = rowsOf(e.rows);
    const by = lettersToCol(str(e.byColumn, "byColumn"));
    if (by < 0) refuse("badColumns", "byColumn is a column such as B.");
    const desc = e.direction === "descending";
    sortBlock(ed, sheet, { r1: a, r2: b, c1: 0, c2: sheet.columnCount - 1 }, by, desc, true);
    ed.mark(sheet, `${a + 1}:${b + 1}`);
  },

  sortCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rect = rangeOf(e.range);
    const by = lettersToCol(str(e.byColumn, "byColumn"));
    if (by < rect.c1 || by > rect.c2) refuse("badColumns", "byColumn is one of the range's own columns.");
    if (ed.mergedRects(sheet).some((m) => rectsIntersect(m, rect))) refuse("mergedCells", "A range that holds a merged cell cannot be sorted.");
    sortBlock(ed, sheet, rect, by, e.direction === "descending", false);
    ed.mark(sheet, rectToA1(rect));
  },

  makeDropdown(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rect = rangeOf(e.range);
    const options = checkOptions(e.options, null);
    const id = newId("ddn");
    ed.wb.dropdowns ??= {};
    if (Object.keys(ed.wb.dropdowns).length >= 500) refuse("tooManyDropdowns", "A workbook holds 500 dropdowns.");
    ed.wb.dropdowns[id] = { id, options, ...(e.allowsSeveral ? { allowsSeveral: true } : {}) };
    ed.grow(sheet, rect);
    for (let r = rect.r1; r <= rect.r2; r++)
      for (let c = rect.c1; c <= rect.c2; c++) {
        const rec: CellRecord = { ...(ed.get(sheet, r, c) ?? {}) };
        delete rec.cb;
        if (rec.f) refuse("notAnOption", `${addrToA1(r, c)} holds a formula, which a dropdown cannot.`, { address: addrToA1(r, c) });
        const text = rec.md !== undefined ? stripMarkdown(rec.md) : rec.v;
        if (text !== undefined && text !== "") {
          rec.v = optionLabel(ed, id, typeof text === "boolean" ? (text ? "TRUE" : "FALSE") : String(text), addrToA1(r, c));
          delete rec.md;
        }
        rec.dd = id;
        ed.put(sheet, r, c, rec);
      }
    gcDropdowns(ed);
    ed.mark(sheet, rectToA1(rect));
    ed.dirty();
  },

  setDropdownOptions(ed, e) {
    ed.sheet(e.sheet);
    const id = str(e.dropdownId, "dropdownId");
    const dd = ed.wb.dropdowns?.[id];
    if (!dd) refuse("noSuchDropdown", `There is no dropdown ${id}.`);
    const options = checkOptions(e.options, dd!.options);
    const byId = new Map(dd!.options.map((o) => [o.optionId, o]));
    const renamed = new Map<string, string>();
    for (const o of options) {
      const old = byId.get(o.optionId);
      if (old && old.label !== o.label) renamed.set(old.label.toLowerCase(), o.label);
    }
    const kept = new Set(options.map((o) => o.label.toLowerCase()));
    for (const sh of ed.wb.sheets)
      for (const [key, rec] of Object.entries(sh.cells)) {
        if (rec.dd !== id || rec.v === undefined) continue;
        const parts = String(rec.v).split(dd!.allowsSeveral ? "," : "\u0000").map((p) => p.trim());
        const next = parts.map((p) => renamed.get(p.toLowerCase()) ?? p);
        for (const p of next)
          if (!kept.has(p.toLowerCase()) && !options.some((o) => o.label === p))
            refuse("optionInUse", `${addrToA1(parseKey(key).row, parseKey(key).col)} holds "${p}", which the new list leaves out.`, {
              address: addrToA1(parseKey(key).row, parseKey(key).col),
            });
        rec.v = next.join(", ");
      }
    dd!.options = options;
    ed.dirty();
  },

  setCellTable(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const id = typeof e.cellTableId === "string" ? e.cellTableId : null;
    sheet.tables ??= [];
    if (e.cellTable === null) {
      if (!id) refuse("missingKey", "To take a table away, name its cellTableId.");
      sheet.tables = sheet.tables.filter((t) => t.id !== id);
      return;
    }
    const t = (e.cellTable ?? {}) as Record<string, unknown>;
    const cols = colsOf(t.columns);
    const header = rowsOf(t.headerRows);
    const footer = t.footerRows === null || t.footerRows === undefined ? null : rowsOf(t.footerRows);
    if (footer && footer[0] <= header[1]) refuse("badTable", "footerRows come after the header.");
    const table: CellTable = {
      id: id ?? newId("tbl"),
      columns: `${colToLetters(cols[0])}:${colToLetters(cols[1])}`,
      headerRows: header[0] === header[1] ? `${header[0] + 1}` : `${header[0] + 1}:${header[1] + 1}`,
      footerRows: footer ? (footer[0] === footer[1] ? `${footer[0] + 1}` : `${footer[0] + 1}:${footer[1] + 1}`) : null,
    };
    const others = sheet.tables.filter((x) => x.id !== table.id);
    for (const o of others) {
      const oc = parseCols(o.columns)!;
      const oh = parseRows(o.headerRows)!;
      if (oc[0] <= cols[1] && cols[0] <= oc[1] && oh[0] === header[0]) refuse("tablesOverlap", `The table at ${o.columns} row ${o.headerRows} is there already.`);
    }
    if (others.length >= 50) refuse("tooManyTables", "A sheet holds 50 tables.");
    sheet.tables = [...others, table];
    ed.mark(sheet, `${table.columns.split(":")[0]}${header[0] + 1}:${table.columns.split(":")[1]}${header[1] + 1}`);
  },

  groupRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    for (const g of (e.groups as Array<Record<string, unknown>>) ?? []) {
      const [a, b] = rowsOf(g.rows);
      upsertGroup((sheet.rowGroups ??= []), a, b, Boolean(g.isCollapsed));
    }
  },
  groupColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    for (const g of (e.groups as Array<Record<string, unknown>>) ?? []) {
      const [a, b] = colsOf(g.columns);
      upsertGroup((sheet.colGroups ??= []), a, b, Boolean(g.isCollapsed));
    }
  },
  ungroupRows(ed, e) {
    const sheet = ed.sheet(e.sheet);
    for (const g of (e.groups as unknown[]) ?? []) {
      const [a, b] = rowsOf(g);
      sheet.rowGroups = (sheet.rowGroups ?? []).filter((x) => !(x.start === a && x.end === b));
    }
  },
  ungroupColumns(ed, e) {
    const sheet = ed.sheet(e.sheet);
    for (const g of (e.groups as unknown[]) ?? []) {
      const [a, b] = colsOf(String(g));
      sheet.colGroups = (sheet.colGroups ?? []).filter((x) => !(x.start === a && x.end === b));
    }
  },

  setNamedRange(ed, e) {
    const name = str(e.name, "name");
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) || parseCell(name)) refuse("badName", `"${name}" is not a name: letters, digits, _ and ., not an address.`);
    const range = str(e.range, "range");
    const bang = range.lastIndexOf("!");
    if (bang < 0) refuse("badRange", "A named range takes a sheet's name: Q1!B2:B9.");
    const sheetName = range.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'");
    const sheet = ed.sheet(sheetName);
    const rect = rangeOf(range.slice(bang + 1));
    ed.wb.namedRanges ??= [];
    const old = typeof e.inPlaceOf === "string" ? e.inPlaceOf : null;
    const list = ed.wb.namedRanges.filter((n) => n.name.toLowerCase() !== (old ?? name).toLowerCase() && n.name.toLowerCase() !== name.toLowerCase());
    list.push({ name, range: `${quoteSheetName(sheet.name)}!${rectToA1(rect)}` });
    ed.wb.namedRanges = list;
    if (old && old.toLowerCase() !== name.toLowerCase()) {
      for (const sh of ed.wb.sheets)
        for (const rec of Object.values(sh.cells))
          if (rec.f) rec.f = rec.f.replace(new RegExp(`(?<![A-Za-z0-9_.!'])${old.replace(/\./g, "\\.")}(?![A-Za-z0-9_.(!])`, "gi"), name);
    }
    ed.dirty();
  },

  deleteNamedRange(ed, e) {
    const name = str(e.name, "name");
    const before = ed.wb.namedRanges?.length ?? 0;
    ed.wb.namedRanges = (ed.wb.namedRanges ?? []).filter((n) => n.name.toLowerCase() !== name.toLowerCase());
    if (ed.wb.namedRanges.length === before) refuse("noSuchName", `There is no named range "${name}".`);
    for (const sh of ed.wb.sheets)
      for (const rec of Object.values(sh.cells))
        if (rec.f) rec.f = rec.f.replace(new RegExp(`(?<![A-Za-z0-9_.!'])${name.replace(/\./g, "\\.")}(?![A-Za-z0-9_.(!])`, "gi"), "#REF!");
    ed.dirty();
  },

  setTimeZone(ed, e) {
    const tz = e.timeZone;
    if (tz === null) {
      ed.wb.timeZone = null;
      return;
    }
    const name = str(tz, "timeZone");
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: name });
    } catch {
      refuse("badTimeZone", `"${name}" is not a time zone: use UTC or a city's IANA name such as Europe/Berlin.`);
    }
    if (/^(EST|PST|CST|MST|GMT[+-]|US\/)/.test(name)) refuse("badTimeZone", `Use a city's IANA name such as America/New_York, not "${name}".`);
    ed.wb.timeZone = name;
    ed.dirty();
  },

  addChart(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const chartObj = (typeof e.chart === "object" && e.chart !== null ? e.chart : e) as Record<string, unknown>;
    const rawType = String(chartObj.type ?? "column");
    const allowed: SheetChartType[] = ["column", "bar", "line", "area", "pie", "donut"];
    if (!allowed.includes(rawType as SheetChartType)) {
      refuse("badChart", `Chart type must be one of: ${allowed.join(", ")}.`);
    }
    const rangeRect = rangeOf(chartObj.range, "range");
    const id = typeof chartObj.id === "string" && chartObj.id ? chartObj.id : newId("cht");
    sheet.charts ??= [];
    if (sheet.charts.length >= 24) refuse("tooManyCharts", "A sheet holds at most 24 charts.");
    const idx = sheet.charts.length;
    const chart: SheetChart = {
      id,
      type: rawType as SheetChartType,
      range: rectToA1(rangeRect),
      ...(typeof chartObj.title === "string" && chartObj.title.trim() ? { title: chartObj.title.trim().slice(0, 120) } : {}),
      x: typeof chartObj.x === "number" && Number.isFinite(chartObj.x) ? Math.max(0, Math.round(chartObj.x)) : (rangeRect.c2 + 2) * DEFAULT_COL_WIDTH + (idx % 3) * 28,
      y: typeof chartObj.y === "number" && Number.isFinite(chartObj.y) ? Math.max(0, Math.round(chartObj.y)) : Math.max(12, rangeRect.r1 * 28 + Math.floor(idx / 3) * 28),
      w: typeof chartObj.w === "number" && Number.isFinite(chartObj.w) ? Math.max(240, Math.min(1200, Math.round(chartObj.w))) : 440,
      h: typeof chartObj.h === "number" && Number.isFinite(chartObj.h) ? Math.max(180, Math.min(900, Math.round(chartObj.h))) : 280,
      ...(chartObj.stacked === true ? { stacked: true } : {}),
      showLegend: chartObj.showLegend === undefined ? true : Boolean(chartObj.showLegend),
    };
    sheet.charts = [...sheet.charts.filter((c) => c.id !== id), chart];
    ed.mark(sheet, rectToA1(rangeRect));
  },

  setChart(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const id = str(e.chartId ?? (e.chart as Record<string, unknown> | undefined)?.id, "chartId");
    const list = sheet.charts ?? [];
    const existing = list.find((c) => c.id === id);
    if (!existing) refuse("noSuchChart", `There is no chart "${id}" on "${sheet.name}".`);
    const patch = (typeof e.chart === "object" && e.chart !== null ? e.chart : e) as Record<string, unknown>;
    const next: SheetChart = { ...existing };
    if (patch.type !== undefined) {
      const allowed: SheetChartType[] = ["column", "bar", "line", "area", "pie", "donut"];
      if (!allowed.includes(String(patch.type) as SheetChartType)) refuse("badChart", `Chart type must be one of: ${allowed.join(", ")}.`);
      next.type = String(patch.type) as SheetChartType;
    }
    if (patch.range !== undefined) next.range = rectToA1(rangeOf(patch.range, "range"));
    if (patch.title !== undefined) {
      if (patch.title === null || patch.title === "") delete next.title;
      else next.title = String(patch.title).trim().slice(0, 120);
    }
    if (typeof patch.x === "number" && Number.isFinite(patch.x)) next.x = Math.max(0, Math.round(patch.x));
    if (typeof patch.y === "number" && Number.isFinite(patch.y)) next.y = Math.max(0, Math.round(patch.y));
    if (typeof patch.w === "number" && Number.isFinite(patch.w)) next.w = Math.max(240, Math.min(1200, Math.round(patch.w)));
    if (typeof patch.h === "number" && Number.isFinite(patch.h)) next.h = Math.max(180, Math.min(900, Math.round(patch.h)));
    if (typeof patch.stacked === "boolean") {
      if (patch.stacked) next.stacked = true;
      else delete next.stacked;
    }
    if (typeof patch.showLegend === "boolean") next.showLegend = patch.showLegend;
    sheet.charts = list.map((c) => (c.id === id ? next : c));
    ed.mark(sheet, next.range);
  },

  deleteChart(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const id = str(e.chartId, "chartId");
    const before = sheet.charts?.length ?? 0;
    sheet.charts = (sheet.charts ?? []).filter((c) => c.id !== id);
    if (sheet.charts.length === before) refuse("noSuchChart", `There is no chart "${id}" on "${sheet.name}".`);
    if (sheet.charts.length === 0) delete sheet.charts;
  },

  replaceConditionalFormats(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const rawRules = Array.isArray(e.rules) ? (e.rules as Array<Record<string, unknown>>) : [];
    if (rawRules.length > 60) refuse("tooManyRules", "A sheet supports at most 60 conditional formatting rules.");
    const allowedKinds: ConditionalFormatKind[] = [
      "greaterThan",
      "lessThan",
      "between",
      "equals",
      "notEquals",
      "contains",
      "notContains",
      "isEmpty",
      "notEmpty",
      "colorScale",
      "dataBar",
    ];
    const rules: ConditionalFormatRule[] = rawRules.map((r, idx) => {
      const kind = String(r.kind ?? "");
      if (!allowedKinds.includes(kind as ConditionalFormatKind)) {
        refuse("badRule", `Rule ${idx + 1}: kind must be one of ${allowedKinds.join(", ")}.`);
      }
      const rawRanges = Array.isArray(r.ranges) ? r.ranges : r.range ? [r.range] : [];
      if (!rawRanges.length) refuse("badRule", `Rule ${idx + 1}: provide at least one range.`);
      const ranges = rawRanges.map((rng) => rectToA1(rangeOf(rng, "ranges")));
      const rule: ConditionalFormatRule = {
        id: typeof r.id === "string" && r.id ? r.id : newId("cfr"),
        ranges,
        kind: kind as ConditionalFormatKind,
        ...(r.value !== undefined && r.value !== null ? { value: typeof r.value === "number" ? r.value : String(r.value) } : {}),
        ...(r.value2 !== undefined && r.value2 !== null ? { value2: typeof r.value2 === "number" ? r.value2 : String(r.value2) } : {}),
        ...(r.fillColor !== undefined ? { fillColor: checkColor(r.fillColor, `rule ${idx + 1} fillColor`) } : {}),
        ...(r.textColor !== undefined ? { textColor: checkColor(r.textColor, `rule ${idx + 1} textColor`) } : {}),
        ...(r.bold ? { bold: true } : {}),
        ...(r.minColor !== undefined ? { minColor: checkColor(r.minColor, `rule ${idx + 1} minColor`) } : {}),
        ...(r.maxColor !== undefined ? { maxColor: checkColor(r.maxColor, `rule ${idx + 1} maxColor`) } : {}),
        ...(r.barColor !== undefined ? { barColor: checkColor(r.barColor, `rule ${idx + 1} barColor`) } : {}),
      };
      return rule;
    });
    if (rules.length > 0) {
      sheet.conditionalFormats = rules;
      for (const rule of rules) for (const rng of rule.ranges) ed.mark(sheet, rng);
    } else {
      delete sheet.conditionalFormats;
    }
  },

  setFilter(ed, e) {
    const sheet = ed.sheet(e.sheet);
    if (e.filter === null) {
      delete sheet.filter;
      return;
    }
    const raw = (typeof e.filter === "object" && e.filter !== null ? e.filter : e) as Record<string, unknown>;
    const rect = rangeOf(raw.range ?? sheet.filter?.range, "range");
    const rawCols = (typeof raw.columns === "object" && raw.columns !== null ? raw.columns : {}) as Record<string, unknown>;
    const columns: SheetFilter["columns"] = {};
    for (const [k, v] of Object.entries(rawCols)) {
      const col = /^\d+$/.test(k) ? Number(k) : lettersToCol(k);
      if (col < rect.c1 || col > rect.c2 || typeof v !== "object" || v === null) continue;
      const crit = v as Record<string, unknown>;
      const hiddenValues = Array.isArray(crit.hiddenValues) ? crit.hiddenValues.map(String) : undefined;
      const textContains = typeof crit.textContains === "string" && crit.textContains.trim() ? crit.textContains.trim() : undefined;
      if ((hiddenValues && hiddenValues.length > 0) || textContains) {
        columns[String(col)] = {
          ...(hiddenValues && hiddenValues.length > 0 ? { hiddenValues } : {}),
          ...(textContains ? { textContains } : {}),
        };
      }
    }
    sheet.filter = { range: rectToA1(rect), columns };
    ed.mark(sheet, rectToA1(rect));
  },

  clearFilter(ed, e) {
    const sheet = ed.sheet(e.sheet);
    delete sheet.filter;
  },

  /* ---- Karli's own page edits (not part of Claude's list) ---- */

  /** Pastes stored cell records; formulas shift from `from` to `topLeft`. */
  putRecords(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const tl = parseCell(str(e.topLeft, "topLeft"));
    if (!tl) refuse("badRange", `"${String(e.topLeft)}" is not a cell.`);
    const records = e.records;
    if (!Array.isArray(records) || !records.length || !records.every(Array.isArray)) refuse("badRows", "records is a list of rows.");
    const from = typeof e.from === "string" ? parseCell(e.from) : null;
    const valuesOnly = e.mode === "values";
    const rows = records as Array<Array<CellRecord | null>>;
    const w = Math.max(...rows.map((r) => r.length));
    const rect: Rect = { r1: tl!.row, c1: tl!.col, r2: tl!.row + rows.length - 1, c2: tl!.col + w - 1 };
    ed.grow(sheet, rect);
    rows.forEach((row, i) =>
      row.forEach((src, j) => {
        const r = rect.r1 + i;
        const c = rect.c1 + j;
        if (valuesOnly) {
          const prev = ed.get(sheet, r, c);
          const rec: CellRecord = { ...(prev ?? {}) };
          delete rec.v;
          delete rec.f;
          delete rec.md;
          if (src?.v !== undefined) rec.v = src.v;
          if (src?.md !== undefined) rec.md = src.md;
          ed.put(sheet, r, c, rec);
          return;
        }
        if (!src) {
          ed.put(sheet, r, c, undefined);
          return;
        }
        const rec = structuredClone(src);
        if (rec.f && from) rec.f = transformRefs(rec.f, sheet.name, shiftForCopy(r - (from.row + i), c - (from.col + j)));
        if (rec.dd && !ed.wb.dropdowns?.[rec.dd]) delete rec.dd;
        ed.put(sheet, r, c, rec);
      }),
    );
    ed.mark(sheet, rectToA1(rect));
    ed.dirty();
  },

  /** Clears contents, formats, or both, over ranges. */
  clearCells(ed, e) {
    const sheet = ed.sheet(e.sheet);
    const what = e.what === "formats" ? "formats" : e.what === "all" ? "all" : "contents";
    const rects = ((e.ranges as unknown[]) ?? []).map((r) => rangeOf(r, "ranges"));
    for (const rect of rects) {
      for (const [key, rec] of Object.entries(sheet.cells)) {
        const { row, col } = parseKey(key);
        if (row < rect.r1 || row > rect.r2 || col < rect.c1 || col > rect.c2) continue;
        const next: CellRecord = { ...rec };
        if (what !== "formats") {
          delete next.f;
          delete next.md;
          if (next.cb) next.v = false;
          else delete next.v;
        }
        if (what !== "contents") {
          delete next.s;
          if (what === "all") {
            delete next.cb;
            delete next.dd;
            if (next.v === false && rec.cb) delete next.v;
          }
        }
        ed.put(sheet, row, col, next);
      }
      ed.mark(sheet, rectToA1(rect));
    }
    gcDropdowns(ed);
    ed.dirty();
  },

  duplicateSheet(ed, e) {
    const sheet = ed.sheet(e.sheet);
    let name = typeof e.name === "string" && e.name.trim() ? e.name.trim() : `${sheet.name} copy`;
    for (let i = 2; ed.wb.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase()); i++) name = `${sheet.name} copy ${i}`;
    const copy: SheetData = { ...structuredClone(sheet), id: newId("sht"), name };
    delete copy.hidden;
    copy.tables = copy.tables?.map((t) => ({ ...t, id: newId("tbl") }));
    ed.wb.sheets.splice(ed.wb.sheets.indexOf(sheet) + 1, 0, copy);
    ed.dirty();
  },

  setLocale(ed, e) {
    const locale = str(e.locale, "locale");
    if (!/^[a-z]{2,3}-[A-Z]{2}$/.test(locale)) refuse("badLocale", "locale is a language and a region, such as en-US or de-DE.");
    ed.wb.locale = locale;
  },
};

/* ------------------------------------------------------ structural helpers */

function moveMap(a: number, b: number, after: number): (i: number) => number {
  const n = b - a + 1;
  if (after < a) {
    // rows move up to just after `after`
    const dest = after + 1;
    return (i) => (i >= a && i <= b ? dest + (i - a) : i >= dest && i < a ? i + n : i);
  }
  // move down: they land after `after`
  const dest = after - n + 1;
  return (i) => (i >= a && i <= b ? dest + (i - a) : i > b && i <= after ? i - n : i);
}

function checkMergesForMove(ed: Editor, sheet: SheetData, axis: "row" | "col", a: number, b: number): void {
  for (const m of ed.mergedRects(sheet)) {
    const lo = axis === "row" ? m.r1 : m.c1;
    const hi = axis === "row" ? m.r2 : m.c2;
    const inside = lo >= a && hi <= b;
    const outside = hi < a || lo > b;
    if (!inside && !outside) refuse("wouldSplitMerge", `The move would split the merged range ${rectToA1(m)}.`, { range: rectToA1(m) });
  }
}

/** Moves cells, sizes, merges, tables and groups along one axis. `map` returns null for deleted. */
function structural(ed: Editor, sheet: SheetData, axis: "row" | "col", map: (i: number) => number | null): void {
  const cells: Record<string, CellRecord> = {};
  for (const [key, rec] of Object.entries(sheet.cells)) {
    const { row, col } = parseKey(key);
    const idx = axis === "row" ? row : col;
    const n = map(idx);
    if (n === null) continue;
    cells[axis === "row" ? cellKey(n, col) : cellKey(row, n)] = rec;
  }
  sheet.cells = cells;
  const sizes = axis === "row" ? sheet.rowHeights : sheet.colWidths;
  if (sizes) {
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(sizes)) {
      const n = map(Number(k));
      if (n !== null) next[String(n)] = v;
    }
    if (axis === "row") sheet.rowHeights = next;
    else sheet.colWidths = next;
  }
  if (sheet.merges) {
    const next: string[] = [];
    for (const m of ed.mergedRects(sheet)) {
      const lo = axis === "row" ? m.r1 : m.c1;
      const hi = axis === "row" ? m.r2 : m.c2;
      const nl = map(lo);
      const nh = map(hi);
      if (nl === null || nh === null) continue;
      const r = axis === "row" ? { ...m, r1: nl, r2: nh } : { ...m, c1: nl, c2: nh };
      next.push(rectToA1(normalizeRect(r)));
    }
    sheet.merges = next.length ? next : undefined;
  }
  const groups = axis === "row" ? sheet.rowGroups : sheet.colGroups;
  if (groups) {
    const next: RowColGroup[] = [];
    for (const g of groups) {
      // a group keeps its first/last surviving index
      let s: number | null = null;
      let e: number | null = null;
      for (let i = g.start; i <= g.end; i++) {
        const n = map(i);
        if (n === null) continue;
        s = s === null ? n : Math.min(s, n);
        e = e === null ? n : Math.max(e, n);
      }
      if (s !== null && e !== null) next.push({ ...g, start: s, end: e });
    }
    if (axis === "row") sheet.rowGroups = next;
    else sheet.colGroups = next;
  }
  if (sheet.tables) {
    sheet.tables = sheet.tables.flatMap((t) => {
      if (axis === "col") {
        const [a, b] = parseCols(t.columns)!;
        let s: number | null = null;
        let e: number | null = null;
        for (let i = a; i <= b; i++) {
          const n = map(i);
          if (n === null) continue;
          s = s === null ? n : Math.min(s, n);
          e = e === null ? n : Math.max(e, n);
        }
        return s === null || e === null ? [] : [{ ...t, columns: `${colToLetters(s)}:${colToLetters(e)}` }];
      }
      const [h1, h2] = parseRows(t.headerRows)!;
      const nh1 = map(h1);
      const nh2 = map(h2);
      if (nh1 === null || nh2 === null) return [];
      let footer = t.footerRows;
      if (footer) {
        const [f1, f2] = parseRows(footer)!;
        const nf1 = map(f1);
        const nf2 = map(f2);
        footer = nf1 === null || nf2 === null ? null : nf1 === nf2 ? `${nf1 + 1}` : `${nf1 + 1}:${nf2 + 1}`;
      }
      return [{ ...t, headerRows: nh1 === nh2 ? `${nh1 + 1}` : `${nh1 + 1}:${nh2 + 1}`, footerRows: footer }];
    });
  }
  if (sheet.frozenRows && axis === "row") {
    const n = map(sheet.frozenRows - 1);
    if (n !== null) sheet.frozenRows = n + 1;
  }
  ed.dirty();
}

function sortBlock(ed: Editor, sheet: SheetData, rect: Rect, by: number, desc: boolean, wholeRows: boolean): void {
  const si = ed.wb.sheets.indexOf(sheet);
  const calc = ed.calcNow();
  if (wholeRows) checkMergesForMove(ed, sheet, "row", rect.r1, rect.r2);
  const n = rect.r2 - rect.r1 + 1;
  // formulas that spill down this column can't be sorted
  for (let r = rect.r1; r <= rect.r2; r++) {
    const from = calc.spilledFrom(si, r, by);
    if (from && from.row >= rect.r1 && from.row <= rect.r2) refuse("spilledColumn", `${colToLetters(by)} is filled by one formula from ${addrToA1(from.row, from.col)}, which a sort cannot split.`);
  }
  const keys: Scalar[] = [];
  for (let r = rect.r1; r <= rect.r2; r++) {
    const rec = ed.get(sheet, r, by);
    let v = calc.value(si, r, by);
    if (rec?.dd && typeof v === "string") {
      const dd = ed.wb.dropdowns?.[rec.dd];
      const idx = dd?.options.findIndex((o) => o.label === v) ?? -1;
      if (idx >= 0) v = idx; // dropdown labels sort in the order of their options
    }
    keys.push(v);
  }
  const order = Array.from({ length: n }, (_, i) => i);
  order.sort((x, y) => sortCompare(keys[x]!, keys[y]!, desc) || x - y);
  // destination row of each source row
  const dest = new Map<number, number>();
  order.forEach((src, i) => dest.set(rect.r1 + src, rect.r1 + i));
  const moved = new Map<string, CellRecord>();
  for (let r = rect.r1; r <= rect.r2; r++)
    for (const [key, rec] of Object.entries(sheet.cells)) {
      const { row, col } = parseKey(key);
      if (row !== r) continue;
      if (!wholeRows && (col < rect.c1 || col > rect.c2)) continue;
      const to = dest.get(row)!;
      const next = structuredClone(rec);
      if (next.f && to !== row) next.f = transformRefs(next.f, sheet.name, shiftForCopy(to - row, 0));
      moved.set(cellKey(to, col), next);
      delete sheet.cells[key];
    }
  for (const [k, rec] of moved) sheet.cells[k] = rec;
  if (wholeRows && sheet.rowHeights) {
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(sheet.rowHeights)) next[String(dest.get(Number(k)) ?? Number(k))] = v;
    sheet.rowHeights = next;
  }
  ed.dirty();
}

function upsertGroup(list: RowColGroup[], a: number, b: number, collapsed: boolean): void {
  const hit = list.find((g) => g.start === a && g.end === b);
  if (hit) {
    hit.collapsed = collapsed;
    return;
  }
  for (const g of list) {
    const overlap = g.start <= b && a <= g.end;
    const nested = (a >= g.start && b <= g.end) || (g.start >= a && g.end <= b);
    if (overlap && !nested) refuse("groupsOverlap", "Groups nest, but never partly overlap.");
  }
  list.push({ start: a, end: b, collapsed });
  list.sort((x, y) => x.start - y.start || y.end - x.end);
}

function checkOptions(raw: unknown, existing: DropdownOption[] | null): DropdownOption[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) refuse("badOptions", "options is a list of 1 to 100 options.");
  const seen = new Set<string>();
  return (raw as Array<Record<string, unknown>>).map((o, i) => {
    const label = String(o.label ?? "").trim();
    if (!label || label.length > 100) refuse("badOptions", `Option ${i + 1}: a label has 1 to 100 characters.`);
    if (seen.has(label.toLowerCase())) refuse("badOptions", `Two options are "${label}".`);
    seen.add(label.toLowerCase());
    const color = o.color === undefined ? ({ kind: "none" } as SheetColor) : checkColor(o.color, `option "${label}"`);
    let optionId = typeof o.optionId === "string" ? o.optionId : null;
    if (optionId && existing && !existing.some((x) => x.optionId === optionId)) refuse("badOptions", `No option has the id ${optionId}.`);
    optionId ??= newId("opt");
    return { optionId, label, color };
  });
}

function gcDropdowns(ed: Editor): void {
  const used = new Set<string>();
  for (const sh of ed.wb.sheets) for (const rec of Object.values(sh.cells)) if (rec.dd) used.add(rec.dd);
  for (const id of Object.keys(ed.wb.dropdowns ?? {})) if (!used.has(id)) delete ed.wb.dropdowns![id];
}

function checkBorder(raw: unknown): BorderLine {
  const b = raw as Record<string, unknown>;
  if (!b || typeof b !== "object") refuse("badBorder", `A border is {"kind":"none"} or {"kind":"line","style","color"}.`);
  if (b.kind === "none") return { kind: "none" };
  if (b.kind !== "line") refuse("badBorder", `A border is {"kind":"none"} or {"kind":"line","style","color"}.`);
  if (!["thin", "medium", "thick", "dashed", "dotted", "double"].includes(String(b.style)))
    refuse("badBorder", "style is thin, medium, thick, dashed, dotted or double.");
  return { kind: "line", style: b.style as "thin", color: b.color === undefined ? { kind: "none" } : checkColor(b.color, "border.color") };
}

/** About 6.2 px per character of 10pt text, wider for capitals and bold. */
export function approxMeasure(text: string, sizePt: number, bold: boolean): number {
  let w = 0;
  for (const ch of text) {
    if (/[A-Z@MW%]/.test(ch)) w += 8.6;
    else if (/[il.,:;'|!]/.test(ch)) w += 3.2;
    else if (/[0-9]/.test(ch)) w += 7;
    else if (ch === " ") w += 3.6;
    else if (/[　-鿿]/.test(ch)) w += 13;
    else w += 6.6;
  }
  return w * (sizePt / 10) * (bold ? 1.07 : 1);
}

/* ------------------------------------------------------------------- apply */

const UNSUPPORTED = new Set([
  "saveAsDefaults",
  "removeDefaults",
  "resetToDefaults",
  "setLimits",
  "setProtection",
  "setPivotTable",
]);

/**
 * Applies a list of edits as one revision: all land or none does. Edits are made in order, each
 * on what the ones before it left.
 */
export function applyEdits(wb: Workbook, base: number | null, edits: Edit[], opts: ApplyOptions = {}): ApplyResult {
  if (!opts.force && base !== wb.revision) {
    return {
      ok: false,
      refusal: "baseIsNotTheRevision",
      detail: `The Sheet is at revision ${wb.revision}, not ${String(base)}: someone has edited it since. Read the cells again, then send the edits with base ${wb.revision}.`,
    };
  }
  if (!Array.isArray(edits) || edits.length === 0) return { ok: false, refusal: "noEdits", detail: "edits is a list of at least one edit." };
  if (edits.length > 64) return { ok: false, refusal: "tooManyEdits", detail: "One update takes at most 64 edits. Send more in parts." };
  const ed = new Editor(structuredClone(wb), opts);
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i]!;
    const kind = String(e?.kind ?? "");
    try {
      if (UNSUPPORTED.has(kind)) refuse("notSupportedYet", `${kind} is not supported in Karli's Sheets yet.`);
      const h = handlers[kind];
      if (!h) refuse("unknownEdit", `There is no edit "${kind}". Edits: ${Object.keys(handlers).join(", ")}.`);
      h!(ed, e as Record<string, unknown>);
    } catch (x) {
      if (x instanceof Refusal) return { ok: false, refusal: x.refusal, detail: x.message, editIndex: i, ...x.extra };
      return { ok: false, refusal: "internal", detail: x instanceof Error ? x.message : String(x), editIndex: i };
    }
  }
  ed.wb.revision = wb.revision + 1;
  const changes: EditChange[] = [...ed.changes].map(([sheetId, ranges]) => ({ sheetId, ranges }));
  return { ok: true, workbook: ed.wb, revision: ed.wb.revision, changes };
}

export { dateToSerial, timeToSerial };
