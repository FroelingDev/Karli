import { isError, type Scalar } from "../types.js";
import { addrToA1, colToLetters } from "../address.js";
import { arr, compareScalars, isArray, isRange, NA, REF, sortCompare, toBool, toNumber, VALUE, type RangeV, type Value } from "./values.js";
import { broadcast, define, toArray, toScalar, type EvalContext } from "./evaluate.js";
import { argNum, makeCriterion } from "./fn-core.js";

/* --------------------------------------------------------------- matching */

function wildEq(pattern: Scalar): (v: Scalar) => boolean {
  if (typeof pattern === "string" && /[*?~]/.test(pattern)) return makeCriterion(`=${pattern}`);
  return (v) => {
    if (typeof pattern === "string" && typeof v === "string") return v.toLowerCase() === pattern.toLowerCase();
    if (typeof pattern === "number" && typeof v === "number") return v === pattern;
    if (typeof pattern === "boolean" && typeof v === "boolean") return v === pattern;
    return false;
  };
}

/** Index in `list` of `key`: exact (0), next smaller (-1, list ascending), next larger (1). */
function findIndex(list: Scalar[], key: Scalar, mode: 0 | 1 | -1, fromEnd = false, binaryAsc = false): number {
  if (mode === 0) {
    const eq = wildEq(key);
    if (fromEnd) {
      for (let i = list.length - 1; i >= 0; i--) if (eq(list[i]!)) return i;
    } else for (let i = 0; i < list.length; i++) if (eq(list[i]!)) return i;
    return -1;
  }
  if (binaryAsc) {
    // approximate match on an ascending list: last value <= key
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i]!;
      if (v === null || typeof v !== typeof key) continue;
      if (compareScalars(v, key) <= 0) best = i;
      else break;
    }
    return best;
  }
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    const v = list[i]!;
    if (v === null || isError(v) || typeof v !== typeof key) continue;
    const c = compareScalars(v, key);
    if (c === 0) return i;
    if (mode === -1 && c < 0 && (best < 0 || compareScalars(v, list[best]!) > 0)) best = i;
    if (mode === 1 && c > 0 && (best < 0 || compareScalars(v, list[best]!) < 0)) best = i;
  }
  return best;
}

function column(g: Scalar[][], j: number): Scalar[] {
  return g.map((r) => r[j] ?? null);
}

