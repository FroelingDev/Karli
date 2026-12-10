import { err, isError, type CellError, type Scalar } from "../types.js";
import type { Node } from "./parse.js";
import type { RefPart } from "./tokenize.js";
import {
  arr,
  compareScalars,
  DIV0,
  isArray,
  isLambda,
  isRange,
  NAME,
  REF,
  toNumber,
  toText,
  VALUE,
  type ArrayV,
  type LambdaV,
  type RangeV,
  type Value,
} from "./values.js";

/** What the evaluator needs from the workbook. */
export interface EvalHost {
  sheetIndex(name: string): number;
  sheetCount(): number;
  sheetSize(sheet: number): { rows: number; cols: number };
  /** Last row / column that holds anything (or is spilled into), for clipping whole columns. */
  usedExtent(sheet: number): { rows: number; cols: number };
  /** The value of a cell (evaluating its formula if needed). */
  cell(sheet: number, row: number, col: number): Scalar;
  /** Calls `fn` only for cells that hold something, in row-major order. */
  forEachFilled(range: RangeV, fn: (v: Scalar, row: number, col: number) => void): void;
  namedRange(name: string): RangeV | CellError | null;
  isFormulaCell(sheet: number, row: number, col: number): boolean;
  /** Is this row hidden (collapsed group) — for SUBTOTAL 101+. */
  now(): number;
  random(): number;
}

export interface EvalContext {
  host: EvalHost;
  sheet: number;
  row: number;
  col: number;
  /** LET / LAMBDA bindings. */
  scope?: Map<string, Value>;
}

export type FnImpl = (args: Value[], ctx: EvalContext) => Value;
export type LazyFnImpl = (args: Node[], ctx: EvalContext, ev: (n: Node, c?: EvalContext) => Value) => Value;

export interface FnDef {
  /** Gets unevaluated nodes (IF, IFERROR, LET…). */
  lazy?: LazyFnImpl;
  fn?: FnImpl;
  /** Every argument is a single value: applied cell by cell over arrays. */
  scalar?: boolean;
  /** Which argument positions keep ranges whole even when `scalar` (e.g. none). */
  minArgs?: number;
  maxArgs?: number;
}

export const FUNCTIONS = new Map<string, FnDef>();

export function define(names: string | string[], def: FnDef): void {
  for (const n of Array.isArray(names) ? names : [names]) FUNCTIONS.set(n.toUpperCase(), def);
}

/* ------------------------------------------------------------ range helpers */

export function resolveRef(node: { sheet?: string; start: RefPart; end?: RefPart }, ctx: EvalContext): RangeV | CellError {
  let sheet = ctx.sheet;
  if (node.sheet !== undefined) {
    sheet = ctx.host.sheetIndex(node.sheet);
    if (sheet < 0) return REF(`There is no sheet named "${node.sheet}".`);
  }
  const size = ctx.host.sheetSize(sheet);
  const used = ctx.host.usedExtent(sheet);
  const s = node.start;
  const e = node.end ?? node.start;
  const lastUsedRow = Math.min(size.rows - 1, Math.max(0, used.rows - 1));
  const lastUsedCol = Math.min(size.cols - 1, Math.max(0, used.cols - 1));
  const r1 = s.row ?? 0;
  const c1 = s.col ?? 0;
  // A side with no row reaches to the last used row (whole columns, A2:A); no column, the last used column.
  const r2 = e.row ?? Math.max(r1, lastUsedRow);
  const c2 = e.col ?? Math.max(c1, lastUsedCol);
  const range: RangeV = {
    t: "range",
    sheet,
    r1: Math.min(r1, r2),
    c1: Math.min(c1, c2),
    r2: Math.max(r1, r2),
    c2: Math.max(c1, c2),
  };
  if (range.r1 >= size.rows || range.c1 >= size.cols) return err("#ERROR!", "The reference is past the end of the sheet.");
  return range;
}

export function rangeToArray(r: RangeV, ctx: EvalContext): ArrayV {
  const rows: Scalar[][] = [];
  const h = r.r2 - r.r1 + 1;
  const w = r.c2 - r.c1 + 1;
  if (h * w > 2_000_000) return arr([[VALUE("The range is too large.")]]);
  for (let i = 0; i < h; i++) {
    const row: Scalar[] = new Array(w).fill(null);
    rows.push(row);
  }
  ctx.host.forEachFilled(r, (v, row, col) => {
    rows[row - r.r1]![col - r.c1] = v;
  });
  return arr(rows);
}

/** Any value as a 2-D array of scalars. */
export function toArray(v: Value, ctx: EvalContext): ArrayV {
  if (isRange(v)) return rangeToArray(v, ctx);
  if (isArray(v)) return v;
  if (isLambda(v)) return arr([[VALUE("A LAMBDA must be called.")]]);
  return arr([[v]]);
}

