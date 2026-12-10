import { cellKey, parseRange, type Rect } from "./address.js";
import type { Calc } from "./calc.js";
import { formatValue } from "./numfmt.js";
import {
  isError,
  type ConditionalFormatRule,
  type Scalar,
  type SheetColor,
  type SheetData,
} from "./types.js";

/* ----------------------------------------------------------- chart series */

export interface ChartSeriesData {
  name: string;
  values: number[];
}

export interface ExtractedChartData {
  categories: string[];
  series: ChartSeriesData[];
}

function cellDisplayLabel(calc: Calc, si: number, r: number, c: number): string {
  const v = calc.value(si, r, c);
  if (v === null) return "";
  if (isError(v)) return v.error;
  const pattern = calc.effectivePattern(si, r, c);
  return formatValue(v, pattern).text;
}

function cellNumericValue(v: Scalar): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,%\s,]/g, "");
    const n = Number(cleaned);
    if (cleaned !== "" && Number.isFinite(n)) return n;
  }
  return 0;
}

/**
 * Extracts chart categories and numeric series from a sheet range (e.g. `A1:C8`).
 * - Multi-column range: first column = categories, remaining columns = series.
 * - Single-column range: row numbers = categories, column = 1 series.
 * - Automatically detects whether row 1 of the range is a header row.
 */
export function extractChartData(
  sheet: SheetData,
  si: number,
  calc: Calc,
  rangeStr: string,
): ExtractedChartData {
  const rect = parseRange(rangeStr);
  if (!rect) return { categories: [], series: [] };
  const rowCount = rect.r2 - rect.r1 + 1;
  const colCount = rect.c2 - rect.c1 + 1;
  if (rowCount <= 0 || colCount <= 0) return { categories: [], series: [] };

  // Detect header row: if any series cell in first row is non-numeric text
  let hasHeader = false;
  if (rowCount >= 2) {
    const startSeriesCol = colCount > 1 ? rect.c1 + 1 : rect.c1;
    for (let c = startSeriesCol; c <= rect.c2; c++) {
      const v = calc.value(si, rect.r1, c);
      if (typeof v === "string" && v.trim() !== "" && Number.isNaN(Number(v.replace(/[$,%\s,]/g, "")))) {
        hasHeader = true;
        break;
      }
    }
  }

  const dataStartRow = hasHeader ? rect.r1 + 1 : rect.r1;
  const categories: string[] = [];

  if (colCount === 1) {
    const name = hasHeader ? cellDisplayLabel(calc, si, rect.r1, rect.c1) || "Series 1" : "Series 1";
    const values: number[] = [];
    for (let r = dataStartRow; r <= rect.r2; r++) {
      const v = calc.value(si, r, rect.c1);
      if (v === null && !sheet.cells[cellKey(r, rect.c1)]) continue;
      categories.push(`Row ${r + 1}`);
      values.push(cellNumericValue(v));
    }
    return { categories, series: [{ name, values }] };
  }

  const series: ChartSeriesData[] = [];
  for (let c = rect.c1 + 1; c <= rect.c2; c++) {
    const name = hasHeader
      ? cellDisplayLabel(calc, si, rect.r1, c) || `Series ${c - rect.c1}`
      : `Series ${c - rect.c1}`;
    series.push({ name, values: [] });
  }

  for (let r = dataStartRow; r <= rect.r2; r++) {
    let anyFilled = false;
    for (let c = rect.c1; c <= rect.c2; c++) {
      if (calc.value(si, r, c) !== null) {
        anyFilled = true;
        break;
      }
    }
    if (!anyFilled) continue;
    categories.push(cellDisplayLabel(calc, si, r, rect.c1) || `${r - dataStartRow + 1}`);
    for (let c = rect.c1 + 1; c <= rect.c2; c++) {
      series[c - rect.c1 - 1]!.values.push(cellNumericValue(calc.value(si, r, c)));
    }
  }

  return { categories, series };
}

/* ----------------------------------------------------------- column filters */

