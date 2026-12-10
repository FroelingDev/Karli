import { cellKey, parseKey, parseRange } from "./address.js";
import { evaluateNode, rangeToArray, type EvalContext, type EvalHost } from "./formula/evaluate.js";
import "./formula/fn-core.js";
import "./formula/fn-more.js";
import "./formula/fn-lookup.js";
import "./formula/fn-fallback.js";
import { parseFormula, type Node } from "./formula/parse.js";
import { FormulaSyntaxError } from "./formula/tokenize.js";
import { isArray, isLambda, isRange, type RangeV, type Value } from "./formula/values.js";
import { isDateFormat } from "./numfmt.js";
import { err, isError, type CellError, type CellRecord, type Scalar, type SheetData, type Workbook } from "./types.js";
import { nowSerial } from "./values.js";

/**
 * Works out every formula of a workbook: values, spilled lists, and the number format a
 * formula's answer comes with. Recomputes everything on each call of `recalc` — simple and
 * fast enough for everyday tables.
 */

const parseCache = new Map<string, Node | CellError>();

export function parseCached(formula: string): Node | CellError {
  let hit = parseCache.get(formula);
  if (hit) return hit;
  try {
    hit = parseFormula(formula);
  } catch (e) {
    hit = err("#ERROR!", e instanceof FormulaSyntaxError ? `The formula cannot be read: ${e.message}.` : "The formula cannot be read.");
  }
  if (parseCache.size > 20_000) parseCache.clear();
  parseCache.set(formula, hit);
  return hit;
}

export type SpillInfo =
  | { kind: "spilled"; rows: number; cols: number }
  | { kind: "blocked"; by: { kind: "filledCell"; cell: string } | { kind: "earlierFormula"; cell: string } | { kind: "endOfSheet" } };

