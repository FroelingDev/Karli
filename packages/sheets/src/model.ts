import { cellKey, colToLetters, parseKey } from "./address.js";
import type { CellFormat, CellRecord, SheetData, Workbook } from "./types.js";

export const DEFAULT_ROWS = 1000;
export const DEFAULT_COLS = 26;
export const DEFAULT_COL_WIDTH = 104;
export const DEFAULT_ROW_HEIGHT = 28;
export const DEFAULT_FONT_SIZE = 10;

function rid(prefix: string): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${prefix}_${s}`;
}

export function newId(prefix: "sht" | "ddn" | "opt" | "tbl" | "cht" | "cfr"): string {
  return rid(prefix);
}

export function blankSheet(name: string): SheetData {
  return { id: newId("sht"), name, rowCount: DEFAULT_ROWS, columnCount: DEFAULT_COLS, cells: {} };
}

export function blankWorkbook(): Workbook {
  return { v: 1, revision: 1, locale: "en-US", timeZone: null, sheets: [blankSheet("Sheet1")] };
}

/** Reads `uiState.workbook`, migrating FortuneSheet state when that is all there is. */
export function parseWorkbook(uiState: Record<string, unknown> | undefined | null): Workbook | null {
  const raw = uiState?.workbook as Workbook | undefined;
  if (raw && raw.v === 1 && Array.isArray(raw.sheets) && raw.sheets.length > 0) {
    for (const s of raw.sheets) s.cells ??= {};
    return raw;
  }
  const legacy = uiState?.fortuneSheets;
  if (Array.isArray(legacy) && legacy.length > 0) return fromFortune(legacy as FortuneSheet[]);
  return null;
}

interface FortuneSheet {
  name?: string;
  row?: number;
  column?: number;
  celldata?: Array<{ r: number; c: number; v?: { v?: unknown; m?: unknown; f?: string; bl?: number; it?: number; fc?: string; bg?: string } | null }>;
  data?: Array<Array<{ v?: unknown; f?: string } | null>>;
}

function fromFortune(sheets: FortuneSheet[]): Workbook {
  const wb = blankWorkbook();
  wb.sheets = sheets.map((fs, i) => {
    const sh = blankSheet(fs.name || `Sheet${i + 1}`);
    sh.rowCount = Math.max(DEFAULT_ROWS, fs.row ?? 0);
    sh.columnCount = Math.max(DEFAULT_COLS, fs.column ?? 0);
    const cells: Array<{ r: number; c: number; v: { v?: unknown; f?: string; bl?: number; it?: number; fc?: string; bg?: string } }> = [];
    for (const cd of fs.celldata ?? []) if (cd.v) cells.push({ r: cd.r, c: cd.c, v: cd.v });
    if (!cells.length && fs.data)
      fs.data.forEach((row, r) => row?.forEach((v, c) => v && cells.push({ r, c, v: v as { v?: unknown; f?: string } })));
    for (const { r, c, v } of cells) {
      const rec: CellRecord = {};
      if (typeof v.f === "string" && v.f.startsWith("=")) rec.f = v.f;
      else if (typeof v.v === "number" || typeof v.v === "boolean") rec.v = v.v;
      else if (typeof v.v === "string" && v.v !== "") rec.v = v.v;
      const s: CellFormat = {};
      if (v.bl) s.font = { ...s.font, bold: true };
      if (v.it) s.font = { ...s.font, italic: true };
      if (typeof v.fc === "string" && /^#[0-9a-f]{6}$/i.test(v.fc)) s.font = { ...s.font, color: { kind: "rgb", hex: v.fc.toLowerCase() } };
      if (typeof v.bg === "string" && /^#[0-9a-f]{6}$/i.test(v.bg)) s.fillColor = { kind: "rgb", hex: v.bg.toLowerCase() };
      if (Object.keys(s).length) rec.s = s;
      if (Object.keys(rec).length) sh.cells[cellKey(r, c)] = rec;
    }
    return sh;
  });
  return wb;
}

export function hasContent(rec: CellRecord | undefined): boolean {
  return Boolean(rec && (rec.f !== undefined || rec.v !== undefined || rec.md !== undefined));
}

/** Smallest range that holds every filled cell, or null. */
export function filledRange(sheet: SheetData): string | null {
  let r1 = Infinity;
  let c1 = Infinity;
  let r2 = -1;
  let c2 = -1;
  for (const [key, rec] of Object.entries(sheet.cells)) {
    if (!hasContent(rec)) continue;
    const { row, col } = parseKey(key);
    r1 = Math.min(r1, row);
    c1 = Math.min(c1, col);
    r2 = Math.max(r2, row);
    c2 = Math.max(c2, col);
  }
  if (r2 < 0) return null;
  const a = `${colToLetters(c1)}${r1 + 1}`;
  const b = `${colToLetters(c2)}${r2 + 1}`;
  return a === b ? a : `${a}:${b}`;
}

export function colWidth(sheet: SheetData, col: number): number {
  return sheet.colWidths?.[String(col)] ?? DEFAULT_COL_WIDTH;
}

export function rowHeightSet(sheet: SheetData, row: number): number | undefined {
  return sheet.rowHeights?.[String(row)];
}

export function isRowHidden(sheet: SheetData, row: number): boolean {
  return Boolean(sheet.rowGroups?.some((g) => g.collapsed && row >= g.start && row <= g.end));
}

export function isColHidden(sheet: SheetData, col: number): boolean {
  return Boolean(sheet.colGroups?.some((g) => g.collapsed && col >= g.start && col <= g.end));
}
