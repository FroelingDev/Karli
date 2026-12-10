import { err, isError, type CellError, type Scalar } from "../types.js";
import { parseDateTime } from "../values.js";

/** A reference that has not been read yet. Sheet is an index into the workbook. */
export interface RangeV {
  t: "range";
  sheet: number;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface ArrayV {
  t: "array";
  data: Scalar[][];
}

export interface LambdaV {
  t: "lambda";
  params: string[];
  body: import("./parse.js").Node;
}

export type Value = Scalar | RangeV | ArrayV | LambdaV;

export function isRange(v: Value): v is RangeV {
  return typeof v === "object" && v !== null && (v as RangeV).t === "range";
}
export function isArray(v: Value): v is ArrayV {
  return typeof v === "object" && v !== null && (v as ArrayV).t === "array";
}
export function isLambda(v: Value): v is LambdaV {
  return typeof v === "object" && v !== null && (v as LambdaV).t === "lambda";
}

export function arr(data: Scalar[][]): ArrayV {
  return { t: "array", data };
}

export const VALUE = (why?: string): CellError => err("#VALUE!", why);
export const DIV0 = (): CellError => err("#DIV/0!", "Division by zero.");
export const NA = (why?: string): CellError => err("#N/A", why);
export const NUM = (why?: string): CellError => err("#NUM!", why);
export const REF = (why?: string): CellError => err("#REF!", why);
export const NAME = (why?: string): CellError => err("#NAME?", why);

/** Text → number the way a spreadsheet reads text in arithmetic ("1,200", "50%", "$5", a date). */
export function textToNumber(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const m = /^([+-])?\s*([$€£¥])?\s*(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*(%)?$/.exec(t);
  if (m && (m[3] !== undefined || m[4] !== undefined)) {
    let n = Number((m[3] ?? "0").replace(/,/g, "") + (m[4] ?? ""));
    if (m[1] === "-") n = -n;
    if (m[5]) n /= 100;
    return n;
  }
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(t)) return Number(t);
  const d = parseDateTime(t);
  return d ? d.serial : null;
}

export function toNumber(v: Scalar): number | CellError {
  if (v === null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isError(v)) return v;
  const n = textToNumber(v);
  return n === null ? VALUE(`"${v.length > 40 ? v.slice(0, 40) + "…" : v}" is text, not a number.`) : n;
}

export function toText(v: Scalar, fmt?: (n: number) => string): string | CellError {
  if (v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (isError(v)) return v;
  return fmt ? fmt(v) : numberToText(v);
}

export function numberToText(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const s = n.toPrecision(15);
  return String(Number(s));
}

export function toBool(v: Scalar): boolean | CellError {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (isError(v)) return v;
  const u = v.trim().toUpperCase();
  if (u === "TRUE") return true;
  if (u === "FALSE") return false;
  return VALUE(`"${v}" is not TRUE or FALSE.`);
}

/** Blank-aware equality / ordering for comparisons and sorts (text without case). */
export function compareScalars(a: Scalar, b: Scalar): number {
  const rank = (v: Scalar) =>
    v === null ? 0 : typeof v === "number" ? 1 : typeof v === "string" ? 2 : typeof v === "boolean" ? 3 : 4;
  // Blank compares as 0 / "" / FALSE against the other side's type.
  if (a === null && b !== null) a = typeof b === "number" ? 0 : typeof b === "string" ? "" : typeof b === "boolean" ? false : a;
  if (b === null && a !== null) b = typeof a === "number" ? 0 : typeof a === "string" ? "" : typeof a === "boolean" ? false : b;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "number" && typeof b === "number") return a === b ? 0 : a < b ? -1 : 1;
  if (typeof a === "string" && typeof b === "string") {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x === y ? 0 : x < y ? -1 : 1;
  }
  if (typeof a === "boolean" && typeof b === "boolean") return a === b ? 0 : a ? 1 : -1;
  return 0;
}

/** Order for SORT / sortRows: numbers, text, FALSE, TRUE, errors, blanks last. */
export function sortCompare(a: Scalar, b: Scalar, descending: boolean): number {
  const rank = (v: Scalar) =>
    v === null ? 5 : typeof v === "number" ? 0 : typeof v === "string" ? (v === "" ? 5 : 1) : typeof v === "boolean" ? 2 : 4;
  const ra = rank(a);
  const rb = rank(b);
  if (ra === 5 || rb === 5 || ra === 4 || rb === 4) {
    if (ra !== rb) return ra - rb; // blanks and errors last either way
    return 0;
  }
  let c: number;
  if (ra !== rb) c = ra - rb;
  else c = compareScalars(a, b);
  return descending ? -c : c;
}
