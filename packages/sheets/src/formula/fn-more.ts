import { isError, type CellError, type Scalar } from "../types.js";
import { formatValue } from "../numfmt.js";
import { dateToSerial, parseDateTime, serialToDate, timeToSerial } from "../values.js";
import { arr, DIV0, isArray, isRange, NA, NUM, textToNumber, toNumber, toText, VALUE, type Value } from "./values.js";
import { broadcast, define, forEachValue, toArray, toScalar, type EvalContext } from "./evaluate.js";
import { argNum, argText, collectNumbers, num, sc } from "./fn-core.js";

/* ---------------------------------------------------------------- stats */

function agg(name: string | string[], f: (ns: number[]) => Scalar, opts: { a?: boolean } = {}) {
  define(name, {
    fn: (args, ctx) => {
      const ns = collectNumbers(args, ctx, { countBoolsInRefs: opts.a });
      if (isError(ns)) return ns;
      return f(ns);
    },
  });
}

const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;
function variance(ns: number[], sample: boolean): Scalar {
  if (ns.length < (sample ? 2 : 1)) return DIV0();
  const m = mean(ns);
  const ss = ns.reduce((a, b) => a + (b - m) * (b - m), 0);
  return ss / (ns.length - (sample ? 1 : 0));
}
function percentileInc(ns: number[], p: number): Scalar {
  if (!ns.length || p < 0 || p > 1) return NUM();
  const s = [...ns].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo]! + (h - lo) * ((s[lo + 1] ?? s[lo]!) - s[lo]!);
}
function percentileExc(ns: number[], p: number): Scalar {
  const s = [...ns].sort((a, b) => a - b);
  const h = (s.length + 1) * p - 1;
  if (h < 0 || h > s.length - 1) return NUM();
  const lo = Math.floor(h);
  return s[lo]! + (h - lo) * ((s[lo + 1] ?? s[lo]!) - s[lo]!);
}

agg("AVERAGE", (ns) => (ns.length ? mean(ns) : DIV0()));
agg("AVERAGEA", (ns) => (ns.length ? mean(ns) : DIV0()), { a: true });
agg("MAX", (ns) => (ns.length ? Math.max(...ns) : 0));
agg("MIN", (ns) => (ns.length ? Math.min(...ns) : 0));
agg("MAXA", (ns) => (ns.length ? Math.max(...ns) : 0), { a: true });
agg("MINA", (ns) => (ns.length ? Math.min(...ns) : 0), { a: true });
agg("MEDIAN", (ns) => {
  if (!ns.length) return NUM();
  const s = [...ns].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
});
agg(["MODE", "MODE.SNGL"], (ns) => {
  const counts = new Map<number, number>();
  let best: number | null = null;
  let bestN = 1;
  for (const n of ns) {
    const c = (counts.get(n) ?? 0) + 1;
    counts.set(n, c);
    if (c > bestN) {
      bestN = c;
      best = n;
    }
  }
  return best === null ? NA("No value repeats.") : best;
});
agg(["STDEV", "STDEV.S"], (ns) => {
  const v = variance(ns, true);
  return typeof v === "number" ? Math.sqrt(v) : v;
});
agg(["STDEVP", "STDEV.P"], (ns) => {
  const v = variance(ns, false);
  return typeof v === "number" ? Math.sqrt(v) : v;
});
agg(["VAR", "VAR.S"], (ns) => variance(ns, true));
agg(["VARP", "VAR.P"], (ns) => variance(ns, false));
agg("GEOMEAN", (ns) => (ns.length && ns.every((n) => n > 0) ? Math.exp(ns.reduce((a, b) => a + Math.log(b), 0) / ns.length) : NUM()));
agg("HARMEAN", (ns) => (ns.length && ns.every((n) => n > 0) ? ns.length / ns.reduce((a, b) => a + 1 / b, 0) : NUM()));
agg("AVEDEV", (ns) => {
  if (!ns.length) return NUM();
  const m = mean(ns);
  return ns.reduce((a, b) => a + Math.abs(b - m), 0) / ns.length;
});
agg("DEVSQ", (ns) => {
  if (!ns.length) return 0;
  const m = mean(ns);
  return ns.reduce((a, b) => a + (b - m) * (b - m), 0);
});

