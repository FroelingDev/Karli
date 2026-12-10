import SSF from "ssf";
import { isError, type Scalar } from "./types.js";

/**
 * Number formats in the spreadsheet format language (`#,##0.00`, `0.0%`, `yyyy-mm-dd`,
 * `$#,##0.00;[Red]-$#,##0.00`, `@`…), via SheetJS SSF.
 */

export interface Shown {
  text: string;
  /** A colour from the pattern's section, such as `[Red]`. */
  color?: string;
}

const PATTERN_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#d93025",
  green: "#188038",
  blue: "#1a73e8",
  yellow: "#f9ab00",
  magenta: "#c5221f",
  cyan: "#12b5cb",
};

function sectionFor(pattern: string, n: number): string {
  // split on ; outside quotes
  const parts: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '"') q = !q;
    if (ch === "\\" && i + 1 < pattern.length) {
      cur += ch + pattern[++i];
      continue;
    }
    if (ch === ";" && !q) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  if (parts.length === 1) return parts[0]!;
  if (n > 0) return parts[0]!;
  if (n < 0) return parts[1]!;
  return parts[2] ?? parts[0]!;
}

function colorOf(section: string): string | undefined {
  const m = /\[(black|white|red|green|blue|yellow|magenta|cyan)\]/i.exec(section);
  return m ? PATTERN_COLORS[m[1]!.toLowerCase()] : undefined;
}

/** General: up to 11 significant characters, like other spreadsheets. */
export function formatGeneral(n: number): string {
  if (!Number.isFinite(n)) return "#NUM!";
  if (Number.isInteger(n) && Math.abs(n) < 1e11) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) {
    return n.toExponential(5).replace(/\.?0+e/, "E").replace("E+", "E+").replace(/e/, "E");
  }
  let s = n.toPrecision(10);
  if (s.includes("e")) s = Number(s).toString();
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s;
}

const cache = new Map<string, boolean>();

export function isValidPattern(pattern: string): boolean {
  const hit = cache.get(pattern);
  if (hit !== undefined) return hit;
  let ok = true;
  try {
    SSF.format(pattern, 1234.5);
    SSF.format(pattern, -1);
    SSF.format(pattern, 0);
  } catch {
    ok = false;
  }
  cache.set(pattern, ok);
  return ok;
}

export function formatValue(v: Scalar, pattern?: string): Shown {
  if (v === null) return { text: "" };
  if (isError(v)) return { text: v.error };
  if (typeof v === "boolean") return { text: v ? "TRUE" : "FALSE" };
  if (typeof v === "string") {
    if (pattern && pattern.includes("@") && pattern !== "@") {
      try {
        return { text: SSF.format(pattern, v) };
      } catch {
        return { text: v };
      }
    }
    return { text: v };
  }
  if (!pattern || pattern === "General" || pattern === "@") return { text: formatGeneral(v) };
  try {
    return { text: SSF.format(pattern, v), color: colorOf(sectionFor(pattern, v)) };
  } catch {
    return { text: formatGeneral(v) };
  }
}

export function isDateFormat(pattern: string | undefined): boolean {
  if (!pattern || pattern === "General") return false;
  try {
    return SSF.is_date(pattern);
  } catch {
    return false;
  }
}

/** Number formats offered in the toolbar menu: [label, pattern]. */
export const NUMBER_FORMAT_PRESETS: Array<{ id: string; label: string; pattern: string; sample: number }> = [
  { id: "general", label: "Automatic", pattern: "General", sample: 1000.12 },
  { id: "number", label: "Number", pattern: "#,##0.00", sample: 1000.12 },
  { id: "percent", label: "Percent", pattern: "0.00%", sample: 0.1012 },
  { id: "scientific", label: "Scientific", pattern: "0.00E+00", sample: 1000.12 },
  { id: "currency", label: "Currency", pattern: "$#,##0.00", sample: 1000.12 },
  { id: "accounting", label: "Accounting", pattern: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', sample: -1000.12 },
  { id: "financial", label: "Financial", pattern: "#,##0.00;(#,##0.00)", sample: -1000.12 },
  { id: "currency-rounded", label: "Currency rounded", pattern: "$#,##0", sample: 1000.12 },
  { id: "date", label: "Date", pattern: "m/d/yyyy", sample: 46096 },
  { id: "time", label: "Time", pattern: "h:mm:ss AM/PM", sample: 0.6042 },
  { id: "datetime", label: "Date time", pattern: "m/d/yyyy h:mm:ss", sample: 46096.6042 },
  { id: "duration", label: "Duration", pattern: "[h]:mm:ss", sample: 1.0625 },
  { id: "text", label: "Plain text", pattern: "@", sample: 1000.12 },
];

/** Adds or removes one decimal place from a pattern (toolbar .0 / .00 buttons). */
export function changeDecimals(pattern: string | undefined, delta: 1 | -1, sample: number): string {
  const base = !pattern || pattern === "General" ? generalAsFixed(sample) : pattern;
  return base
    .split(";")
    .map((sec) => {
      // Last run of digit placeholders outside quotes, e.g. "0.00" in "$#,##0.00".
      let q = false;
      let best: { at: number; len: number; dec: number } | null = null;
      for (let i = 0; i < sec.length; i++) {
        const ch = sec[i]!;
        if (ch === '"') q = !q;
        if (q || (ch !== "0" && ch !== "#")) continue;
        let j = i + 1;
        let dec = 0;
        if (sec[j] === ".") {
          j++;
          while (sec[j] === "0") {
            j++;
            dec++;
          }
        }
        best = { at: i, len: j - i, dec };
        i = j - 1;
      }
      if (!best) return sec;
      const want = Math.max(0, best.dec + delta);
      const digit = sec[best.at]!;
      const rep = want > 0 ? `${digit}.${"0".repeat(want)}` : digit;
      return sec.slice(0, best.at) + rep + sec.slice(best.at + best.len);
    })
    .join(";");
}

function generalAsFixed(n: number): string {
  const s = formatGeneral(n);
  const dot = s.indexOf(".");
  const dec = dot < 0 ? 0 : s.length - dot - 1;
  return dec > 0 ? `0.${"0".repeat(dec)}` : "0";
}
