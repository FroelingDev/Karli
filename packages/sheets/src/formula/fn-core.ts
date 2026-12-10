import { err, isError, type CellError, type Scalar } from "../types.js";
import type { Node } from "./parse.js";
import {
  applyLambda,
  broadcast,
  define,
  forEachValue,
  toArray,
  toScalar,
  type EvalContext,
} from "./evaluate.js";
import {
  arr,
  compareScalars,
  DIV0,
  isArray,
  isLambda,
  isRange,
  NA,
  NUM,
  textToNumber,
  toBool,
  toNumber,
  toText,
  VALUE,
  type RangeV,
  type Value,
} from "./values.js";

/* ----------------------------------------------------------------- helpers */

export function num(v: Scalar): number | CellError {
  return toNumber(v);
}

/** Numbers for aggregates: from references only numbers count; typed arguments are coerced. */
export function collectNumbers(args: Value[], ctx: EvalContext, opts: { countBoolsInRefs?: boolean } = {}): number[] | CellError {
  const out: number[] = [];
  let bad: CellError | null = null;
  forEachValue(args, ctx, (v, fromRef) => {
    if (bad) return;
    if (isError(v)) {
      bad = v;
      return;
    }
    if (fromRef) {
      if (typeof v === "number") out.push(v);
      else if (opts.countBoolsInRefs && typeof v === "boolean") out.push(v ? 1 : 0);
      else if (opts.countBoolsInRefs && typeof v === "string") out.push(0);
      return;
    }
    if (v === null) return;
    const n = toNumber(v);
    if (isError(n)) bad = n;
    else out.push(n);
  });
  return bad ?? out;
}

export function sc(v: Value, ctx: EvalContext): Scalar {
  return toScalar(v, ctx);
}

export function argNum(v: Value | undefined, ctx: EvalContext, dflt?: number): number | CellError {
  if (v === undefined || v === null) {
    if (dflt !== undefined) return dflt;
    return 0;
  }
  return toNumber(toScalar(v, ctx));
}

export function argText(v: Value | undefined, ctx: EvalContext, dflt = ""): string | CellError {
  if (v === undefined) return dflt;
  return toText(toScalar(v, ctx));
}

export function argBool(v: Value | undefined, ctx: EvalContext, dflt: boolean): boolean | CellError {
  if (v === undefined || v === null) return dflt;
  return toBool(toScalar(v, ctx));
}

/** Flat list of every value in a range / array / scalar, row by row. */
export function flat(v: Value, ctx: EvalContext): Scalar[] {
  return toArray(v, ctx).data.flat();
}

/* ------------------------------------------------------------- criteria */

export type Criterion = (v: Scalar) => boolean;

function wildcardRegex(s: string): RegExp {
  let re = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "~" && i + 1 < s.length) {
      re += s[++i]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "*") re += ".*";
    else if (ch === "?") re += ".";
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/** COUNTIF-style criterion: `">5"`, `"<>x"`, `"=a*"`, a number, TRUE… */
export function makeCriterion(c: Scalar): Criterion {
  if (typeof c === "number") return (v) => (typeof v === "number" ? v === c : typeof v === "string" ? textToNumber(v) === c : false);
  if (typeof c === "boolean") return (v) => v === c;
  if (c === null) return (v) => v === null || v === "";
  if (isError(c)) return (v) => isError(v) && v.error === c.error;
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(c)!;
  const op = m[1] ?? "=";
  const rhs = m[2]!;
  const n = rhs === "" ? null : textToNumber(rhs);
  const upper = rhs.toUpperCase();
  const rhsBool = upper === "TRUE" ? true : upper === "FALSE" ? false : null;
  if (op === "=" || op === "<>") {
    let test: Criterion;
    if (rhs === "") test = (v) => v === null || v === "";
    else if (n !== null) test = (v) => (typeof v === "number" ? v === n : typeof v === "string" && textToNumber(v) === n);
    else if (rhsBool !== null) test = (v) => v === rhsBool;
    else if (/[*?]/.test(rhs)) {
      const re = wildcardRegex(rhs);
      test = (v) => typeof v === "string" && re.test(v);
    } else {
      const want = rhs.replace(/~([*?~])/g, "$1").toLowerCase();
      test = (v) => typeof v === "string" && v.toLowerCase() === want;
    }
    return op === "=" ? test : (v) => !test(v);
  }
  return (v) => {
    if (v === null || isError(v)) return false;
    let cmp: number;
    if (n !== null) {
      if (typeof v !== "number") return false;
      cmp = v === n ? 0 : v < n ? -1 : 1;
    } else {
      if (typeof v !== "string") return false;
      cmp = compareScalars(v, rhs);
    }
    switch (op) {
      case "<":
        return cmp < 0;
      case ">":
        return cmp > 0;
      case "<=":
        return cmp <= 0;
      case ">=":
        return cmp >= 0;
    }
    return false;
  };
}