/** Display string used for filter value matching (matches what users see in the grid). */
export function filterDisplayValue(calc: Calc, si: number, row: number, col: number): string {
  const v = calc.value(si, row, col);
  if (v === null) return "(Blanks)";
  if (isError(v)) return v.error;
  const text = formatValue(v, calc.effectivePattern(si, row, col)).text.trim();
  return text === "" ? "(Blanks)" : text;
}

/** Returns the set of 0-based row indices hidden by `sheet.filter`. */
export function filteredOutRows(sheet: SheetData, si: number, calc: Calc): Set<number> {
  const hidden = new Set<number>();
  const filter = sheet.filter;
  if (!filter) return hidden;
  const rect = parseRange(filter.range);
  if (!rect) return hidden;

  const activeCols = Object.entries(filter.columns ?? {}).filter(
    ([, crit]) =>
      (Array.isArray(crit.hiddenValues) && crit.hiddenValues.length > 0) ||
      (typeof crit.textContains === "string" && crit.textContains.trim() !== ""),
  );
  if (activeCols.length === 0) return hidden;

  for (let r = rect.r1 + 1; r <= rect.r2; r++) {
    for (const [colKey, crit] of activeCols) {
      const c = Number(colKey);
      if (!Number.isInteger(c) || c < rect.c1 || c > rect.c2) continue;
      const val = filterDisplayValue(calc, si, r, c);
      if (crit.hiddenValues?.includes(val)) {
        hidden.add(r);
        break;
      }
      if (crit.textContains && crit.textContains.trim() !== "") {
        if (!val.toLowerCase().includes(crit.textContains.trim().toLowerCase())) {
          hidden.add(r);
          break;
        }
      }
    }
  }
  return hidden;
}

/** Lists unique filter display values and counts for one column in the filtered range. */
export function filterColumnValues(
  sheet: SheetData,
  si: number,
  calc: Calc,
  col: number,
): Array<{ value: string; count: number }> {
  const filter = sheet.filter;
  if (!filter) return [];
  const rect = parseRange(filter.range);
  if (!rect || col < rect.c1 || col > rect.c2) return [];
  const counts = new Map<string, number>();
  for (let r = rect.r1 + 1; r <= rect.r2; r++) {
    const val = filterDisplayValue(calc, si, r, col);
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => {
      if (a.value === "(Blanks)") return 1;
      if (b.value === "(Blanks)") return -1;
      return a.value.localeCompare(b.value, undefined, { numeric: true });
    });
}

/* -------------------------------------------------- conditional formatting */

export interface ConditionalFormatMatch {
  fillColor?: SheetColor;
  textColor?: SheetColor;
  bold?: boolean;
  /** 0..1 normalized position for `colorScale` or `dataBar`. */
  scaleRatio?: number;
  scaleMinColor?: SheetColor;
  scaleMaxColor?: SheetColor;
  dataBarRatio?: number;
  dataBarColor?: SheetColor;
}

interface RangeExtents {
  min: number;
  max: number;
}

export interface ConditionalFormatEvaluator {
  evalCell(row: number, col: number): ConditionalFormatMatch | null;
}

function inRect(rect: Rect, row: number, col: number): boolean {
  return row >= rect.r1 && row <= rect.r2 && col >= rect.c1 && col <= rect.c2;
}