define("VLOOKUP", {
  minArgs: 3,
  maxArgs: 4,
  fn: ([k, t, i, approx], ctx) => {
    const table = toArray(t!, ctx).data;
    const idx = argNum(i, ctx);
    if (isError(idx)) return idx;
    const sorted = approx === undefined ? true : toBool(toScalar(approx, ctx));
    if (isError(sorted)) return sorted;
    const w = table[0]?.length ?? 0;
    if (idx < 1 || idx > w) return REF("VLOOKUP's column number is past the table.");
    return broadcast([k!], ctx, ([key]) => {
      if (isError(key!)) return key!;
      const at = findIndex(column(table, 0), key!, sorted ? -1 : 0, false, sorted);
      return at < 0 ? NA(`"${String(key)}" was not found.`) : (table[at]![Math.trunc(idx) - 1] ?? null);
    });
  },
});
define("HLOOKUP", {
  minArgs: 3,
  maxArgs: 4,
  fn: ([k, t, i, approx], ctx) => {
    const table = toArray(t!, ctx).data;
    const idx = argNum(i, ctx);
    if (isError(idx)) return idx;
    const sorted = approx === undefined ? true : toBool(toScalar(approx, ctx));
    if (isError(sorted)) return sorted;
    if (idx < 1 || idx > table.length) return REF("HLOOKUP's row number is past the table.");
    return broadcast([k!], ctx, ([key]) => {
      const at = findIndex(table[0] ?? [], key!, sorted ? -1 : 0, false, sorted);
      return at < 0 ? NA(`"${String(key)}" was not found.`) : (table[Math.trunc(idx) - 1]![at] ?? null);
    });
  },
});
define("MATCH", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([k, r, t], ctx) => {
    const g = toArray(r!, ctx).data;
    const list = g.length === 1 ? g[0]! : column(g, 0);
    const type = t === undefined ? 1 : argNum(t, ctx);
    if (isError(type)) return type;
    return broadcast([k!], ctx, ([key]) => {
      const mode = type === 0 ? 0 : type > 0 ? -1 : 1;
      const at = findIndex(list, key!, mode as 0 | 1 | -1, false, type > 0);
      return at < 0 ? NA(`"${String(key)}" was not found.`) : at + 1;
    });
  },
});
define("XMATCH", {
  minArgs: 2,
  maxArgs: 4,
  fn: ([k, r, m, s], ctx) => {
    const g = toArray(r!, ctx).data;
    const list = g.length === 1 ? g[0]! : column(g, 0);
    const mode = m === undefined ? 0 : argNum(m, ctx);
    const search = s === undefined ? 1 : argNum(s, ctx);
    if (isError(mode)) return mode;
    if (isError(search)) return search;
    return broadcast([k!], ctx, ([key]) => {
      const at = findIndex(list, key!, (mode === 2 ? 0 : mode) as 0 | 1 | -1, search < 0);
      return at < 0 ? NA(`"${String(key)}" was not found.`) : at + 1;
    });
  },
});
define("XLOOKUP", {
  minArgs: 3,
  maxArgs: 6,
  fn: ([k, look, ret, ifNot, m, s], ctx) => {
    const lg = toArray(look!, ctx).data;
    const rg = toArray(ret!, ctx).data;
    const vertical = lg.length > 1 || (lg[0]?.length ?? 0) === 1;
    const list = vertical ? column(lg, 0) : lg[0]!;
    const mode = m === undefined ? 0 : argNum(m, ctx);
    const search = s === undefined ? 1 : argNum(s, ctx);
    if (isError(mode)) return mode;
    if (isError(search)) return search;
    if (vertical ? rg.length !== list.length : (rg[0]?.length ?? 0) !== list.length) return VALUE("The lookup and return ranges are not the same size.");
    const keyS = toScalar(k!, ctx);
    if (isError(keyS)) return keyS;
    const at = findIndex(list, keyS, (mode === 2 ? 0 : mode) as 0 | 1 | -1, search < 0);
    if (at < 0) return ifNot !== undefined ? ifNot : NA(`"${String(keyS)}" was not found.`);
    if (vertical) {
      const row = rg[at]!;
      return row.length === 1 ? row[0]! : arr([row]);
    }
    const col = column(rg, at);
    return col.length === 1 ? col[0]! : arr(col.map((v) => [v]));
  },
});
define("LOOKUP", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([k, look, ret], ctx) => {
    const lg = toArray(look!, ctx).data;
    const vertical = lg.length >= (lg[0]?.length ?? 0);
    const list = vertical ? column(lg, 0) : lg[0]!;
    const key = toScalar(k!, ctx);
    const at = findIndex(list, key, -1, false, true);
    if (at < 0) return NA();
    if (ret === undefined) return vertical ? (lg[at]![lg[0]!.length - 1] ?? null) : (lg[lg.length - 1]![at] ?? null);
    const rg = toArray(ret, ctx).data;
    return (rg.length === 1 ? rg[0]![at] : rg[at]?.[0]) ?? null;
  },
});
define("INDEX", {
  minArgs: 1,
  maxArgs: 3,
  fn: ([a, r, c], ctx) => {
    const ri = r === undefined ? 0 : argNum(r, ctx);
    const ci = c === undefined ? 0 : argNum(c, ctx);
    if (isError(ri)) return ri;
    if (isError(ci)) return ci;
    if (isRange(a!)) {
      const h = a.r2 - a.r1 + 1;
      const w = a.c2 - a.c1 + 1;
      let row = Math.trunc(ri);
      let col = Math.trunc(ci);
      if (c === undefined && h === 1 && w > 1) {
        col = row;
        row = 1;
      }
      if (row > h || col > w || row < 0 || col < 0) return REF("INDEX is past the range.");
      const out: RangeV = {
        t: "range",
        sheet: a.sheet,
        r1: row === 0 ? a.r1 : a.r1 + row - 1,
        r2: row === 0 ? a.r2 : a.r1 + row - 1,
        c1: col === 0 ? a.c1 : a.c1 + col - 1,
        c2: col === 0 ? a.c2 : a.c1 + col - 1,
      };
      return out;
    }
    const g = toArray(a!, ctx).data;
    let row = Math.trunc(ri);
    let col = Math.trunc(ci);
    if (c === undefined && g.length === 1) {
      col = row;
      row = 1;
    }
    if (row === 0 && col === 0) return arr(g);
    if (row === 0) return arr(g.map((rr) => [rr[col - 1] ?? null]));
    if (col === 0) return arr([g[row - 1] ?? []]);
    const v = g[row - 1]?.[col - 1];
    return v === undefined ? REF("INDEX is past the list.") : v;
  },
});
define("ADDRESS", {
  minArgs: 2,
  maxArgs: 5,
  fn: ([r, c, absn, a1, sheet], ctx) => {
    const row = argNum(r, ctx);
    const col = argNum(c, ctx);
    if (isError(row)) return row;
    if (isError(col)) return col;
    const abs = absn === undefined ? 1 : argNum(absn, ctx);
    if (isError(abs)) return abs;
    const L = colToLetters(Math.trunc(col) - 1);
    const R = String(Math.trunc(row));
    const txt =
      abs === 1 ? `$${L}$${R}` : abs === 2 ? `${L}$${R}` : abs === 3 ? `$${L}${R}` : `${L}${R}`;
    void a1;
    const sh = sheet === undefined ? "" : String(toScalar(sheet, ctx));
    return sh ? `${/^[A-Za-z_][A-Za-z0-9_]*$/.test(sh) ? sh : `'${sh}'`}!${txt}` : txt;
  },
});
void addrToA1;