/** Grid of scalars for a criteria range (keeps positions). */
function grid(v: Value, ctx: EvalContext): Scalar[][] {
  return toArray(v, ctx).data;
}

/** Positions (i, j) in the first range that pass every (range, criterion) pair. */
function matchMask(pairs: Array<[Value, Value]>, ctx: EvalContext): boolean[][] | CellError {
  let mask: boolean[][] | null = null;
  let h = 0;
  let w = 0;
  for (const [rangeV, critV] of pairs) {
    const g = grid(rangeV, ctx);
    const crit = makeCriterion(toScalar(critV, ctx));
    if (!mask) {
      h = g.length;
      w = g[0]?.length ?? 0;
      mask = g.map((row) => row.map((v) => crit(v)));
    } else {
      if (g.length !== h || (g[0]?.length ?? 0) !== w) return VALUE("The ranges are not the same size.");
      for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (mask[i]![j] && !crit(g[i]![j]!)) mask[i]![j] = false;
    }
  }
  return mask ?? [];
}

/* ---------------------------------------------------------------- math */

const math1 = (names: string | string[], f: (x: number) => number | CellError) =>
  define(names, {
    scalar: true,
    minArgs: 1,
    maxArgs: 1,
    fn: ([a]) => {
      const x = num(a as Scalar);
      if (isError(x)) return x;
      const r = f(x);
      if (typeof r === "number" && !Number.isFinite(r)) return NUM();
      return r;
    },
  });

math1("ABS", Math.abs);
math1("SQRT", (x) => (x < 0 ? NUM("SQRT of a negative number.") : Math.sqrt(x)));
math1("EXP", Math.exp);
math1("LN", (x) => (x <= 0 ? NUM() : Math.log(x)));
math1("LOG10", (x) => (x <= 0 ? NUM() : Math.log10(x)));
math1("SIGN", (x) => Math.sign(x));
math1("INT", (x) => Math.floor(x));
math1("SIN", Math.sin);
math1("COS", Math.cos);
math1("TAN", Math.tan);
math1("ASIN", (x) => (Math.abs(x) > 1 ? NUM() : Math.asin(x)));
math1("ACOS", (x) => (Math.abs(x) > 1 ? NUM() : Math.acos(x)));
math1("ATAN", Math.atan);
math1("SINH", Math.sinh);
math1("COSH", Math.cosh);
math1("TANH", Math.tanh);
math1("ASINH", Math.asinh);
math1("ACOSH", (x) => (x < 1 ? NUM() : Math.acosh(x)));
math1("ATANH", (x) => (Math.abs(x) >= 1 ? NUM() : Math.atanh(x)));
math1("RADIANS", (x) => (x * Math.PI) / 180);
math1("DEGREES", (x) => (x * 180) / Math.PI);
math1("FACT", (x) => {
  if (x < 0) return NUM();
  let r = 1;
  for (let i = 2; i <= Math.floor(x); i++) r *= i;
  return r;
});
math1("EVEN", (x) => {
  const r = Math.ceil(Math.abs(x) / 2) * 2;
  return x < 0 ? -r : r;
});
math1("ODD", (x) => {
  let r = Math.ceil(Math.abs(x));
  if (r % 2 === 0) r += 1;
  return x < 0 ? -r : r;
});

define("PI", { maxArgs: 0, fn: () => Math.PI });

function roundTo(x: number, digits: number, mode: "half" | "up" | "down"): number {
  const f = Math.pow(10, digits);
  const y = x * f;
  // fix float noise like 1.005*100 = 100.49999
  const yy = Number(y.toPrecision(15));
  let r: number;
  if (mode === "half") r = Math.sign(yy) * Math.round(Math.abs(yy));
  else if (mode === "up") r = Math.sign(yy) * Math.ceil(Math.abs(yy));
  else r = Math.sign(yy) * Math.floor(Math.abs(yy));
  return r / f;
}