define("COUNT", {
  fn: (args, ctx) => {
    let n = 0;
    forEachValue(args, ctx, (v, fromRef) => {
      if (typeof v === "number") n++;
      else if (!fromRef && (typeof v === "boolean" || (typeof v === "string" && textToNumber(v) !== null))) n++;
    });
    return n;
  },
});
define("COUNTA", {
  fn: (args, ctx) => {
    let n = 0;
    forEachValue(args, ctx, (v) => {
      if (v !== null) n++;
    });
    return n;
  },
});
define("COUNTBLANK", {
  minArgs: 1,
  maxArgs: 1,
  fn: ([a], ctx) => {
    const g = toArray(a!, ctx).data.flat();
    return g.filter((v) => v === null || v === "").length;
  },
});
define("COUNTUNIQUE", {
  fn: (args, ctx) => {
    const seen = new Set<string>();
    forEachValue(args, ctx, (v) => {
      if (v === null || v === "") return;
      seen.add(typeof v === "string" ? `s:${v.toLowerCase()}` : `${typeof v}:${JSON.stringify(v)}`);
    });
    return seen.size;
  },
});

function kth(name: string, pickLargest: boolean) {
  define(name, {
    minArgs: 2,
    maxArgs: 2,
    fn: ([a, k], ctx) => {
      const ns = collectNumbers([a!], ctx);
      if (isError(ns)) return ns;
      return broadcast([k!], ctx, ([kv]) => {
        const n = toNumber(kv!);
        if (isError(n)) return n;
        const i = Math.ceil(n) - 1;
        if (i < 0 || i >= ns.length) return NUM();
        const s = [...ns].sort((x, y) => (pickLargest ? y - x : x - y));
        return s[i]!;
      });
    },
  });
}
kth("LARGE", true);
kth("SMALL", false);

for (const [name, f] of [
  ["PERCENTILE", percentileInc],
  ["PERCENTILE.INC", percentileInc],
  ["PERCENTILE.EXC", percentileExc],
] as const) {
  define(name, {
    minArgs: 2,
    maxArgs: 2,
    fn: ([a, p], ctx) => {
      const ns = collectNumbers([a!], ctx);
      if (isError(ns)) return ns;
      const pv = argNum(p, ctx);
      return isError(pv) ? pv : f(ns, pv);
    },
  });
}
for (const [name, f] of [
  ["QUARTILE", percentileInc],
  ["QUARTILE.INC", percentileInc],
  ["QUARTILE.EXC", percentileExc],
] as const) {
  define(name, {
    minArgs: 2,
    maxArgs: 2,
    fn: ([a, q], ctx) => {
      const ns = collectNumbers([a!], ctx);
      if (isError(ns)) return ns;
      const qv = argNum(q, ctx);
      if (isError(qv)) return qv;
      if (qv < 0 || qv > 4) return NUM();
      return f(ns, Math.trunc(qv) / 4);
    },
  });
}

function rank(name: string, average: boolean) {
  define(name, {
    minArgs: 2,
    maxArgs: 3,
    fn: ([x, ref, ord], ctx) => {
      const ns = collectNumbers([ref!], ctx);
      if (isError(ns)) return ns;
      const asc = ord === undefined ? false : Boolean(argNum(ord, ctx));
      return broadcast([x!], ctx, ([xv]) => {
        const v = toNumber(xv!);
        if (isError(v)) return v;
        if (!ns.includes(v)) return NA("The value is not in the list.");
        const better = ns.filter((n) => (asc ? n < v : n > v)).length;
        if (!average) return better + 1;
        const ties = ns.filter((n) => n === v).length;
        return better + (ties + 1) / 2;
      });
    },
  });
}
rank("RANK", false);
rank("RANK.EQ", false);
rank("RANK.AVG", true);

const SUBTOTAL_FNS: Record<number, string> = {
  1: "AVERAGE",
  2: "COUNT",
  3: "COUNTA",
  4: "MAX",
  5: "MIN",
  6: "PRODUCT",
  7: "STDEV",
  8: "STDEVP",
  9: "SUM",
  10: "VAR",
  11: "VARP",
};
define("SUBTOTAL", {
  minArgs: 2,
  fn: ([code, ...rest], ctx) => {
    const c = argNum(code, ctx);
    if (isError(c)) return c;
    const name = SUBTOTAL_FNS[Math.trunc(c) % 100];
    if (!name) return VALUE("SUBTOTAL's first argument is 1 to 11.");
    return callByName(name, rest, ctx);
  },
});
const AGG_FNS: Record<number, string> = { ...SUBTOTAL_FNS, 12: "MEDIAN", 13: "MODE.SNGL", 14: "LARGE", 15: "SMALL", 16: "PERCENTILE.INC", 17: "QUARTILE.INC", 18: "PERCENTILE.EXC", 19: "QUARTILE.EXC" };
define("AGGREGATE", {
  minArgs: 3,
  fn: ([code, opt, ...rest], ctx) => {
    const c = argNum(code, ctx);
    if (isError(c)) return c;
    const o = argNum(opt, ctx);
    if (isError(o)) return o;
    const name = AGG_FNS[Math.trunc(c)];
    if (!name) return VALUE();
    const skipErrors = [2, 3, 6, 7].includes(Math.trunc(o));
    const cleaned = skipErrors
      ? rest.map((a, i) => {
          if (i > 0 && Math.trunc(c) >= 14) return a;
          const g = toArray(a, ctx).data.map((row) => row.map((v) => (isError(v) ? null : v)));
          return arr(g);
        })
      : rest;
    return callByName(name, cleaned, ctx);
  },
});