/* ---------------------------------------------------------------- arrays */

function grid(v: Value, ctx: EvalContext): Scalar[][] {
  return toArray(v, ctx).data;
}

define("ARRAYFORMULA", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => (isRange(a!) ? arr(grid(a, ctx)) : a!) });
define("TRANSPOSE", {
  minArgs: 1,
  maxArgs: 1,
  fn: ([a], ctx) => {
    const g = grid(a!, ctx);
    const w = g[0]?.length ?? 0;
    return arr(Array.from({ length: w }, (_, j) => g.map((r) => r[j] ?? null)));
  },
});
define("SEQUENCE", {
  minArgs: 1,
  maxArgs: 4,
  fn: ([r, c, s, st], ctx) => {
    const rows = argNum(r, ctx);
    const cols = c === undefined || c === null ? 1 : argNum(c, ctx);
    const start = s === undefined || s === null ? 1 : argNum(s, ctx);
    const step = st === undefined || st === null ? 1 : argNum(st, ctx);
    for (const x of [rows, cols, start, step]) if (isError(x)) return x;
    const R = Math.trunc(rows as number);
    const C = Math.trunc(cols as number);
    if (R < 1 || C < 1) return VALUE("SEQUENCE needs at least one row and column.");
    if (R * C > 100_000) return VALUE("SEQUENCE makes 100,000 numbers at most.");
    const out: Scalar[][] = [];
    let v = start as number;
    for (let i = 0; i < R; i++) {
      const row: Scalar[] = [];
      for (let j = 0; j < C; j++) {
        row.push(v);
        v += step as number;
      }
      out.push(row);
    }
    return arr(out);
  },
});
define("FILTER", {
  minArgs: 2,
  fn: ([a, ...conds], ctx) => {
    const g = grid(a!, ctx);
    let ifEmpty: Value | undefined;
    const condGrids: Scalar[][][] = [];
    conds.forEach((c, i) => {
      const cg = grid(c, ctx);
      if (i === conds.length - 1 && conds.length > 1 && cg.length === 1 && cg[0]!.length === 1 && g.length > 1) ifEmpty = c;
      else condGrids.push(cg);
    });
    const byRows = condGrids.every((cg) => cg.length === g.length && (cg[0]?.length ?? 0) === 1);
    const byCols = !byRows && condGrids.every((cg) => cg.length === 1 && (cg[0]?.length ?? 0) === (g[0]?.length ?? 0));
    if (!byRows && !byCols) return VALUE("FILTER's condition must be as tall as the range.");
    const keep = (i: number) =>
      condGrids.every((cg) => {
        const v = byRows ? cg[i]![0]! : cg[0]![i]!;
        if (isError(v)) return false;
        const b = toBool(v);
        return !isError(b) && b;
      });
    let out: Scalar[][];
    if (byRows) out = g.filter((_r, i) => keep(i));
    else out = g.map((row) => row.filter((_v, j) => keep(j)));
    if (!out.length || !out[0]!.length) return ifEmpty !== undefined ? ifEmpty : NA("No rows match the condition.");
    return arr(out);
  },
});
define("UNIQUE", {
  minArgs: 1,
  maxArgs: 3,
  fn: ([a, byCol, once], ctx) => {
    const g = grid(a!, ctx);
    const cols = byCol === undefined ? false : Boolean(toScalar(byCol, ctx));
    const exactlyOnce = once === undefined ? false : Boolean(toScalar(once, ctx));
    const items = cols ? (g[0] ?? []).map((_v, j) => g.map((r) => r[j] ?? null)) : g;
    const key = (row: Scalar[]) => JSON.stringify(row.map((v) => (typeof v === "string" ? v.toLowerCase() : v)));
    const counts = new Map<string, number>();
    for (const r of items) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
    const seen = new Set<string>();
    const out: Scalar[][] = [];
    for (const r of items) {
      const k = key(r);
      if (seen.has(k)) continue;
      seen.add(k);
      if (exactlyOnce && counts.get(k)! > 1) continue;
      out.push(r);
    }
    if (!out.length) return NA();
    if (cols) {
      const h = out[0]!.length;
      return arr(Array.from({ length: h }, (_, i) => out.map((c) => c[i] ?? null)));
    }
    return arr(out);
  },
});
function sortRowsBy(rows: Scalar[][], keys: Array<{ col: number; desc: boolean } | { values: Scalar[]; desc: boolean }>): Scalar[][] {
  const idx = rows.map((_r, i) => i);
  idx.sort((x, y) => {
    for (const k of keys) {
      const a = "col" in k ? rows[x]![k.col] ?? null : k.values[x] ?? null;
      const b = "col" in k ? rows[y]![k.col] ?? null : k.values[y] ?? null;
      const c = sortCompare(a, b, k.desc);
      if (c) return c;
    }
    return x - y;
  });
  return idx.map((i) => rows[i]!);
}
const orderDesc = (v: Scalar): boolean => v === -1 || v === false || (typeof v === "number" && v < 0);
define("SORT", {
  minArgs: 1,
  fn: ([a, ...rest], ctx) => {
    const g = grid(a!, ctx);
    const keys: Array<{ col: number; desc: boolean }> = [];
    if (rest.length === 0) keys.push({ col: 0, desc: false });
    for (let i = 0; i < rest.length; i += 2) {
      const c = toNumber(toScalar(rest[i]!, ctx));
      if (isError(c)) return c;
      const o = rest[i + 1] === undefined ? true : toScalar(rest[i + 1]!, ctx);
      keys.push({ col: Math.trunc(c) - 1, desc: orderDesc(o) });
    }
    return arr(sortRowsBy(g, keys));
  },
});
define("SORTBY", {
  minArgs: 2,
  fn: ([a, ...rest], ctx) => {
    const g = grid(a!, ctx);
    const keys: Array<{ values: Scalar[]; desc: boolean }> = [];
    for (let i = 0; i < rest.length; i += 2) {
      const values = grid(rest[i]!, ctx).flat();
      if (values.length !== g.length) return VALUE("SORTBY's keys must be as tall as the range.");
      const o = rest[i + 1] === undefined ? 1 : toScalar(rest[i + 1]!, ctx);
      keys.push({ values, desc: orderDesc(o) });
    }
    return arr(sortRowsBy(g, keys));
  },
});
define("SORTN", {
  minArgs: 1,
  maxArgs: 5,
  fn: ([a, n, _ties, c, o], ctx) => {
    const g = grid(a!, ctx);
    const count = n === undefined ? 1 : argNum(n, ctx);
    if (isError(count)) return count;
    const col = c === undefined ? 1 : argNum(c, ctx);
    if (isError(col)) return col;
    const desc = o === undefined ? false : orderDesc(toScalar(o, ctx));
    void _ties;
    return arr(sortRowsBy(g, [{ col: Math.trunc(col) - 1, desc }]).slice(0, Math.max(0, Math.trunc(count))));
  },
});
define("VSTACK", {
  minArgs: 1,
  fn: (args, ctx) => {
    const gs = args.map((a) => grid(a, ctx));
    const w = Math.max(...gs.map((g) => g[0]?.length ?? 0));
    return arr(gs.flatMap((g) => g.map((r) => Array.from({ length: w }, (_, j) => (j < r.length ? r[j]! : NA())))));
  },
});
define("HSTACK", {
  minArgs: 1,
  fn: (args, ctx) => {
    const gs = args.map((a) => grid(a, ctx));
    const h = Math.max(...gs.map((g) => g.length));
    return arr(
      Array.from({ length: h }, (_, i) => gs.flatMap((g) => (i < g.length ? g[i]! : Array.from({ length: g[0]?.length ?? 0 }, () => NA())))),
    );
  },
});
define("TAKE", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([a, r, c], ctx) => {
    let g = grid(a!, ctx);
    const rows = r === undefined || r === null ? null : argNum(r, ctx);
    const cols = c === undefined || c === null ? null : argNum(c, ctx);
    if (isError(rows)) return rows;
    if (isError(cols)) return cols;
    if (rows !== null) g = rows >= 0 ? g.slice(0, rows) : g.slice(rows);
    if (cols !== null) g = g.map((row) => (cols >= 0 ? row.slice(0, cols) : row.slice(cols)));
    return g.length && g[0]!.length ? arr(g) : VALUE("TAKE took nothing.");
  },
});
define("DROP", {
  minArgs: 2,
  maxArgs: 3,
  fn: ([a, r, c], ctx) => {
    let g = grid(a!, ctx);
    const rows = r === undefined || r === null ? null : argNum(r, ctx);
    const cols = c === undefined || c === null ? null : argNum(c, ctx);
    if (isError(rows)) return rows;
    if (isError(cols)) return cols;
    if (rows !== null) g = rows >= 0 ? g.slice(rows) : g.slice(0, rows);
    if (cols !== null) g = g.map((row) => (cols >= 0 ? row.slice(cols) : row.slice(0, cols)));
    return g.length && g[0]!.length ? arr(g) : VALUE("DROP left nothing.");
  },
});
define("ARRAY_CONSTRAIN", {
  minArgs: 3,
  maxArgs: 3,
  fn: ([a, r, c], ctx) => {
    const rows = argNum(r, ctx);
    const cols = argNum(c, ctx);
    if (isError(rows)) return rows;
    if (isError(cols)) return cols;
    return arr(grid(a!, ctx).slice(0, rows).map((row) => row.slice(0, cols)));
  },
});
function choose(rowsMode: boolean) {
  return (args: Value[], ctx: EvalContext): Value => {
    const g = grid(args[0]!, ctx);
    const picks: number[] = [];
    for (const a of args.slice(1)) for (const v of grid(a, ctx).flat()) {
      const n = toNumber(v);
      if (isError(n)) return n;
      picks.push(Math.trunc(n));
    }
    const len = rowsMode ? g.length : g[0]?.length ?? 0;
    const idx = picks.map((p) => (p < 0 ? len + p : p - 1));
    if (idx.some((i) => i < 0 || i >= len)) return VALUE("The index is out of range.");
    return arr(rowsMode ? idx.map((i) => g[i]!) : g.map((row) => idx.map((i) => row[i] ?? null)));
  };
}
define("CHOOSEROWS", { minArgs: 2, fn: choose(true) });
define("CHOOSECOLS", { minArgs: 2, fn: choose(false) });
define(["TOCOL", "FLATTEN"], {
  minArgs: 1,
  fn: (args, ctx) => {
    const vals = args.flatMap((a) => grid(a, ctx).flat());
    return arr(vals.map((v) => [v]));
  },
});
define("TOROW", { minArgs: 1, maxArgs: 3, fn: ([a], ctx) => arr([grid(a!, ctx).flat()]) });
define("FREQUENCY", {
  minArgs: 2,
  maxArgs: 2,
  fn: ([d, b], ctx) => {
    const data = grid(d!, ctx).flat().filter((v): v is number => typeof v === "number");
    const bins = grid(b!, ctx).flat().filter((v): v is number => typeof v === "number").sort((x, y) => x - y);
    const counts = new Array(bins.length + 1).fill(0) as number[];
    for (const v of data) {
      let i = bins.findIndex((x) => v <= x);
      if (i < 0) i = bins.length;
      counts[i]!++;
    }
    return arr(counts.map((n) => [n]));
  },
});

export { isArray };
