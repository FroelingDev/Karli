import {
  Calc,
  filledRange,
  isDateFormat,
  isError,
  parseRange,
  serialToIsoDate,
  serialToIsoTime,
  type Workbook,
} from "@karli/sheets";
import type { Loaded, Row } from "./types.js";

const MAX_ROWS = 20_000;

/**
 * A range of a Karli Sheet as rows: its first row names the columns. Numbers stay numbers,
 * dates become `YYYY-MM-DD` (with a time when the format shows one), errors become null.
 */
export function sheetToLoaded(wb: Workbook, sheetName?: string, range?: string): Loaded {
  const si = sheetName ? wb.sheets.findIndex((s) => s.name.toLowerCase() === sheetName.toLowerCase()) : 0;
  const sheet = wb.sheets[si];
  if (!sheet) {
    return {
      status: "error",
      data: [],
      columns: [],
      message: `The Sheet has no tab named “${sheetName}”. Tabs: ${wb.sheets.map((s) => s.name).join(", ")}.`,
    };
  }
  const a1 = range ?? filledRange(sheet);
  if (!a1) return { status: "ok", data: [], columns: [] };
  const rect = parseRange(a1);
  if (!rect) return { status: "error", data: [], columns: [], message: `“${a1}” isn't a range like A1:F200.` };
  const calc = new Calc(wb);
  const cell = (row: number, col: number): unknown => {
    const v = calc.value(si, row, col);
    if (v === null || v === undefined) return null;
    if (isError(v)) return null;
    if (typeof v === "number") {
      const pattern = calc.effectivePattern(si, row, col);
      if (pattern && isDateFormat(pattern)) {
        const hasDate = /[dy]/i.test(pattern.replace(/"[^"]*"/g, ""));
        const hasTime = /[hs]/i.test(pattern.replace(/"[^"]*"/g, ""));
        if (hasDate && hasTime) return `${serialToIsoDate(v)}T${serialToIsoTime(v)}`;
        if (hasTime && !hasDate) return serialToIsoTime(v);
        return serialToIsoDate(v);
      }
    }
    return v;
  };
  const header: string[] = [];
  const seen = new Map<string, number>();
  for (let c = rect.c1; c <= rect.c2; c++) {
    const raw = cell(rect.r1, c);
    const base = raw === null || raw === "" ? `column_${c - rect.c1 + 1}` : String(raw).trim();
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    header.push(n === 0 ? base : `${base}_${n + 1}`);
  }
  const rows: Row[] = [];
  let truncated = false;
  for (let r = rect.r1 + 1; r <= rect.r2; r++) {
    const row: Row = {};
    let any = false;
    for (let c = rect.c1; c <= rect.c2; c++) {
      const v = cell(r, c);
      if (v !== null && v !== "") any = true;
      row[header[c - rect.c1]!] = v === "" ? null : v;
    }
    if (!any) continue;
    if (rows.length >= MAX_ROWS) {
      truncated = true;
      break;
    }
    rows.push(row);
  }
  return { status: "ok", data: rows, columns: header, ...(truncated ? { truncated } : {}) };
}