import { FUNCTIONS } from "./evaluate.js";
function callByName(name: string, args: Value[], ctx: EvalContext): Value {
  const def = FUNCTIONS.get(name);
  if (!def?.fn) return VALUE();
  return def.fn(args, ctx);
}

/* ----------------------------------------------------------------- text */

const text1 = (name: string, f: (s: string) => Scalar) =>
  define(name, {
    scalar: true,
    minArgs: 1,
    maxArgs: 1,
    fn: ([a]) => {
      const s = toText(a as Scalar);
      return isError(s) ? s : f(s);
    },
  });

text1("LEN", (s) => [...s].length);
text1("LOWER", (s) => s.toLowerCase());
text1("UPPER", (s) => s.toUpperCase());
text1("PROPER", (s) => s.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()));
text1("TRIM", (s) => s.trim().replace(/ {2,}/g, " "));
text1("CLEAN", (s) => s.replace(/[\x00-\x1f]/g, ""));
text1("CODE", (s) => (s.length ? s.charCodeAt(0) : VALUE()));
text1("UNICODE", (s) => (s.length ? s.codePointAt(0)! : VALUE()));
text1("ENCODEURL", (s) => encodeURIComponent(s));
define("T", { minArgs: 1, maxArgs: 1, fn: ([a], ctx) => {
  const v = sc(a!, ctx);
  return typeof v === "string" ? v : isError(v) ? v : "";
} });
define("CHAR", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const n = num(a as Scalar);
  return isError(n) ? n : n < 1 || n > 255 ? VALUE() : String.fromCharCode(Math.trunc(n));
} });
define("UNICHAR", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const n = num(a as Scalar);
  return isError(n) ? n : n < 1 || n > 0x10ffff ? VALUE() : String.fromCodePoint(Math.trunc(n));
} });

define(["CONCAT", "CONCATENATE"], {
  minArgs: 1,
  fn: (args, ctx) => {
    let out = "";
    let bad: CellError | null = null;
    forEachValue(args, ctx, (v) => {
      if (bad) return;
      const t = toText(v);
      if (isError(t)) bad = t;
      else out += t;
    });
    return bad ?? out;
  },
});
define("TEXTJOIN", {
  minArgs: 3,
  fn: ([sep, ignore, ...rest], ctx) => {
    const s = argText(sep, ctx);
    if (isError(s)) return s;
    const ig = Boolean(toScalar(ignore!, ctx));
    const parts: string[] = [];
    let bad: CellError | null = null;
    forEachValue(rest, ctx, (v) => {
      if (bad) return;
      if (isError(v)) {
        bad = v;
        return;
      }
      const t = toText(v) as string;
      if (ig && t === "") return;
      parts.push(t);
    });
    return bad ?? parts.join(s);
  },
});
define("JOIN", {
  minArgs: 2,
  fn: ([sep, ...rest], ctx) => {
    const s = argText(sep, ctx);
    if (isError(s)) return s;
    const parts: string[] = [];
    forEachValue(rest, ctx, (v) => {
      parts.push(isError(v) ? v.error : (toText(v) as string));
    });
    return parts.join(s);
  },
});

