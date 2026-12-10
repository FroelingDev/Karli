import { addrToA1, cellKey, colToLetters, parseRange, rectToA1, rectsIntersect, type Rect } from "./address.js";
import { Calc, type SpillInfo } from "./calc.js";
import { filledRange } from "./model.js";
import { formatValue } from "./numfmt.js";
import { isError, type CellFormat, type Scalar, type SheetData, type Workbook } from "./types.js";
import { parseTyped, patternHasDate, patternHasTime, serialToIsoDate, serialToIsoTime } from "./values.js";

/** Most cells one read returns. */
export const READ_CELL_LIMIT = 10_000;

export class ReadError extends Error {
  constructor(
    readonly refusal: string,
    detail: string,
  ) {
    super(detail);
  }
}

function findSheet(wb: Workbook, name: string): SheetData {
  const s = wb.sheets.find((x) => x.name.toLowerCase() === String(name ?? "").toLowerCase());
  if (!s) throw new ReadError("noSuchSheet", `There is no sheet named "${name}". Sheets: ${wb.sheets.map((x) => x.name).join(", ")}.`);
  return s;
}

function rangesOf(sheet: SheetData, ranges: unknown): Rect[] {
  const list = Array.isArray(ranges) ? ranges : ranges === undefined ? [] : [ranges];
  if (!list.length) {
    const used = filledRange(sheet);
    return used ? [parseRange(used)!] : [];
  }
  return list.map((r) => {
    const rect = parseRange(String(r));
    if (!rect) throw new ReadError("badRange", `"${String(r)}" is not a range such as A1:C4.`);
    return rect;
  });
}

/* ------------------------------------------------------------ readSheets */

export function readSheets(wb: Workbook): Record<string, unknown> {
  return {
    revision: wb.revision,
    locale: wb.locale,
    timeZone: wb.timeZone,
    sheets: wb.sheets.map((s) => ({
      name: s.name,
      filledRange: filledRange(s),
      rowCount: s.rowCount,
      columnCount: s.columnCount,
      ...(s.frozenRows ? { lastFrozenRow: s.frozenRows } : {}),
      ...(s.frozenCols ? { lastFrozenColumn: colToLetters(s.frozenCols - 1) } : {}),
      ...(s.hidden ? { isHidden: true } : {}),
      ...(s.gridlinesHidden ? { areGridlinesHidden: true } : {}),
      ...(s.merges?.length ? { mergedRanges: s.merges } : {}),
      ...(s.tables?.length
        ? { cellTables: s.tables.map((t) => ({ cellTableId: t.id, columns: t.columns, headerRows: t.headerRows, footerRows: t.footerRows })) }
        : {}),
      ...(s.rowGroups?.length ? { rowGroups: s.rowGroups.map((g) => ({ rows: `${g.start + 1}:${g.end + 1}`, isCollapsed: g.collapsed })) } : {}),
      ...(s.colGroups?.length
        ? { columnGroups: s.colGroups.map((g) => ({ columns: `${colToLetters(g.start)}:${colToLetters(g.end)}`, isCollapsed: g.collapsed })) }
        : {}),
      ...(s.charts?.length
        ? {
            charts: s.charts.map((c) => ({
              chartId: c.id,
              type: c.type,
              title: c.title,
              range: c.range,
              ...(c.stacked ? { stacked: true } : {}),
            })),
          }
        : {}),
      ...(s.conditionalFormats?.length
        ? {
            conditionalFormats: s.conditionalFormats.map((r) => ({
              ruleId: r.id,
              ranges: r.ranges,
              kind: r.kind,
              ...(r.value !== undefined ? { value: r.value } : {}),
              ...(r.value2 !== undefined ? { value2: r.value2 } : {}),
            })),
          }
        : {}),
      ...(s.filter ? { filter: s.filter } : {}),
    })),
    ...(wb.namedRanges?.length ? { namedRanges: wb.namedRanges } : {}),
  };
}