for (const [name, mode] of [
  ["ROUND", "half"],
  ["ROUNDUP", "up"],
  ["ROUNDDOWN", "down"],
] as const) {
  define(name, {
    scalar: true,
    minArgs: 1,
    maxArgs: 2,
    fn: ([a, d]) => {
      const x = num(a as Scalar);
      if (isError(x)) return x;
      const n = d === undefined ? 0 : num(d as Scalar);
      if (isError(n)) return n;
      return roundTo(x, Math.trunc(n), mode);
    },
  });
}

define("TRUNC", {
  scalar: true,
  minArgs: 1,
  maxArgs: 2,
  fn: ([a, d]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const n = d === undefined ? 0 : num(d as Scalar);
    if (isError(n)) return n;
    return roundTo(x, Math.trunc(n), "down");
  },
});

define("MOD", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const y = num(b as Scalar);
    if (isError(y)) return y;
    if (y === 0) return DIV0();
    return x - y * Math.floor(x / y);
  },
});

define("QUOTIENT", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const y = num(b as Scalar);
    if (isError(y)) return y;
    if (y === 0) return DIV0();
    return Math.trunc(x / y);
  },
});

define("POWER", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const y = num(b as Scalar);
    if (isError(y)) return y;
    const r = Math.pow(x, y);
    return Number.isFinite(r) ? r : NUM();
  },
});

define("LOG", {
  scalar: true,
  minArgs: 1,
  maxArgs: 2,
  fn: ([a, b]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const base = b === undefined ? 10 : num(b as Scalar);
    if (isError(base)) return base;
    if (x <= 0 || base <= 0 || base === 1) return NUM();
    return Math.log(x) / Math.log(base);
  },
});

define("ATAN2", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const x = num(a as Scalar);
    if (isError(x)) return x;
    const y = num(b as Scalar);
    if (isError(y)) return y;
    if (x === 0 && y === 0) return DIV0();
    return Math.atan2(y, x);
  },
});

function multipleRound(name: string, f: (x: number, m: number) => number | CellError, dfltSig?: number) {
  define(name, {
    scalar: true,
    minArgs: 1,
    maxArgs: 3,
    fn: ([a, b, c]) => {
      const x = num(a as Scalar);
      if (isError(x)) return x;
      const m = b === undefined || b === null ? (dfltSig ?? 1) : num(b as Scalar);
      if (isError(m)) return m;
      void c;
      if (m === 0) return 0;
      return f(x, m);
    },
  });
}
multipleRound("CEILING", (x, m) => (x > 0 && m < 0 ? NUM() : Math.ceil(x / m) * m));
for (const n of ["CEILING.MATH", "CEILING.PRECISE", "ISO.CEILING"]) multipleRound(n, (x, m) => Math.ceil(x / Math.abs(m)) * Math.abs(m));
multipleRound("FLOOR", (x, m) => (x > 0 && m < 0 ? NUM() : Math.floor(x / m) * m));
for (const n of ["FLOOR.MATH", "FLOOR.PRECISE"]) multipleRound(n, (x, m) => Math.floor(x / Math.abs(m)) * Math.abs(m));
multipleRound("MROUND", (x, m) => (Math.sign(x) * Math.sign(m) < 0 ? NUM() : Math.round(x / m) * m));

function gcd2(a: number, b: number): number {
  a = Math.abs(Math.trunc(a));
  b = Math.abs(Math.trunc(b));
  while (b) [a, b] = [b, a % b];
  return a;
}
define("GCD", {
  minArgs: 1,
  fn: (args, ctx) => {
    const ns = collectNumbers(args, ctx);
    if (isError(ns)) return ns;
    return ns.reduce((g, n) => gcd2(g, n), 0);
  },
});
define("LCM", {
  minArgs: 1,
  fn: (args, ctx) => {
    const ns = collectNumbers(args, ctx);
    if (isError(ns)) return ns;
    return ns.reduce((l, n) => (l === 0 || n === 0 ? 0 : Math.abs(l * Math.trunc(n)) / gcd2(l, n)), 1);
  },
});
define("COMBIN", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const n = num(a as Scalar);
    if (isError(n)) return n;
    const k = num(b as Scalar);
    if (isError(k)) return k;
    if (k > n || k < 0) return NUM();
    let r = 1;
    for (let i = 1; i <= Math.floor(k); i++) r = (r * (Math.floor(n) - Math.floor(k) + i)) / i;
    return Math.round(r);
  },
});
define("PERMUT", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b]) => {
    const n = num(a as Scalar);
    if (isError(n)) return n;
    const k = num(b as Scalar);
    if (isError(k)) return k;
    if (k > n || k < 0) return NUM();
    let r = 1;
    for (let i = 0; i < Math.floor(k); i++) r *= Math.floor(n) - i;
    return r;
  },
});