define("LEFT", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, n]) => {
  const s = toText(a as Scalar);
  if (isError(s)) return s;
  const k = n === undefined ? 1 : num(n as Scalar);
  if (isError(k)) return k;
  return k < 0 ? VALUE() : [...s].slice(0, Math.trunc(k)).join("");
} });
define("RIGHT", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, n]) => {
  const s = toText(a as Scalar);
  if (isError(s)) return s;
  const k = n === undefined ? 1 : num(n as Scalar);
  if (isError(k)) return k;
  if (k < 0) return VALUE();
  const cs = [...s];
  return cs.slice(Math.max(0, cs.length - Math.trunc(k))).join("");
} });
define("MID", { scalar: true, minArgs: 3, maxArgs: 3, fn: ([a, st, n]) => {
  const s = toText(a as Scalar);
  if (isError(s)) return s;
  const start = num(st as Scalar);
  if (isError(start)) return start;
  const k = num(n as Scalar);
  if (isError(k)) return k;
  if (start < 1 || k < 0) return VALUE();
  return [...s].slice(Math.trunc(start) - 1, Math.trunc(start) - 1 + Math.trunc(k)).join("");
} });
define("REPT", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([a, n]) => {
  const s = toText(a as Scalar);
  if (isError(s)) return s;
  const k = num(n as Scalar);
  if (isError(k)) return k;
  return k < 0 || s.length * k > 32767 ? VALUE() : s.repeat(Math.trunc(k));
} });
define("EXACT", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([a, b]) => toText(a as Scalar) === toText(b as Scalar) });
define("SUBSTITUTE", { scalar: true, minArgs: 3, maxArgs: 4, fn: ([a, f, r, n]) => {
  const s = toText(a as Scalar);
  const find = toText(f as Scalar);
  const rep = toText(r as Scalar);
  if (isError(s)) return s;
  if (isError(find)) return find;
  if (isError(rep)) return rep;
  if (find === "") return s;
  if (n === undefined) return s.split(find).join(rep);
  const which = num(n as Scalar);
  if (isError(which)) return which;
  let idx = -1;
  for (let i = 0; i < which; i++) {
    idx = s.indexOf(find, idx + 1);
    if (idx < 0) return s;
  }
  return s.slice(0, idx) + rep + s.slice(idx + find.length);
} });
define("REPLACE", { scalar: true, minArgs: 4, maxArgs: 4, fn: ([a, st, n, r]) => {
  const s = toText(a as Scalar);
  if (isError(s)) return s;
  const start = num(st as Scalar);
  const k = num(n as Scalar);
  const rep = toText(r as Scalar);
  if (isError(start)) return start;
  if (isError(k)) return k;
  if (isError(rep)) return rep;
  return s.slice(0, start - 1) + rep + s.slice(start - 1 + k);
} });
function finder(name: string, caseless: boolean, wild: boolean) {
  define(name, { scalar: true, minArgs: 2, maxArgs: 3, fn: ([f, a, st]) => {
    const find = toText(f as Scalar);
    const s = toText(a as Scalar);
    if (isError(find)) return find;
    if (isError(s)) return s;
    const start = st === undefined ? 1 : num(st as Scalar);
    if (isError(start)) return start;
    if (start < 1 || start > s.length + 1) return VALUE();
    if (wild && /[*?~]/.test(find)) {
      const re = new RegExp(
        find
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/~\*/g, "\u0001")
          .replace(/~\?/g, "\u0002")
          .replace(/\*/g, ".*?")
          .replace(/\?/g, ".")
          .replace(/\u0001/g, "\\*")
          .replace(/\u0002/g, "\\?"),
        "i",
      );
      const m = re.exec(s.slice(start - 1));
      return m ? m.index + start : VALUE(`"${find}" was not found.`);
    }
    const hay = caseless ? s.toLowerCase() : s;
    const needle = caseless ? find.toLowerCase() : find;
    const i = hay.indexOf(needle, start - 1);
    return i < 0 ? VALUE(`"${find}" was not found.`) : i + 1;
  } });
}
finder("FIND", false, false);
finder("SEARCH", true, true);