/* ------------------------------------------------------------- readCells */

/** A scalar as Claude reads it: numbers under a format come with what the cell shows. */
export function scalarOut(v: Scalar, pattern: string | undefined): unknown {
  if (v === null) return null;
  if (isError(v)) return v.why ? { error: v.error, why: v.why } : { error: v.error };
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    // Text that would be read back as something else keeps a leading apostrophe.
    const back = parseTyped(v);
    return back.formula !== undefined || back.value !== v ? `'${v}` : v;
  }
  if (pattern && pattern !== "General" && pattern !== "@") {
    const hasDate = patternHasDate(pattern);
    const hasTime = patternHasTime(pattern);
    if (hasDate && !hasTime && Number.isInteger(v)) return { date: serialToIsoDate(v) };
    if (hasTime && !hasDate && v >= 0 && v < 1) return { time: serialToIsoTime(v) };
    if (hasDate && hasTime) return { dateTime: `${serialToIsoDate(Math.floor(v))}T${serialToIsoTime(v - Math.floor(v))}` };
    const shown = formatValue(v, pattern).text;
    return { number: v, shown };
  }
  return v;
}

export interface ReadCellsResult {
  revision: number;
  sheet: string;
  ranges: Array<{ range: string; rows: unknown[][] }>;
  mergedRanges?: string[];
  dropdowns?: Array<{ dropdownId: string; ranges: string[]; allowsSeveral?: boolean; options: Array<{ optionId: string; label: string; color: unknown }> }>;
  spills?: Array<{ cell: string } & SpillInfo>;
}

export function readCells(wb: Workbook, args: { sheet: string; ranges?: unknown }, calc?: Calc): ReadCellsResult {
  const sheet = findSheet(wb, args.sheet);
  const rects = rangesOf(sheet, args.ranges);
  const total = rects.reduce((n, r) => n + (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1), 0);
  if (total > READ_CELL_LIMIT)
    throw new ReadError("readTooBig", `That is ${total.toLocaleString("en-US")} cells; one read returns up to ${READ_CELL_LIMIT.toLocaleString("en-US")}. Read smaller ranges.`);
  const c = calc ?? new Calc(wb);
  const si = wb.sheets.indexOf(sheet);
  const ddUsed = new Map<string, Set<string>>();
  const spills: Array<{ cell: string } & SpillInfo> = [];
  const out = rects.map((rect) => {
    const rows: unknown[][] = [];
    for (let r = rect.r1; r <= rect.r2; r++) {
      const row: unknown[] = [];
      for (let col = rect.c1; col <= rect.c2; col++) {
        const rec = sheet.cells[cellKey(r, col)];
        const pattern = c.effectivePattern(si, r, col);
        const v = c.value(si, r, col);
        if (rec?.dd) {
          const set = ddUsed.get(rec.dd) ?? new Set<string>();
          set.add(addrToA1(r, col));
          ddUsed.set(rec.dd, set);
        }
        if (rec?.f !== undefined) {
          row.push({ formula: rec.f, value: scalarOut(v, pattern) });
          const info = c.spillInfo(si, r, col);
          if (info) spills.push({ cell: addrToA1(r, col), ...info });
          continue;
        }
        const from = c.spilledFrom(si, r, col);
        if (from && !(from.row === r && from.col === col)) {
          row.push({ spilledFrom: addrToA1(from.row, from.col), value: scalarOut(v, pattern) });
          continue;
        }
        if (rec?.md !== undefined) {
          row.push({ markdown: rec.md });
          continue;
        }
        if (rec?.dd) {
          row.push(v === null ? null : String(v));
          continue;
        }
        if (rec?.cb && typeof v === "boolean") {
          row.push(v);
          continue;
        }
        row.push(scalarOut(v, pattern));
      }
      rows.push(row);
    }
    return { range: rectToA1(rect), rows };
  });
  const merged = (sheet.merges ?? []).filter((m) => {
    const mr = parseRange(m);
    return mr && rects.some((r) => rectsIntersect(r, mr));
  });
  const res: ReadCellsResult = { revision: wb.revision, sheet: sheet.name, ranges: out };
  if (merged.length) res.mergedRanges = merged;
  if (ddUsed.size)
    res.dropdowns = [...ddUsed].flatMap(([id, cells]) => {
      const dd = wb.dropdowns?.[id];
      if (!dd) return [];
      return [
        {
          dropdownId: id,
          ranges: compactCells([...cells]),
          ...(dd.allowsSeveral ? { allowsSeveral: true } : {}),
          options: dd.options.map((o) => ({ optionId: o.optionId, label: o.label, color: o.color })),
        },
      ];
    });
  if (spills.length) res.spills = spills;
  return res;
}