/** A single value out of anything: a 1×1 range/array is its cell; bigger ones take the implicit intersection. */
export function toScalar(v: Value, ctx: EvalContext): Scalar {
  if (isRange(v)) {
    if (v.r1 === v.r2 && v.c1 === v.c2) return ctx.host.cell(v.sheet, v.r1, v.c1);
    // implicit intersection with the formula's row / column
    if (v.c1 === v.c2 && ctx.row >= v.r1 && ctx.row <= v.r2 && v.sheet === ctx.sheet) return ctx.host.cell(v.sheet, ctx.row, v.c1);
    if (v.r1 === v.r2 && ctx.col >= v.c1 && ctx.col <= v.c2 && v.sheet === ctx.sheet) return ctx.host.cell(v.sheet, v.r1, ctx.col);
    return VALUE("A range was given where one value was expected.");
  }
  if (isArray(v)) return v.data[0]?.[0] ?? null;
  if (isLambda(v)) return VALUE("A LAMBDA must be called.");
  return v;
}

/** Every scalar in the arguments (ranges read whole), for aggregates. */
export function forEachValue(
  args: Value[],
  ctx: EvalContext,
  fn: (v: Scalar, fromRef: boolean) => void,
): void {
  for (const a of args) {
    if (isRange(a)) {
      ctx.host.forEachFilled(a, (v) => fn(v, true));
    } else if (isArray(a)) {
      for (const row of a.data) for (const v of row) fn(v, true);
    } else if (!isLambda(a)) fn(a, false);
  }
}

/* --------------------------------------------------------------- broadcasting */

function dims(v: Value, ctx: EvalContext): [number, number] {
  if (isRange(v)) return [v.r2 - v.r1 + 1, v.c2 - v.c1 + 1];
  if (isArray(v)) return [v.data.length, v.data[0]?.length ?? 0];
  void ctx;
  return [1, 1];
}

/** Applies `fn` cell by cell when any argument is an array or a range. */
export function broadcast(args: Value[], ctx: EvalContext, fn: (vals: Scalar[]) => Scalar): Value {
  const multi = args.some((a) => isRange(a) || isArray(a));
  if (!multi) return fn(args.map((a) => toScalar(a, ctx)));
  let h = 1;
  let w = 1;
  const arrays = args.map((a) => {
    if (isRange(a) || isArray(a)) {
      const [ah, aw] = dims(a, ctx);
      if (ah > 1) {
        if (h > 1 && ah !== h) h = -1;
        else if (h !== -1) h = ah;
      }
      if (aw > 1) {
        if (w > 1 && aw !== w) w = -1;
        else if (w !== -1) w = aw;
      }
      return toArray(a, ctx).data;
    }
    return null;
  });
  if (h < 0 || w < 0) return VALUE("The ranges are not the same size.");
  if (h * w > 200_000) return VALUE("The list is too long.");
  const out: Scalar[][] = [];
  for (let i = 0; i < h; i++) {
    const row: Scalar[] = [];
    for (let j = 0; j < w; j++) {
      const vals = args.map((a, k) => {
        const d = arrays[k];
        if (!d) return toScalar(a, ctx);
        const ri = d.length === 1 ? 0 : i;
        const ci = (d[0]?.length ?? 1) === 1 ? 0 : j;
        return d[ri]?.[ci] ?? null;
      });
      row.push(fn(vals));
    }
    out.push(row);
  }
  return arr(out);
}

/* ------------------------------------------------------------------ evaluate */

function binaryScalar(op: string, a: Scalar, b: Scalar): Scalar {
  if (isError(a)) return a;
  if (isError(b)) return b;
  switch (op) {
    case "+":
    case "-":
    case "*":
    case "/":
    case "^": {
      const x = toNumber(a);
      if (isError(x)) return x;
      const y = toNumber(b);
      if (isError(y)) return y;
      if (op === "+") return x + y;
      if (op === "-") return x - y;
      if (op === "*") return x * y;
      if (op === "/") return y === 0 ? DIV0() : x / y;
      if (x === 0 && y < 0) return DIV0();
      const p = Math.pow(x, y);
      return Number.isFinite(p) ? p : err("#NUM!", "The result is too large or not a real number.");
    }
    case "&": {
      const x = toText(a);
      if (isError(x)) return x;
      const y = toText(b);
      if (isError(y)) return y;
      return x + y;
    }
    default: {
      const c = compareScalars(a, b);
      switch (op) {
        case "=":
          return c === 0;
        case "<>":
          return c !== 0;
        case "<":
          return c < 0;
        case ">":
          return c > 0;
        case "<=":
          return c <= 0;
        case ">=":
          return c >= 0;
      }
      return VALUE();
    }
  }
}