define("VALUE", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const v = a as Scalar;
  if (typeof v === "number") return v;
  if (v === null) return 0;
  if (typeof v === "boolean") return VALUE();
  if (isError(v)) return v;
  const n = textToNumber(v);
  return n === null ? VALUE(`"${v}" is not a number.`) : n;
} });
define("NUMBERVALUE", { scalar: true, minArgs: 1, maxArgs: 3, fn: ([a, d, g]) => {
  let s = toText(a as Scalar);
  if (isError(s)) return s;
  const dec = d === undefined ? "." : (toText(d as Scalar) as string);
  const grp = g === undefined ? "," : (toText(g as Scalar) as string);
  s = s.split(grp).join("").split(dec).join(".");
  const n = textToNumber(s.replace(/\s/g, ""));
  return n === null ? VALUE() : n;
} });
define("TEXT", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([a, f]) => {
  const pattern = toText(f as Scalar);
  if (isError(pattern)) return pattern;
  const v = a as Scalar;
  if (typeof v === "string") {
    const n = textToNumber(v);
    if (n === null) return v;
    return formatValue(n, pattern).text;
  }
  return formatValue(v, pattern).text;
} });
define("FIXED", { scalar: true, minArgs: 1, maxArgs: 3, fn: ([a, d, nc]) => {
  const x = num(a as Scalar);
  if (isError(x)) return x;
  const dec = d === undefined ? 2 : num(d as Scalar);
  if (isError(dec)) return dec;
  const noCommas = nc === undefined ? false : Boolean(nc);
  const ds = Math.max(0, Math.trunc(dec));
  const pat = `${noCommas ? "0" : "#,##0"}${ds > 0 ? "." + "0".repeat(ds) : ""}`;
  return formatValue(x, pat).text;
} });
define("DOLLAR", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, d]) => {
  const x = num(a as Scalar);
  if (isError(x)) return x;
  const dec = d === undefined ? 2 : num(d as Scalar);
  if (isError(dec)) return dec;
  const ds = Math.max(0, Math.trunc(dec));
  return formatValue(x, `$#,##0${ds > 0 ? "." + "0".repeat(ds) : ""};($#,##0${ds > 0 ? "." + "0".repeat(ds) : ""})`).text;
} });
define("HYPERLINK", { minArgs: 1, maxArgs: 2, fn: ([u, l], ctx) => {
  const url = argText(u, ctx);
  if (isError(url)) return url;
  if (l === undefined) return url;
  return toScalar(l, ctx);
} });