/** Joins single cells into column runs: A2, A3, A4 → A2:A4. */
function compactCells(cells: string[]): string[] {
  const parsed = cells.map((a) => parseRange(a)!).sort((x, y) => x.c1 - y.c1 || x.r1 - y.r1);
  const out: Rect[] = [];
  for (const p of parsed) {
    const last = out[out.length - 1];
    if (last && last.c1 === p.c1 && last.c2 === p.c2 && last.r2 + 1 === p.r1) last.r2 = p.r2;
    else out.push({ ...p });
  }
  return out.map(rectToA1);
}

/* ------------------------------------------------------- readCellFormats */

export function readCellFormats(wb: Workbook, args: { sheet: string; ranges?: unknown }): Record<string, unknown> {
  const sheet = findSheet(wb, args.sheet);
  const rects = rangesOf(sheet, args.ranges);
  const total = rects.reduce((n, r) => n + (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1), 0);
  if (total > READ_CELL_LIMIT * 5) throw new ReadError("readTooBig", "Read the formats of smaller ranges.");
  // Group equal formats; each group's cells become as few rectangles as row runs allow.
  const groups = new Map<string, { format: CellFormat; rects: Rect[] }>();
  for (const rect of rects)
    for (let r = rect.r1; r <= rect.r2; r++) {
      let runStart = rect.c1;
      let runKey: string | null = null;
      const flush = (end: number) => {
        if (runKey === null) return;
        const g = groups.get(runKey)!;
        const prev = g.rects.find((x) => x.c1 === runStart && x.c2 === end && x.r2 === r - 1);
        if (prev) prev.r2 = r;
        else g.rects.push({ r1: r, r2: r, c1: runStart, c2: end });
      };
      for (let col = rect.c1; col <= rect.c2 + 1; col++) {
        const rec = col <= rect.c2 ? sheet.cells[cellKey(r, col)] : undefined;
        const fmt: CellFormat | undefined = rec?.s;
        const extra = rec?.cb ? { cellControl: { kind: "checkbox" } } : rec?.dd ? { cellControl: { kind: "dropdown", dropdownId: rec.dd } } : {};
        const full = fmt || Object.keys(extra).length ? { ...(fmt ?? {}), ...extra } : null;
        const key = col <= rect.c2 && full ? JSON.stringify(full) : null;
        if (key !== runKey) {
          flush(col - 1);
          runKey = key;
          runStart = col;
          if (key && !groups.has(key)) groups.set(key, { format: full as CellFormat, rects: [] });
        }
      }
    }
  return {
    revision: wb.revision,
    sheet: sheet.name,
    formats: [...groups.values()].map((g) => ({ ranges: g.rects.map(rectToA1), format: g.format })),
    ...(sheet.colWidths && Object.keys(sheet.colWidths).length
      ? { columnWidths: Object.fromEntries(Object.entries(sheet.colWidths).map(([k, v]) => [colToLetters(Number(k)), v])) }
      : {}),
    ...(sheet.rowHeights && Object.keys(sheet.rowHeights).length
      ? { rowHeights: Object.fromEntries(Object.entries(sheet.rowHeights).map(([k, v]) => [String(Number(k) + 1), v])) }
      : {}),
  };
}