/** Precomputes parsed ranges & min/max extents for all conditional rules on a sheet. */
export function buildConditionalEvaluator(
  sheet: SheetData,
  si: number,
  calc: Calc,
): ConditionalFormatEvaluator | null {
  const rules = sheet.conditionalFormats;
  if (!rules || rules.length === 0) return null;

  const compiled = rules.map((rule) => {
    const rects = rule.ranges.map((r) => parseRange(r)).filter((x): x is Rect => x !== null);
    let extents: RangeExtents | null = null;
    if (rule.kind === "colorScale" || rule.kind === "dataBar") {
      let min = Infinity;
      let max = -Infinity;
      for (const rect of rects) {
        for (let r = rect.r1; r <= rect.r2; r++) {
          for (let c = rect.c1; c <= rect.c2; c++) {
            const v = calc.value(si, r, c);
            if (typeof v === "number" && Number.isFinite(v)) {
              if (v < min) min = v;
              if (v > max) max = v;
            }
          }
        }
      }
      if (Number.isFinite(min) && Number.isFinite(max)) extents = { min, max };
    }
    return { rule, rects, extents };
  });

  const numOf = (v: number | string | undefined): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
    return null;
  };

  return {
    evalCell(row: number, col: number): ConditionalFormatMatch | null {
      let result: ConditionalFormatMatch | null = null;
      for (const { rule, rects, extents } of compiled) {
        if (!rects.some((rect) => inRect(rect, row, col))) continue;
        const v = calc.value(si, row, col);
        if (isError(v)) continue;

        if (rule.kind === "colorScale") {
          if (typeof v !== "number" || !Number.isFinite(v) || !extents) continue;
          const span = extents.max - extents.min;
          const ratio = span <= 0 ? 0.5 : Math.max(0, Math.min(1, (v - extents.min) / span));
          result = {
            ...(result ?? {}),
            scaleRatio: ratio,
            scaleMinColor: rule.minColor ?? { kind: "standard", hue: "red", shade: 100 },
            scaleMaxColor: rule.maxColor ?? { kind: "standard", hue: "green", shade: 300 },
          };
          continue;
        }

        if (rule.kind === "dataBar") {
          if (typeof v !== "number" || !Number.isFinite(v) || !extents) continue;
          const lo = Math.min(0, extents.min);
          const span = extents.max - lo;
          const ratio = span <= 0 ? 0 : Math.max(0, Math.min(1, (v - lo) / span));
          result = {
            ...(result ?? {}),
            dataBarRatio: ratio,
            dataBarColor: rule.barColor ?? { kind: "standard", hue: "teal", shade: 200 },
          };
          continue;
        }

        if (matchesRule(rule, v, numOf)) {
          result = {
            ...(result ?? {}),
            ...(rule.fillColor ? { fillColor: rule.fillColor } : {}),
            ...(rule.textColor ? { textColor: rule.textColor } : {}),
            ...(rule.bold ? { bold: true } : {}),
          };
        }
      }
      return result;
    },
  };
}

function matchesRule(
  rule: ConditionalFormatRule,
  v: Exclude<Scalar, { error: string }>,
  numOf: (x: number | string | undefined) => number | null,
): boolean {
  switch (rule.kind) {
    case "isEmpty":
      return v === null || (typeof v === "string" && v.trim() === "");
    case "notEmpty":
      return v !== null && (typeof v !== "string" || v.trim() !== "");
    case "greaterThan": {
      const target = numOf(rule.value);
      return typeof v === "number" && target !== null && v > target;
    }
    case "lessThan": {
      const target = numOf(rule.value);
      return typeof v === "number" && target !== null && v < target;
    }
    case "between": {
      const lo = numOf(rule.value);
      const hi = numOf(rule.value2);
      if (typeof v !== "number" || lo === null || hi === null) return false;
      return v >= Math.min(lo, hi) && v <= Math.max(lo, hi);
    }
    case "equals": {
      if (v === null) return false;
      const targetNum = numOf(rule.value);
      if (typeof v === "number" && targetNum !== null) return v === targetNum;
      return String(v).toLowerCase() === String(rule.value ?? "").toLowerCase();
    }
    case "notEquals": {
      if (v === null) return false;
      const targetNum = numOf(rule.value);
      if (typeof v === "number" && targetNum !== null) return v !== targetNum;
      return String(v).toLowerCase() !== String(rule.value ?? "").toLowerCase();
    }
    case "contains": {
      if (v === null) return false;
      const q = String(rule.value ?? "").toLowerCase();
      return q !== "" && String(v).toLowerCase().includes(q);
    }
    case "notContains": {
      if (v === null) return false;
      const q = String(rule.value ?? "").toLowerCase();
      return q !== "" && !String(v).toLowerCase().includes(q);
    }
    default:
      return false;
  }
}