function regexOf(p: string): RegExp | CellError {
  let flags = "u";
  let src = p;
  if (src.startsWith("(?i)")) {
    flags += "i";
    src = src.slice(4);
  }
  if (/\(\?[=!<]|\\[1-9]/.test(src) || src.length > 2048) return VALUE("The pattern uses look-around or a backreference.");
  try {
    return new RegExp(src, flags);
  } catch {
    return VALUE("The pattern cannot be read.");
  }
}
define(["REGEXMATCH", "REGEXTEST"], { scalar: true, minArgs: 2, maxArgs: 3, fn: ([a, p]) => {
  if (typeof a !== "string") return VALUE("REGEXMATCH needs text.");
  const re = regexOf(toText(p as Scalar) as string);
  return isError(re) ? re : re.test(a);
} });
define("REGEXEXTRACT", { scalar: true, minArgs: 2, maxArgs: 3, fn: ([a, p]) => {
  if (typeof a !== "string") return VALUE("REGEXEXTRACT needs text.");
  const re = regexOf(toText(p as Scalar) as string);
  if (isError(re)) return re;
  const m = re.exec(a);
  if (!m) return NA("Nothing matches.");
  return m[1] ?? m[0];
} });
define("REGEXREPLACE", { scalar: true, minArgs: 3, maxArgs: 3, fn: ([a, p, r]) => {
  if (typeof a !== "string") return VALUE("REGEXREPLACE needs text.");
  const re = regexOf(toText(p as Scalar) as string);
  if (isError(re)) return re;
  const rep = toText(r as Scalar);
  if (isError(rep)) return rep;
  const g = new RegExp(re.source, re.flags + "g");
  return a.replace(g, (...m: unknown[]) => {
    const groups = m.slice(0, -2) as string[];
    return rep.replace(/\\\$|\$(\d)/g, (tok: string, d?: string) => {
      if (tok === "\\$") return "$";
      const i = Number(d);
      return i < groups.length ? (groups[i] ?? "") : tok;
    });
  });
} });

function splitText(s: string, sep: string, eachChar: boolean, dropEmpty: boolean): string[] {
  let parts: string[];
  if (eachChar && sep.length > 1) {
    const re = new RegExp(`[${sep.replace(/[\]\\^-]/g, "\\$&")}]`);
    parts = s.split(re);
  } else parts = s.split(sep);
  return dropEmpty ? parts.filter((p) => p !== "") : parts;
}
define("SPLIT", { minArgs: 2, maxArgs: 4, fn: ([a, sp, each, drop], ctx) => {
  const s = argText(a, ctx);
  const sep = argText(sp, ctx);
  if (isError(s)) return s;
  if (isError(sep)) return sep;
  const eachChar = each === undefined ? true : Boolean(toScalar(each, ctx));
  const dropEmpty = drop === undefined ? true : Boolean(toScalar(drop, ctx));
  const parts = splitText(s, sep, eachChar, dropEmpty).map((p): Scalar => {
    const n = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(p.trim()) ? Number(p) : null;
    return n ?? p;
  });
  return arr([parts]);
} });
define("TEXTSPLIT", { minArgs: 2, maxArgs: 4, fn: ([a, cs, rs, ig], ctx) => {
  const s = argText(a, ctx);
  if (isError(s)) return s;
  const colSep = cs === undefined || cs === null ? null : (argText(cs, ctx) as string);
  const rowSep = rs === undefined || rs === null ? null : (argText(rs, ctx) as string);
  const ignore = ig === undefined ? false : Boolean(toScalar(ig, ctx));
  const rows = rowSep ? s.split(rowSep) : [s];
  const grid = rows.map((r) => (colSep ? r.split(colSep) : [r]).filter((p) => !ignore || p !== ""));
  const w = Math.max(...grid.map((r) => r.length));
  return arr(grid.map((r) => Array.from({ length: w }, (_, j) => (j < r.length ? r[j]! : NA()))));
} });
function textAround(name: string, before: boolean) {
  define(name, { scalar: true, minArgs: 2, maxArgs: 3, fn: ([a, d, n]) => {
    const s = toText(a as Scalar);
    const delim = toText(d as Scalar);
    if (isError(s)) return s;
    if (isError(delim)) return delim;
    const k = n === undefined ? 1 : num(n as Scalar);
    if (isError(k)) return k;
    let idx = -1;
    if (k > 0) {
      for (let i = 0; i < k; i++) {
        idx = s.indexOf(delim, idx + 1);
        if (idx < 0) return NA();
      }
    } else if (k < 0) {
      idx = s.length;
      for (let i = 0; i < -k; i++) {
        idx = s.lastIndexOf(delim, idx - 1);
        if (idx < 0) return NA();
      }
    } else return VALUE();
    return before ? s.slice(0, idx) : s.slice(idx + delim.length);
  } });
}
textAround("TEXTBEFORE", true);
textAround("TEXTAFTER", false);

/* ----------------------------------------------------------------- dates */

function dateArg(v: Scalar): number | CellError {
  if (typeof v === "string") {
    const d = parseDateTime(v);
    if (d) return d.serial;
  }
  return toNumber(v);
}
const date1 = (name: string, f: (serial: number) => Scalar) =>
  define(name, {
    scalar: true,
    minArgs: 1,
    maxArgs: 1,
    fn: ([a]) => {
      const s = dateArg(a as Scalar);
      if (isError(s)) return s;
      if (s < 0) return NUM();
      return f(s);
    },
  });

date1("YEAR", (s) => serialToDate(s).y);
date1("MONTH", (s) => serialToDate(s).m);
date1("DAY", (s) => serialToDate(s).d);
date1("HOUR", (s) => Math.floor(((s % 1) * 86400 + 0.5) / 3600) % 24);
date1("MINUTE", (s) => Math.floor(((s % 1) * 86400 + 0.5) / 60) % 60);
date1("SECOND", (s) => Math.round((s % 1) * 86400) % 60);
date1("ISOWEEKNUM", (s) => {
  const { y, m, d } = serialToDate(s);
  const t = new Date(Date.UTC(y, m - 1, d));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
});

define("DATE", { scalar: true, minArgs: 3, maxArgs: 3, fn: ([y, m, d]) => {
  const yy = num(y as Scalar);
  const mm = num(m as Scalar);
  const dd = num(d as Scalar);
  if (isError(yy)) return yy;
  if (isError(mm)) return mm;
  if (isError(dd)) return dd;
  let year = Math.trunc(yy);
  if (year < 1900) year += 1900;
  const t = Date.UTC(year, Math.trunc(mm) - 1, Math.trunc(dd));
  const serial = Math.round((t - Date.UTC(1899, 11, 30)) / 86400000);
  return serial < 0 ? NUM() : serial;
} });
define("TIME", { scalar: true, minArgs: 3, maxArgs: 3, fn: ([h, mi, s]) => {
  const a = num(h as Scalar);
  const b = num(mi as Scalar);
  const c = num(s as Scalar);
  if (isError(a)) return a;
  if (isError(b)) return b;
  if (isError(c)) return c;
  const v = timeToSerial(Math.trunc(a), Math.trunc(b), Math.trunc(c));
  return v < 0 ? NUM() : v % 1;
} });
define("TODAY", { maxArgs: 0, fn: (_a, ctx) => Math.floor(ctx.host.now()) });
define("NOW", { maxArgs: 0, fn: (_a, ctx) => ctx.host.now() });
define(["DATEVALUE", "TO_DATE"], { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  if (typeof a === "number") return Math.floor(a);
  const d = typeof a === "string" ? parseDateTime(a) : null;
  return d && d.hasDate ? Math.floor(d.serial) : VALUE("That text is not a date.");
} });
define("TIMEVALUE", { scalar: true, minArgs: 1, maxArgs: 1, fn: ([a]) => {
  const d = typeof a === "string" ? parseDateTime(a) : null;
  return d && d.hasTime ? d.serial % 1 : VALUE("That text is not a time.");
} });
define("EPOCHTODATE", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, u]) => {
  const t = num(a as Scalar);
  if (isError(t)) return t;
  const unit = u === undefined ? 1 : num(u as Scalar);
  if (isError(unit)) return unit;
  const secs = unit === 2 ? t / 1000 : unit === 3 ? t / 1e6 : t;
  return secs / 86400 + 25569;
} });
define("EDATE", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([a, n]) => {
  const s = dateArg(a as Scalar);
  const k = num(n as Scalar);
  if (isError(s)) return s;
  if (isError(k)) return k;
  const { y, m, d } = serialToDate(s);
  const target = new Date(Date.UTC(y, m - 1 + Math.trunc(k), 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return dateToSerial(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(d, last));
} });
define("EOMONTH", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([a, n]) => {
  const s = dateArg(a as Scalar);
  const k = num(n as Scalar);
  if (isError(s)) return s;
  if (isError(k)) return k;
  const { y, m } = serialToDate(s);
  const t = new Date(Date.UTC(y, m + Math.trunc(k), 0));
  return dateToSerial(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
} });
define("DAYS", { scalar: true, minArgs: 2, maxArgs: 2, fn: ([e, s]) => {
  const a = dateArg(e as Scalar);
  const b = dateArg(s as Scalar);
  if (isError(a)) return a;
  if (isError(b)) return b;
  return Math.floor(a) - Math.floor(b);
} });
define("DAYS360", { scalar: true, minArgs: 2, maxArgs: 3, fn: ([s, e, m]) => {
  const a = dateArg(s as Scalar);
  const b = dateArg(e as Scalar);
  if (isError(a)) return a;
  if (isError(b)) return b;
  const eu = m === undefined ? false : Boolean(m);
  const x = serialToDate(a);
  const y = serialToDate(b);
  let d1 = x.d;
  let d2 = y.d;
  if (eu) {
    if (d1 === 31) d1 = 30;
    if (d2 === 31) d2 = 30;
  } else {
    if (d1 === 31) d1 = 30;
    if (d2 === 31 && d1 >= 30) d2 = 30;
  }
  return (y.y - x.y) * 360 + (y.m - x.m) * 30 + (d2 - d1);
} });
define("DATEDIF", { scalar: true, minArgs: 3, maxArgs: 3, fn: ([s, e, u]) => {
  const a = dateArg(s as Scalar);
  const b = dateArg(e as Scalar);
  if (isError(a)) return a;
  if (isError(b)) return b;
  if (b < a) return NUM();
  const unit = String(u).toUpperCase();
  const x = serialToDate(a);
  const y = serialToDate(b);
  let months = (y.y - x.y) * 12 + (y.m - x.m);
  if (y.d < x.d) months--;
  switch (unit) {
    case "D":
      return Math.floor(b) - Math.floor(a);
    case "M":
      return months;
    case "Y":
      return Math.floor(months / 12);
    case "YM":
      return months % 12;
    case "MD": {
      const prev = new Date(Date.UTC(y.y, y.m - (y.d < x.d ? 2 : 1), x.d));
      return Math.floor(b) - Math.round((prev.getTime() - Date.UTC(1899, 11, 30)) / 86400000);
    }
    case "YD": {
      let start = dateToSerial(y.y, x.m, x.d);
      if (start > b) start = dateToSerial(y.y - 1, x.m, x.d);
      return Math.floor(b) - start;
    }
  }
  return NUM();
} });
define("WEEKDAY", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, t]) => {
  const s = dateArg(a as Scalar);
  if (isError(s)) return s;
  const type = t === undefined ? 1 : num(t as Scalar);
  if (isError(type)) return type;
  const dow = (Math.floor(s) + 6) % 7; // 0 = Sunday
  if (type === 1) return dow + 1;
  if (type === 2) return ((dow + 6) % 7) + 1;
  if (type === 3) return (dow + 6) % 7;
  return NUM();
} });
define("WEEKNUM", { scalar: true, minArgs: 1, maxArgs: 2, fn: ([a, t]) => {
  const s = dateArg(a as Scalar);
  if (isError(s)) return s;
  const type = t === undefined ? 1 : num(t as Scalar);
  if (isError(type)) return type;
  const { y } = serialToDate(s);
  const jan1 = dateToSerial(y, 1, 1);
  const startDow = type === 2 ? 1 : 0;
  const jan1Dow = (jan1 + 6) % 7;
  const offset = (jan1Dow - startDow + 7) % 7;
  return Math.floor((Math.floor(s) - jan1 + offset) / 7) + 1;
} });