define("RAND", { maxArgs: 0, fn: (_a, ctx) => ctx.host.random() });
define("RANDBETWEEN", {
  scalar: true,
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, b], ctx) => {
    const lo = num(a as Scalar);
    if (isError(lo)) return lo;
    const hi = num(b as Scalar);
    if (isError(hi)) return hi;
    const l = Math.ceil(lo);
    const h = Math.floor(hi);
    if (h < l) return NUM();
    return l + Math.floor(ctx.host.random() * (h - l + 1));
  },
});

define("SUM", {
  fn: (args, ctx) => {
    const ns = collectNumbers(args, ctx);
    if (isError(ns)) return ns;
    let s = 0;
    for (const n of ns) s += n;
    return s;
  },
});
define("SUMSQ", {
  fn: (args, ctx) => {
    const ns = collectNumbers(args, ctx);
    if (isError(ns)) return ns;
    return ns.reduce((s, n) => s + n * n, 0);
  },
});
define("PRODUCT", {
  fn: (args, ctx) => {
    const ns = collectNumbers(args, ctx);
    if (isError(ns)) return ns;
    return ns.reduce((s, n) => s * n, 1);
  },
});
define("SUMPRODUCT", {
  minArgs: 1,
  fn: (args, ctx) => {
    const grids = args.map((a) => toArray(a, ctx).data);
    const h = grids[0]!.length;
    const w = grids[0]![0]?.length ?? 0;
    if (grids.some((g) => g.length !== h || (g[0]?.length ?? 0) !== w)) return VALUE("The ranges are not the same size.");
    let s = 0;
    for (let i = 0; i < h; i++)
      for (let j = 0; j < w; j++) {
        let p = 1;
        for (const g of grids) {
          const v = g[i]![j]!;
          if (isError(v)) return v;
          p *= typeof v === "number" ? v : 0;
        }
        s += p;
      }
    return s;
  },
});

/* ---------------------------------------------------------- conditional */

function sumLike(name: string, reducer: (vals: number[]) => Scalar) {
  return (pairs: Array<[Value, Value]>, target: Value | undefined, ctx: EvalContext): Scalar => {
    const mask = matchMask(pairs, ctx);
    if (isError(mask)) return mask;
    const tg = target ? grid(target, ctx) : grid(pairs[0]![0], ctx);
    const vals: number[] = [];
    for (let i = 0; i < mask.length; i++)
      for (let j = 0; j < (mask[i]?.length ?? 0); j++) {
        if (!mask[i]![j]) continue;
        const v = tg[i]?.[j] ?? null;
        if (isError(v)) return v;
        if (typeof v === "number") vals.push(v);
      }
    void name;
    return reducer(vals);
  };
}

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const avg = (v: number[]): Scalar => (v.length ? sum(v) / v.length : DIV0());