interface Anchor {
  sheet: number;
  row: number;
  col: number;
  data: Scalar[][];
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Calc {
  readonly wb: Workbook;
  private sheetByName = new Map<string, number>();
  /** Own value of each formula cell. */
  private formulaValues = new Map<string, Scalar>();
  private spillOf = new Map<string, SpillInfo>();
  private evaluating = new Set<string>();
  /** cell → anchor key, for cells a list spills into. */
  private spillMap = new Map<string, string>();
  private anchors = new Map<string, Anchor>();
  private prevSpillMap = new Map<string, string>();
  private emptyReads = new Set<string>();
  private extentCache = new Map<number, { rows: number; cols: number }>();
  private sortedKeys = new Map<number, Array<[number, number]>>();
  private nowValue: number;
  private rng: () => number = Math.random;
  timedOut = false;
  private deadline = 0;

  constructor(wb: Workbook, opts: { now?: number } = {}) {
    this.wb = wb;
    wb.sheets.forEach((s, i) => this.sheetByName.set(s.name.toLowerCase(), i));
    this.nowValue = opts.now ?? nowSerial(wb.timeZone);
    this.recalc();
  }

  private static k(sheet: number, row: number, col: number): string {
    return `${sheet}|${row}|${col}`;
  }

  recalc(): void {
    this.deadline = Date.now() + 8000;
    this.timedOut = false;
    for (let pass = 0; pass < 3; pass++) {
      this.formulaValues.clear();
      this.spillOf.clear();
      this.anchors.clear();
      this.spillMap = new Map();
      this.emptyReads.clear();
      this.extentCache.clear();
      this.sortedKeys.clear();
      this.wb.sheets.forEach((sheet, si) => {
        for (const [key, rec] of Object.entries(sheet.cells)) {
          if (rec.f) {
            const { row, col } = parseKey(key);
            this.evalFormulaCell(si, row, col);
          }
        }
      });
      // Did anything read a cell that a list turned out to fill? Then go again with the map.
      let again = false;
      for (const k of this.emptyReads) if (this.spillMap.has(k) && !this.prevSpillMap.has(k)) again = true;
      for (const [k, a] of this.spillMap) if (this.prevSpillMap.get(k) !== a) again = again || this.emptyReads.has(k);
      this.prevSpillMap = this.spillMap;
      if (!again) break;
    }
    this.extentCache.clear();
    this.sortedKeys.clear();
  }

  sheetIndex(name: string): number {
    return this.sheetByName.get(name.toLowerCase()) ?? -1;
  }

  private rec(sheet: number, row: number, col: number): CellRecord | undefined {
    return this.wb.sheets[sheet]?.cells[cellKey(row, col)];
  }

  /** What the cell shows: its own value, a formula's answer, or what a list spills into it. */
  value(sheet: number, row: number, col: number): Scalar {
    const r = this.rec(sheet, row, col);
    if (r?.f) return this.evalFormulaCell(sheet, row, col);
    if (r && r.v !== undefined) return r.v;
    if (r?.md !== undefined) return stripMarkdown(r.md);
    const k = Calc.k(sheet, row, col);
    const anchorKey = this.spillMap.get(k) ?? this.prevSpillMap.get(k);
    if (anchorKey) {
      const a = this.anchors.get(anchorKey);
      if (!a) {
        const [s, ar, ac] = anchorKey.split("|").map(Number) as [number, number, number];
        this.evalFormulaCell(s, ar, ac);
      }
      const an = this.anchors.get(anchorKey);
      if (an && this.spillMap.get(k) === anchorKey) return an.data[row - an.row]?.[col - an.col] ?? null;
    }
    this.emptyReads.add(k);
    return null;
  }

  /** The cell is filled by a list from another cell (`D2`). */
  spilledFrom(sheet: number, row: number, col: number): { row: number; col: number } | null {
    const a = this.spillMap.get(Calc.k(sheet, row, col));
    if (!a) return null;
    const an = this.anchors.get(a)!;
    return { row: an.row, col: an.col };
  }

  spillInfo(sheet: number, row: number, col: number): SpillInfo | undefined {
    return this.spillOf.get(Calc.k(sheet, row, col));
  }

  isFormula(sheet: number, row: number, col: number): boolean {
    return Boolean(this.rec(sheet, row, col)?.f);
  }

  private evalFormulaCell(sheet: number, row: number, col: number): Scalar {
    const k = Calc.k(sheet, row, col);
    const done = this.formulaValues.get(k);
    if (done !== undefined) return done;
    if (this.evaluating.has(k)) return err("#REF!", "Circular reference: the formula reads its own cell.");
    if (Date.now() > this.deadline) {
      this.timedOut = true;
      return err("#TIMEOUT!", "The formulas took too long to work out.");
    }
    const rec = this.rec(sheet, row, col)!;
    const node = parseCached(rec.f!);
    let out: Scalar;
    if (isError(node)) {
      out = node;
    } else {
      this.evaluating.add(k);
      const prevRng = this.rng;
      this.rng = mulberry32(hashString(`${this.wb.sheets[sheet]!.id}|${row}|${col}|${rec.f}`));
      const ctx: EvalContext = { host: this.host, sheet, row, col };
      let v: Value;
      try {
        v = evaluateNode(node, ctx);
      } catch (e) {
        v = err("#ERROR!", e instanceof Error ? e.message : "The formula failed.");
      }
      this.rng = prevRng;
      // Still "evaluating" while placing: a lone ref (=B1) reads its target here.
      out = this.place(sheet, row, col, v, ctx);
      this.evaluating.delete(k);
    }
    this.formulaValues.set(k, out);
    return out;
  }

  /** Turns a formula's result into the anchor's value, spilling lists. */
  private place(sheet: number, row: number, col: number, v: Value, ctx: EvalContext): Scalar {
    if (isLambda(v)) return err("#VALUE!", "A LAMBDA must be called.");
    if (isRange(v)) {
      if (v.r1 === v.r2 && v.c1 === v.c2) return this.value(v.sheet, v.r1, v.c1);
      v = rangeToArray(v, ctx);
    }
    if (!isArray(v)) return v;
    const data = v.data;
    const h = data.length;
    const w = data[0]?.length ?? 0;
    if (h === 0 || w === 0) return err("#CALC!", "The list is empty.");
    if (h === 1 && w === 1) return data[0]![0]!;
    const sh = this.wb.sheets[sheet]!;
    const k = Calc.k(sheet, row, col);
    if (row + h > sh.rowCount || col + w > sh.columnCount) {
      this.spillOf.set(k, { kind: "blocked", by: { kind: "endOfSheet" } });
      return err("#SPILL!", "The list runs past the end of the sheet.");
    }
    for (let i = 0; i < h; i++)
      for (let j = 0; j < w; j++) {
        if (i === 0 && j === 0) continue;
        const r = this.rec(sheet, row + i, col + j);
        if (r && (r.f || r.v !== undefined || r.md !== undefined)) {
          const cell = `${colLetters(col + j)}${row + i + 1}`;
          this.spillOf.set(k, { kind: "blocked", by: { kind: "filledCell", cell } });
          return err("#SPILL!", `${cell} is in the way of the list.`);
        }
        const other = this.spillMap.get(Calc.k(sheet, row + i, col + j));
        if (other && other !== k) {
          const an = this.anchors.get(other)!;
          const cell = `${colLetters(an.col)}${an.row + 1}`;
          this.spillOf.set(k, { kind: "blocked", by: { kind: "earlierFormula", cell } });
          return err("#SPILL!", `The list of ${cell} is in the way.`);
        }
      }
    this.anchors.set(k, { sheet, row, col, data });
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (i || j) this.spillMap.set(Calc.k(sheet, row + i, col + j), k);
    this.spillOf.set(k, { kind: "spilled", rows: h, cols: w });
    this.extentCache.delete(sheet);
    this.sortedKeys.delete(sheet);
    return data[0]![0]!;
  }

  /** Last used row / column + 1 (stored cells and spills). */
  usedExtent(sheet: number): { rows: number; cols: number } {
    const hit = this.extentCache.get(sheet);
    if (hit) return hit;
    const sh = this.wb.sheets[sheet];
    let rows = 0;
    let cols = 0;
    if (sh) {
      for (const key of Object.keys(sh.cells)) {
        const rec = sh.cells[key]!;
        if (rec.f === undefined && rec.v === undefined && rec.md === undefined) continue;
        const { row, col } = parseKey(key);
        if (row + 1 > rows) rows = row + 1;
        if (col + 1 > cols) cols = col + 1;
      }
      for (const [k] of this.prevSpillMap) {
        const [s, r, c] = k.split("|").map(Number) as [number, number, number];
        if (s !== sheet) continue;
        if (r + 1 > rows) rows = r + 1;
        if (c + 1 > cols) cols = c + 1;
      }
    }
    const out = { rows, cols };
    this.extentCache.set(sheet, out);
    return out;
  }

  private sorted(sheet: number): Array<[number, number]> {
    let list = this.sortedKeys.get(sheet);
    if (list) return list;
    const sh = this.wb.sheets[sheet]!;
    const seen = new Set<string>();
    list = [];
    for (const key of Object.keys(sh.cells)) {
      const rec = sh.cells[key]!;
      if (rec.f === undefined && rec.v === undefined && rec.md === undefined) continue;
      const { row, col } = parseKey(key);
      list.push([row, col]);
      seen.add(`${row}|${col}`);
    }
    for (const map of [this.spillMap, this.prevSpillMap])
      for (const [k] of map) {
        const [s, r, c] = k.split("|").map(Number) as [number, number, number];
        if (s !== sheet || seen.has(`${r}|${c}`)) continue;
        seen.add(`${r}|${c}`);
        list.push([r, c]);
      }
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    this.sortedKeys.set(sheet, list);
    return list;
  }

  forEachFilled(range: RangeV, fn: (v: Scalar, row: number, col: number) => void): void {
    const area = (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1);
    const sh = this.wb.sheets[range.sheet];
    if (!sh) return;
    if (area <= 4096) {
      for (let r = range.r1; r <= range.r2; r++)
        for (let c = range.c1; c <= range.c2; c++) {
          const v = this.value(range.sheet, r, c);
          if (v !== null) fn(v, r, c);
        }
      return;
    }
    for (const [r, c] of this.sorted(range.sheet)) {
      if (r < range.r1 || r > range.r2 || c < range.c1 || c > range.c2) continue;
      const v = this.value(range.sheet, r, c);
      if (v !== null) fn(v, r, c);
    }
  }

  private host: EvalHost = {
    sheetIndex: (name) => this.sheetIndex(name),
    sheetCount: () => this.wb.sheets.length,
    sheetSize: (s) => ({ rows: this.wb.sheets[s]!.rowCount, cols: this.wb.sheets[s]!.columnCount }),
    usedExtent: (s) => this.usedExtent(s),
    cell: (s, r, c) => {
      const sh = this.wb.sheets[s];
      if (!sh || r >= sh.rowCount || c >= sh.columnCount) return null;
      return this.value(s, r, c);
    },
    forEachFilled: (range, fn) => this.forEachFilled(range, fn),
    namedRange: (name) => {
      const nr = this.wb.namedRanges?.find((n) => n.name.toLowerCase() === name.toLowerCase());
      if (!nr) return null;
      const bang = nr.range.lastIndexOf("!");
      const sheetName = bang > 0 ? nr.range.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'") : "";
      const s = sheetName ? this.sheetIndex(sheetName) : 0;
      if (s < 0) return err("#REF!", `The sheet of the name ${nr.name} is gone.`);
      const rect = parseRange(nr.range.slice(bang + 1));
      if (!rect) return err("#REF!", `The name ${nr.name} points nowhere.`);
      return { t: "range", sheet: s, ...rect };
    },
    isFormulaCell: (s, r, c) => this.isFormula(s, r, c),
    now: () => this.nowValue,
    random: () => this.rng(),
  };

  /* ------------------------------------------------------- number formats */

  /** The pattern a cell is shown in: its own, or the one its formula's answer came with. */
  effectivePattern(sheet: number, row: number, col: number): string | undefined {
    const rec = this.rec(sheet, row, col);
    const own = rec?.s?.numberFormat?.pattern;
    if (own && own !== "General") return own;
    if (rec?.f) {
      const node = parseCached(rec.f);
      if (!isError(node)) return this.inferPattern(node, sheet, 0);
    }
    const from = this.spilledFrom(sheet, row, col);
    if (from) return this.effectivePattern(sheet, from.row, from.col);
    return undefined;
  }

  private refPattern(node: Extract<Node, { kind: "ref" }>, sheet: number, depth: number): string | undefined {
    const s = node.sheet === undefined ? sheet : this.sheetIndex(node.sheet);
    if (s < 0) return undefined;
    const row = node.start.row ?? 0;
    const col = node.start.col ?? 0;
    if (depth > 6) return this.rec(s, row, col)?.s?.numberFormat?.pattern;
    const own = this.rec(s, row, col)?.s?.numberFormat?.pattern;
    if (own && own !== "General") return own;
    if (this.rec(s, row, col)?.f) return this.effectivePattern(s, row, col);
    // whole column / range: first numeric cell's pattern under the header
    if (node.end) {
      const sh = this.wb.sheets[s]!;
      const r2 = node.end.row ?? Math.min(sh.rowCount - 1, row + 50);
      for (let r = row; r <= Math.min(r2, row + 50); r++) {
        const p = this.rec(s, r, col)?.s?.numberFormat?.pattern;
        if (p && p !== "General") return p;
      }
    }
    return undefined;
  }

  private inferPattern(node: Node, sheet: number, depth: number): string | undefined {
    if (depth > 8) return undefined;
    switch (node.kind) {
      case "ref":
        return this.refPattern(node, sheet, depth + 1);
      case "unary":
        return this.inferPattern(node.arg, sheet, depth + 1);
      case "binary": {
        if (!["+", "-", "*", "/"].includes(node.op)) return undefined;
        const a = this.inferPattern(node.left, sheet, depth + 1);
        const b = this.inferPattern(node.right, sheet, depth + 1);
        const ad = a !== undefined && isDateFormat(a);
        const bd = b !== undefined && isDateFormat(b);
        if (node.op === "-" && ad && bd) return undefined;
        if (node.op === "+" || node.op === "-") {
          if (ad) return a;
          if (bd && node.op === "+") return b;
          return a ?? b;
        }
        // * and /: money times a plain number stays money; percents and dates do not carry.
        const keep = (p: string | undefined) => p && !isDateFormat(p) && !p.includes("%");
        if (keep(a) && !b) return a;
        if (keep(b) && !a && node.op === "*") return b;
        return undefined;
      }
      case "call": {
        const n = node.name;
        if (["TODAY", "DATE", "EDATE", "EOMONTH", "WORKDAY", "WORKDAY.INTL", "DATEVALUE", "TO_DATE"].includes(n)) return "m/d/yyyy";
        if (n === "NOW" || n === "EPOCHTODATE") return "m/d/yyyy h:mm:ss";
        if (n === "TIME" || n === "TIMEVALUE") return "h:mm:ss AM/PM";
        const first = (i: number) => (node.args[i] ? this.inferPattern(node.args[i]!, sheet, depth + 1) : undefined);
        if (["SUM", "MIN", "MAX", "AVERAGE", "MEDIAN", "ROUND", "ROUNDUP", "ROUNDDOWN", "ABS", "MAXIFS", "MINIFS", "SUMIFS", "AVERAGEIFS", "LARGE", "SMALL", "INDEX", "IFERROR", "IFNA", "TRUNC", "CEILING", "FLOOR", "MROUND", "SUBTOTAL"].includes(n)) {
          if (n === "SUBTOTAL") return first(1);
          return first(0);
        }
        if (n === "SUMIF" || n === "AVERAGEIF") return node.args[2] ? first(2) : first(0);
        if (n === "IF") return first(1) ?? first(2);
        if (n === "VLOOKUP" || n === "HLOOKUP") return undefined;
        if (n === "XLOOKUP") return first(2);
        return undefined;
      }
      default:
        return undefined;
    }
  }
}

function colLetters(col: number): string {
  let n = col + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Plain text of a cell's limited Markdown (for formulas and sorting). */
export function stripMarkdown(md: string): string {
  return md
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*]\s+\[[ xX]\]\s+|[-*]\s+|\d+\.\s+)/, ""))
    .join("\n")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?u>/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[^\\])\*([^*]+)\*/g, "$1$2")
    .replace(/\\([*\[\]\-\\~_])/g, "$1");
}

export type { SheetData };