function unionRange(a: Value, b: Value): Value {
  if (!isRange(a) || !isRange(b) || a.sheet !== b.sheet) return VALUE("A : must join two references.");
  return {
    t: "range",
    sheet: a.sheet,
    r1: Math.min(a.r1, b.r1),
    c1: Math.min(a.c1, b.c1),
    r2: Math.max(a.r2, b.r2),
    c2: Math.max(a.c2, b.c2),
  };
}

export function evaluateNode(node: Node, ctx: EvalContext): Value {
  switch (node.kind) {
    case "num":
      return node.value;
    case "str":
      return node.value;
    case "bool":
      return node.value;
    case "err":
      return err(node.value as CellError["error"]);
    case "empty":
      return null;
    case "ref":
      return resolveRef(node, ctx);
    case "name": {
      const key = node.name.toUpperCase();
      const bound = ctx.scope?.get(key);
      if (bound !== undefined) return bound;
      const nr = ctx.host.namedRange(node.name);
      if (nr) return nr;
      return NAME(`Unknown name "${node.name}".`);
    }
    case "array": {
      const width = node.rows[0]?.length ?? 0;
      const data: Scalar[][] = [];
      for (const row of node.rows) {
        if (row.length !== width) return err("#ERROR!", "Rows of an array must be the same length.");
        const out: Scalar[] = [];
        for (const item of row) {
          if (item.kind === "unary" && item.op === "-" && item.arg.kind === "num") out.push(-item.arg.value);
          else if (item.kind === "num" || item.kind === "str" || item.kind === "bool") out.push(item.value);
          else if (item.kind === "err") out.push(err(item.value as CellError["error"]));
          else return err("#ERROR!", "An array in braces holds only numbers, text, TRUE, FALSE and errors.");
        }
        data.push(out);
      }
      return arr(data);
    }
    case "unary": {
      const v = evaluateNode(node.arg, ctx);
      return broadcast([v], ctx, ([x]) => {
        const n = toNumber(x!);
        if (isError(n)) return n;
        return node.op === "-" ? -n : n;
      });
    }
    case "percent": {
      const v = evaluateNode(node.arg, ctx);
      return broadcast([v], ctx, ([x]) => {
        const n = toNumber(x!);
        return isError(n) ? n : n / 100;
      });
    }
    case "range": {
      const a = evaluateNode(node.left, ctx);
      const b = evaluateNode(node.right, ctx);
      return unionRange(a, b);
    }
    case "binary": {
      const a = evaluateNode(node.left, ctx);
      const b = evaluateNode(node.right, ctx);
      return broadcast([a, b], ctx, ([x, y]) => binaryScalar(node.op, x!, y!));
    }
    case "call":
      return callFunction(node.name, node.args, ctx);
  }
}

export function callFunction(name: string, argNodes: Node[], ctx: EvalContext): Value {
  // Calling a LET-bound LAMBDA by name.
  const bound = ctx.scope?.get(name);
  if (bound !== undefined && isLambda(bound)) {
    const args = argNodes.map((n) => evaluateNode(n, ctx));
    return applyLambda(bound, args, ctx);
  }
  const def = FUNCTIONS.get(name);
  if (!def) return NAME(`Unknown function ${name}.`);
  if (def.minArgs !== undefined && argNodes.length < def.minArgs) {
    return err("#N/A", `${name} needs at least ${def.minArgs} argument${def.minArgs === 1 ? "" : "s"}.`);
  }
  if (def.maxArgs !== undefined && argNodes.length > def.maxArgs) {
    return err("#N/A", `${name} takes at most ${def.maxArgs} argument${def.maxArgs === 1 ? "" : "s"}.`);
  }
  if (def.lazy) return def.lazy(argNodes, ctx, (n, c) => evaluateNode(n, c ?? ctx));
  const args = argNodes.map((n) => evaluateNode(n, ctx));
  if (def.scalar) {
    return broadcast(args, ctx, (vals) => {
      for (const v of vals) if (isError(v)) return v;
      const out = def.fn!(vals, ctx);
      return isRange(out) || isArray(out) || isLambda(out) ? toScalar(out, ctx) : out;
    });
  }
  return def.fn!(args, ctx);
}

export function applyLambda(fn: LambdaV, args: Value[], ctx: EvalContext): Value {
  if (args.length !== fn.params.length) return err("#N/A", "The LAMBDA got the wrong number of values.");
  const scope = new Map(ctx.scope ?? []);
  fn.params.forEach((p, i) => scope.set(p, args[i]!));
  return evaluateNode(fn.body, { ...ctx, scope });
}

export { VALUE, REF, NAME };