define("COUNTIF", {
  minArgs: 2,
  maxArgs: 2,
  fn: ([r, c], ctx) => {
    const mask = matchMask([[r!, c!]], ctx);
    if (isError(mask)) return mask;
    return mask.flat().filter(Boolean).length;
  },
});
define("COUNTIFS", {
  minArgs: 2,
  fn: (args, ctx) => {
    if (args.length % 2) return NA("COUNTIFS takes ranges and criteria in pairs.");
    const pairs: Array<[Value, Value]> = [];
    for (let i = 0; i < args.length; i += 2) pairs.push([args[i]!, args[i + 1]!]);
    const mask = matchMask(pairs, ctx);
    if (isError(mask)) return mask;
    return mask.flat().filter(Boolean).length;
  },
});
define("SUMIF", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([r, c, s], ctx) => sumLike("SUMIF", sum)([[r!, c!]], s ?? r, ctx),
});
define("AVERAGEIF", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([r, c, s], ctx) => sumLike("AVERAGEIF", avg)([[r!, c!]], s ?? r, ctx),
});
for (const [name, red] of [
  ["SUMIFS", sum],
  ["AVERAGEIFS", avg],
  ["MAXIFS", (v: number[]) => (v.length ? Math.max(...v) : 0)],
  ["MINIFS", (v: number[]) => (v.length ? Math.min(...v) : 0)],
] as const) {
  define(name, {
    minArgs: 3,
    fn: (args, ctx) => {
      if ((args.length - 1) % 2) return NA(`${name} takes a range, then ranges and criteria in pairs.`);
      const pairs: Array<[Value, Value]> = [];
      for (let i = 1; i < args.length; i += 2) pairs.push([args[i]!, args[i + 1]!]);
      return sumLike(name, red as (v: number[]) => Scalar)(pairs, args[0], ctx);
    },
  });
}
define("COUNTUNIQUEIFS", {
  minArgs: 3,
  fn: (args, ctx) => {
    const pairs: Array<[Value, Value]> = [];
    for (let i = 1; i < args.length; i += 2) pairs.push([args[i]!, args[i + 1]!]);
    const mask = matchMask(pairs, ctx);
    if (isError(mask)) return mask;
    const tg = grid(args[0]!, ctx);
    const seen = new Set<string>();
    for (let i = 0; i < mask.length; i++)
      for (let j = 0; j < (mask[i]?.length ?? 0); j++) {
        const v = tg[i]?.[j] ?? null;
        if (mask[i]![j] && v !== null && v !== "") seen.add(typeof v === "string" ? `s:${v.toLowerCase()}` : `${typeof v}:${JSON.stringify(v)}`);
      }
    return seen.size;
  },
});

/* -------------------------------------------------------------- logical */

define("IF", {
  minArgs: 1,
  maxArgs: 3,
  lazy: (args, ctx, ev) => {
    const cond = ev(args[0]!);
    if (isRange(cond) || isArray(cond)) {
      // cell by cell
      const t = args[1] ? ev(args[1]) : true;
      const f = args[2] ? ev(args[2]) : false;
      return broadcast([cond, t, f], ctx, ([c, a, b]) => {
        const bv = toBool(c!);
        if (isError(bv)) return bv;
        return bv ? (a === null && args[1]?.kind === "empty" ? 0 : a!) : b!;
      });
    }
    const c = toScalar(cond, ctx);
    const b = toBool(c);
    if (isError(b)) return b;
    if (b) return args[1] ? (args[1].kind === "empty" ? 0 : ev(args[1])) : true;
    return args[2] ? (args[2].kind === "empty" ? 0 : ev(args[2])) : false;
  },
});

define("IFS", {
  minArgs: 2,
  lazy: (args, ctx, ev) => {
    for (let i = 0; i + 1 < args.length; i += 2) {
      const b = toBool(toScalar(ev(args[i]!), ctx));
      if (isError(b)) return b;
      if (b) return ev(args[i + 1]!);
    }
    return NA("No condition in IFS was TRUE.");
  },
});

function catchError(test: (e: CellError) => boolean) {
  return (args: Node[], ctx: EvalContext, ev: (n: Node) => Value): Value => {
    const v = ev(args[0]!);
    const fallback = () => (args[1] ? (args[1].kind === "empty" ? "" : ev(args[1])) : "");
    if (isRange(v) || isArray(v)) {
      const data = toArray(v, ctx).data;
      let fb: Value | undefined;
      const out = data.map((row) =>
        row.map((x) => {
          if (isError(x) && test(x)) {
            fb ??= fallback();
            return toScalar(fb, ctx);
          }
          return x;
        }),
      );
      return arr(out);
    }
    if (isError(v) && test(v)) return fallback();
    return v;
  };
}
define("IFERROR", { minArgs: 1, maxArgs: 2, lazy: catchError(() => true) });
define("IFNA", { minArgs: 1, maxArgs: 2, lazy: catchError((e) => e.error === "#N/A") });