function holidaysOf(v: Value | undefined, ctx: EvalContext): Set<number> {
  const out = new Set<number>();
  if (v === undefined) return out;
  for (const x of toArray(v, ctx).data.flat()) if (typeof x === "number") out.add(Math.floor(x));
  return out;
}
function weekendMask(v: Value | undefined, ctx: EvalContext): boolean[] {
  // index 0 = Monday … 6 = Sunday
  if (v === undefined) return [false, false, false, false, false, true, true];
  const s = toScalar(v, ctx);
  if (typeof s === "string" && /^[01]{7}$/.test(s)) return [...s].map((c) => c === "1");
  const map: Record<number, number[]> = { 1: [5, 6], 2: [6, 0], 3: [0, 1], 4: [1, 2], 5: [2, 3], 6: [3, 4], 7: [4, 5], 11: [6], 12: [0], 13: [1], 14: [2], 15: [3], 16: [4], 17: [5] };
  const days = map[Number(s)] ?? [5, 6];
  return Array.from({ length: 7 }, (_, i) => days.includes(i));
}
const isWorkday = (serial: number, wk: boolean[], hol: Set<number>) => !wk[(Math.floor(serial) + 5) % 7] && !hol.has(Math.floor(serial));

function networkdays(name: string, intl: boolean) {
  define(name, { minArgs: 2, maxArgs: intl ? 4 : 3, fn: (args, ctx) => {
    const a = dateArg(toScalar(args[0]!, ctx));
    const b = dateArg(toScalar(args[1]!, ctx));
    if (isError(a)) return a;
    if (isError(b)) return b;
    const wk = intl ? weekendMask(args[2], ctx) : weekendMask(undefined, ctx);
    const hol = holidaysOf(intl ? args[3] : args[2], ctx);
    const [lo, hi, sign] = a <= b ? [a, b, 1] : [b, a, -1];
    let n = 0;
    for (let d = Math.floor(lo); d <= Math.floor(hi); d++) if (isWorkday(d, wk, hol)) n++;
    return n * sign;
  } });
}
networkdays("NETWORKDAYS", false);
networkdays("NETWORKDAYS.INTL", true);
function workday(name: string, intl: boolean) {
  define(name, { minArgs: 2, maxArgs: intl ? 4 : 3, fn: (args, ctx) => {
    const a = dateArg(toScalar(args[0]!, ctx));
    const k = toNumber(toScalar(args[1]!, ctx));
    if (isError(a)) return a;
    if (isError(k)) return k;
    const wk = intl ? weekendMask(args[2], ctx) : weekendMask(undefined, ctx);
    if (wk.every(Boolean)) return VALUE();
    const hol = holidaysOf(intl ? args[3] : args[2], ctx);
    let d = Math.floor(a);
    let left = Math.trunc(k);
    const step = left >= 0 ? 1 : -1;
    while (left !== 0) {
      d += step;
      if (isWorkday(d, wk, hol)) left -= step;
    }
    return d;
  } });
}
workday("WORKDAY", false);
workday("WORKDAY.INTL", true);
define("YEARFRAC", { scalar: true, minArgs: 2, maxArgs: 3, fn: ([s, e, b]) => {
  const a = dateArg(s as Scalar);
  const c = dateArg(e as Scalar);
  if (isError(a)) return a;
  if (isError(c)) return c;
  const basis = b === undefined ? 0 : num(b as Scalar);
  if (isError(basis)) return basis;
  const [lo, hi] = a <= c ? [a, c] : [c, a];
  if (basis === 1) return (hi - lo) / 365.25;
  if (basis === 2) return (hi - lo) / 360;
  if (basis === 3) return (hi - lo) / 365;
  const x = serialToDate(lo);
  const y = serialToDate(hi);
  let d1 = x.d;
  let d2 = y.d;
  if (d1 === 31) d1 = 30;
  if (d2 === 31 && d1 >= 30) d2 = 30;
  return ((y.y - x.y) * 360 + (y.m - x.m) * 30 + (d2 - d1)) / 360;
} });

export { isArray, isRange };
