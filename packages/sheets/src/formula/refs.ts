import { colToLetters, MAX_COLS, MAX_ROWS, quoteSheetName } from "../address.js";
import { tokenize, untokenize, type RefPart, type RefToken, type Token } from "./tokenize.js";

/**
 * Rewriting the references in a formula when rows, columns or sheets change, and when a
 * formula is copied to another cell.
 */

export interface RefInfo {
  /** The sheet it points at (its own sheet when the formula names none). */
  sheet: string;
  explicitSheet: boolean;
  start: RefPart;
  end?: RefPart;
}

function partText(p: RefPart): string {
  const c = p.col === undefined ? "" : `${p.colAbs ? "$" : ""}${colToLetters(p.col)}`;
  const r = p.row === undefined ? "" : `${p.rowAbs ? "$" : ""}${p.row + 1}`;
  return c + r;
}

export function refText(info: RefInfo): string {
  const prefix = info.explicitSheet ? `${quoteSheetName(info.sheet)}!` : "";
  if (!info.end) return prefix + partText(info.start);
  return `${prefix}${partText(info.start)}:${partText(info.end)}`;
}

/**
 * Calls `fn` for every reference; it returns the new reference, the same one, or null for #REF!.
 * Names of sheets compare without case. Unparseable formulas come back unchanged.
 */
export function transformRefs(formula: string, ownSheet: string, fn: (ref: RefInfo) => RefInfo | null): string {
  let tokens: Token[];
  try {
    tokens = tokenize(formula);
  } catch {
    return formula;
  }
  let changed = false;
  const out = tokens.map((t): Token => {
    if (t.type !== "ref") return t;
    const info: RefInfo = { sheet: t.sheet ?? ownSheet, explicitSheet: t.sheet !== undefined, start: t.start, end: t.end };
    const next = fn(info);
    if (next === info) return t;
    changed = true;
    if (!next) {
      const text = info.explicitSheet ? `${quoteSheetName(info.sheet)}!#REF!` : "#REF!";
      return { type: "error", text, value: "#REF!" };
    }
    const text = refText(next);
    const tok: RefToken = { type: "ref", text, sheet: next.explicitSheet ? next.sheet : undefined, start: next.start, end: next.end };
    return tok;
  });
  return changed ? untokenize(out) : formula;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Rows `at..at+count-1` inserted on `sheet`. */
export function shiftForInsert(axis: "row" | "col", sheet: string, at: number, count: number) {
  return (ref: RefInfo): RefInfo => {
    if (!same(ref.sheet, sheet)) return ref;
    const key = axis;
    const s = ref.start[key];
    const e = (ref.end ?? ref.start)[key];
    if (s === undefined && e === undefined) return ref; // whole columns when inserting rows
    const move = (v: number | undefined) => (v !== undefined && v >= at ? v + count : v);
    if (!ref.end) {
      const ns = move(s);
      return ns === s ? ref : { ...ref, start: { ...ref.start, [key]: ns } };
    }
    // A range grows when rows go in strictly inside it (after its first row).
    const ns = s !== undefined && s >= at ? s + count : s;
    const ne = e !== undefined && e >= at ? e + count : e;
    if (ns === s && ne === e) return ref;
    return { ...ref, start: { ...ref.start, [key]: ns }, end: { ...ref.end, [key]: ne } };
  };
}

/** Rows `from..to` deleted on `sheet`. */
export function shiftForDelete(axis: "row" | "col", sheet: string, from: number, to: number) {
  const n = to - from + 1;
  return (ref: RefInfo): RefInfo | null => {
    if (!same(ref.sheet, sheet)) return ref;
    const key = axis;
    const s = ref.start[key];
    const e = (ref.end ?? ref.start)[key];
    if (!ref.end) {
      if (s === undefined) return ref;
      if (s >= from && s <= to) return null;
      return s > to ? { ...ref, start: { ...ref.start, [key]: s - n } } : ref;
    }
    if (s === undefined && e === undefined) return ref;
    const lo = s ?? 0;
    const hi = e ?? Number.MAX_SAFE_INTEGER;
    if (lo >= from && hi <= to) return null;
    let ns = lo;
    let ne = hi;
    if (lo > to) ns = lo - n;
    else if (lo >= from) ns = from;
    if (hi !== Number.MAX_SAFE_INTEGER) {
      if (hi > to) ne = hi - n;
      else if (hi >= from) ne = from - 1;
    }
    if (ns === lo && ne === hi) return ref;
    return {
      ...ref,
      start: { ...ref.start, [key]: s === undefined ? undefined : ns },
      end: { ...ref.end, [key]: e === undefined ? undefined : ne },
    };
  };
}

/** Rows moved: `map(old) → new` for every row index on `sheet`. */
export function shiftForMove(axis: "row" | "col", sheet: string, map: (i: number) => number) {
  return (ref: RefInfo): RefInfo => {
    if (!same(ref.sheet, sheet)) return ref;
    const key = axis;
    const s = ref.start[key];
    const e = (ref.end ?? ref.start)[key];
    if (!ref.end) {
      if (s === undefined) return ref;
      const ns = map(s);
      return ns === s ? ref : { ...ref, start: { ...ref.start, [key]: ns } };
    }
    if (s === undefined || e === undefined) return ref;
    // A range keeps covering the rows that stay in it: map both ends, keep their order.
    const a = map(s);
    const b = map(e);
    const ns = Math.min(a, b);
    const ne = Math.max(a, b);
    if (ns === s && ne === e) return ref;
    return { ...ref, start: { ...ref.start, [key]: ns }, end: { ...ref.end, [key]: ne } };
  };
}

/** The formula copied `dr` rows down and `dc` columns right: relative parts move with it. */
export function shiftForCopy(dr: number, dc: number) {
  return (ref: RefInfo): RefInfo | null => {
    const mv = (p: RefPart): RefPart | null => {
      const row = p.row === undefined || p.rowAbs ? p.row : p.row + dr;
      const col = p.col === undefined || p.colAbs ? p.col : p.col + dc;
      if ((row !== undefined && (row < 0 || row >= MAX_ROWS)) || (col !== undefined && (col < 0 || col >= MAX_COLS))) return null;
      return { ...p, row, col };
    };
    const s = mv(ref.start);
    if (!s) return null;
    if (!ref.end) return { ...ref, start: s };
    const e = mv(ref.end);
    if (!e) return null;
    return { ...ref, start: s, end: e };
  };
}

export function renameSheetRefs(oldName: string, newName: string) {
  return (ref: RefInfo): RefInfo => (ref.explicitSheet && same(ref.sheet, oldName) ? { ...ref, sheet: newName } : ref);
}

export function deleteSheetRefs(name: string) {
  return (ref: RefInfo): RefInfo | null => (ref.explicitSheet && same(ref.sheet, name) ? null : ref);
}

/** All references in a formula (for highlighting while editing). */
export function listRefs(formula: string): Array<{ text: string; index: number; sheet?: string; start: RefPart; end?: RefPart }> {
  let tokens: Token[];
  try {
    tokens = tokenize(formula);
  } catch {
    return [];
  }
  const out: Array<{ text: string; index: number; sheet?: string; start: RefPart; end?: RefPart }> = [];
  let pos = formula.startsWith("=") ? 1 : 0;
  for (const t of tokens) {
    if (t.type === "ref") out.push({ text: t.text, index: pos, sheet: t.sheet, start: t.start, end: t.end });
    pos += t.text.length;
  }
  return out;
}