function boolsOf(args: Value[], ctx: EvalContext): boolean[] | CellError {
  const out: boolean[] = [];
  let bad: CellError | null = null;
  forEachValue(args, ctx, (v, fromRef) => {
    if (bad) return;
    if (isError(v)) {
      bad = v;
      return;
    }
    if (v === null || (fromRef && typeof v === "string")) return;
    const b = toBool(v);
    if (isError(b)) bad = b;
    else out.push(b);
  });
  if (bad) return bad;
  return out;
}
define("AND", {
  minArgs: 1,
  fn: (args, ctx) => {
    const b = boolsOf(args, ctx);
    if (isError(b)) return b;
    return b.length ? b.every(Boolean) : VALUE();
  },
});
define("OR", {
  minArgs: 1,
  fn: (args, ctx) => {
    const b = boolsOf(args, ctx);
    if (isError(b)) return b;
    return b.length ? b.some(Boolean) : VALUE();
  },
});
define("XOR", {
  minArgs: 1,
  fn: (args, ctx) => {
    const b = boolsOf(args, ctx);
    if (isError(b)) return b;
    return b.filter(Boolean).length % 2 === 1;
  },
});
define("NOT", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const b = toBool(a as Scalar);
  return isError(b) ? b : !b;
} });
define("TRUE", { maxArgs: 0, fn: () => true });
define("FALSE", { maxArgs: 0, fn: () => false });

define("SWITCH", {
  minArgs: 3,
  lazy: (args, ctx, ev) => {
    const v = toScalar(ev(args[0]!), ctx);
    if (isError(v)) return v;
    let i = 1;
    for (; i + 1 < args.length; i += 2) {
      const c = toScalar(ev(args[i]!), ctx);
      if (compareScalars(v, c) === 0 && typeof v === typeof c) return ev(args[i + 1]!);
    }
    if (i < args.length) return ev(args[i]!);
    return NA("No case in SWITCH matched.");
  },
});

define("CHOOSE", {
  minArgs: 2,
  lazy: (args, ctx, ev) => {
    const n = toNumber(toScalar(ev(args[0]!), ctx));
    if (isError(n)) return n;
    const i = Math.trunc(n);
    if (i < 1 || i >= args.length) return VALUE("CHOOSE's index is out of range.");
    return ev(args[i]!);
  },
});

define("LET", {
  minArgs: 3,
  lazy: (args, ctx, ev) => {
    if (args.length % 2 === 0) return NA("LET takes names and values in pairs, then a result.");
    const scope = new Map(ctx.scope ?? []);
    const inner: EvalContext = { ...ctx, scope };
    for (let i = 0; i + 1 < args.length; i += 2) {
      const nameNode = args[i]!;
      if (nameNode.kind !== "name") return NAME_ERR("LET needs a name before each value.");
      scope.set(nameNode.name.toUpperCase(), ev(args[i + 1]!, inner));
    }
    return ev(args[args.length - 1]!, inner);
  },
});

function NAME_ERR(why: string): CellError {
  return err("#NAME?", why);
}

define("LAMBDA", {
  minArgs: 1,
  lazy: (args) => {
    const params: string[] = [];
    for (const a of args.slice(0, -1)) {
      if (a.kind !== "name") return NAME_ERR("LAMBDA's parameters must be names.");
      params.push(a.name.toUpperCase());
    }
    return { t: "lambda", params, body: args[args.length - 1]! };
  },
});

define("MAP", {
  minArgs: 2,
  fn: (args, ctx) => {
    const fnv = args[args.length - 1]!;
    if (!isLambda(fnv)) return VALUE("MAP needs a LAMBDA last.");
    const grids = args.slice(0, -1).map((a) => toArray(a, ctx).data);
    const h = grids[0]!.length;
    const w = grids[0]![0]?.length ?? 0;
    const out: Scalar[][] = [];
    for (let i = 0; i < h; i++) {
      const row: Scalar[] = [];
      for (let j = 0; j < w; j++) row.push(toScalar(applyLambda(fnv, grids.map((g) => g[i]?.[j] ?? null), ctx), ctx));
      out.push(row);
    }
    return arr(out);
  },
});
define("BYROW", {
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, f], ctx) => {
    if (!isLambda(f!)) return VALUE("BYROW needs a LAMBDA.");
    const g = toArray(a!, ctx).data;
    return arr(g.map((row) => [toScalar(applyLambda(f, [arr([row])], ctx), ctx)]));
  },
});
define("BYCOL", {
  minArgs: 2,
  maxArgs: 2,
  fn: ([a, f], ctx) => {
    if (!isLambda(f!)) return VALUE("BYCOL needs a LAMBDA.");
    const g = toArray(a!, ctx).data;
    const w = g[0]?.length ?? 0;
    const out: Scalar[] = [];
    for (let j = 0; j < w; j++) out.push(toScalar(applyLambda(f, [arr(g.map((r) => [r[j] ?? null]))], ctx), ctx));
    return arr([out]);
  },
});

/* ------------------------------------------------------------------ info */

const is = (name: string, f: (v: Scalar) => boolean) =>
  define(name, { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => broadcast([a!], ctx, ([v]) => f(v!)) });

is("ISBLANK", (v) => v === null);
is("ISNUMBER", (v) => typeof v === "number");
is("ISTEXT", (v) => typeof v === "string");
is("ISNONTEXT", (v) => typeof v !== "string");
is("ISLOGICAL", (v) => typeof v === "boolean");
is("ISERROR", (v) => isError(v));
is("ISERR", (v) => isError(v) && v.error !== "#N/A");
is("ISNA", (v) => isError(v) && v.error === "#N/A");
is("ISEMAIL", (v) => typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
is("ISURL", (v) => typeof v === "string" && /^(https?:\/\/)?([\w-]+\.)+[\w-]{2,}(\/\S*)?$/i.test(v));
define("ISEVEN", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const n = num(a as Scalar);
  return isError(n) ? n : Math.trunc(n) % 2 === 0;
} });
define("ISODD", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const n = num(a as Scalar);
  return isError(n) ? n : Math.abs(Math.trunc(n)) % 2 === 1;
} });
define("ISFORMULA", {
  minArgs: 1,
  maxArgs: 1,
  fn: ([a], ctx) => (isRange(a!) ? ctx.host.isFormulaCell(a.sheet, a.r1, a.c1) : VALUE("ISFORMULA takes a reference.")),
});
define("ISBETWEEN", {
  scalar: true,
  minArgs: 3,
  maxArgs: 5,
  fn: ([v, lo, hi, li, hiI]) => {
    const x = v as Scalar;
    const a = lo as Scalar;
    const b = hi as Scalar;
    const incLo = li === undefined ? true : toBool(li as Scalar);
    const incHi = hiI === undefined ? true : toBool(hiI as Scalar);
    if (isError(incLo)) return incLo;
    if (isError(incHi)) return incHi;
    const c1 = compareScalars(x, a);
    const c2 = compareScalars(x, b);
    return (incLo ? c1 >= 0 : c1 > 0) && (incHi ? c2 <= 0 : c2 < 0);
  },
});
define("N", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  const v = sc(a!, ctx);
  return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : isError(v) ? v : 0;
} });
define("NA", { maxArgs: 0, fn: () => NA() });
define("TYPE", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  if (isArray(a!) || (isRange(a!) && (a.r1 !== a.r2 || a.c1 !== a.c2))) return 64;
  const v = sc(a!, ctx);
  return typeof v === "number" || v === null ? 1 : typeof v === "string" ? 2 : typeof v === "boolean" ? 4 : 16;
} });
define("ERROR.TYPE", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  const v = sc(a!, ctx);
  if (!isError(v)) return NA();
  const order = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A"];
  const i = order.indexOf(v.error);
  return i >= 0 ? i + 1 : 8;
} });
define("ROW", { maxArgs: 1, fn: ([a], ctx) => {
  if (a === undefined) return ctx.row + 1;
  if (!isRange(a)) return VALUE("ROW takes a reference.");
  if (a.r1 === a.r2) return a.r1 + 1;
  const out: Scalar[][] = [];
  for (let r = a.r1; r <= a.r2; r++) out.push([r + 1]);
  return arr(out);
} });
define("COLUMN", { maxArgs: 1, fn: ([a], ctx) => {
  if (a === undefined) return ctx.col + 1;
  if (!isRange(a)) return VALUE("COLUMN takes a reference.");
  if (a.c1 === a.c2) return a.c1 + 1;
  const row: Scalar[] = [];
  for (let c = a.c1; c <= a.c2; c++) row.push(c + 1);
  return arr([row]);
} });
define("ROWS", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  if (isRange(a!)) return a.r2 - a.r1 + 1;
  return toArray(a!, ctx).data.length;
} });
define("COLUMNS", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  if (isRange(a!)) return a.c2 - a.c1 + 1;
  return toArray(a!, ctx).data[0]?.length ?? 0;
} });

export { NA, NUM, VALUE, DIV0, type RangeV };
