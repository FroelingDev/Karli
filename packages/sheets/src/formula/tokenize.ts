import { lettersToCol, MAX_COLS, MAX_ROWS } from "../address.js";

/**
 * Formula tokens. References keep their parts so they can be shifted when rows and columns
 * move, and every token keeps its source text so a formula can be written back unchanged
 * apart from the references that moved.
 */

export interface RefPart {
  /** 0-based; undefined for a whole-column / whole-row side. */
  row?: number;
  col?: number;
  rowAbs: boolean;
  colAbs: boolean;
}

export interface RefToken {
  type: "ref";
  text: string;
  sheet?: string;
  /** Unquoted sheet text was quoted in the source. */
  start: RefPart;
  /** Missing for a single cell. */
  end?: RefPart;
  /** The reference was already `#REF!`-ed. */
}

export type Token =
  | { type: "number"; text: string; value: number }
  | { type: "string"; text: string; value: string }
  | { type: "bool"; text: string; value: boolean }
  | { type: "error"; text: string; value: string }
  | RefToken
  | { type: "name"; text: string; value: string }
  | { type: "func"; text: string; value: string }
  | { type: "op"; text: string; value: string }
  | { type: "paren"; text: "(" | ")" }
  | { type: "brace"; text: "{" | "}" }
  | { type: "sep"; text: "," | ";" }
  | { type: "ws"; text: string };

const ERRORS = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#ERROR!", "#SPILL!", "#CALC!"];

export class FormulaSyntaxError extends Error {}

function readSheetPrefix(src: string, i: number): { sheet: string; next: number } | null {
  // 'My sheet'!  or  Name!
  if (src[i] === "'") {
    let j = i + 1;
    let name = "";
    while (j < src.length) {
      if (src[j] === "'") {
        if (src[j + 1] === "'") {
          name += "'";
          j += 2;
          continue;
        }
        break;
      }
      name += src[j];
      j++;
    }
    if (src[j] !== "'" || src[j + 1] !== "!") return null;
    return { sheet: name, next: j + 2 };
  }
  const m = /^([A-Za-z_À-￿][A-Za-z0-9_.À-￿]*)!/.exec(src.slice(i));
  if (!m) return null;
  return { sheet: m[1]!, next: i + m[0].length };
}

const CELL_PART = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})/;
const COL_PART = /^(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(.!])/;
const ROW_PART = /^(\$?)(\d{1,7})(?![0-9.])/;

function cellPart(s: string): { part: RefPart; len: number } | null {
  const m = CELL_PART.exec(s);
  if (!m) return null;
  // A cell must not run into more name characters (e.g. "LOG10" is a function name when followed by "(").
  const after = s[m[0].length];
  if (after !== undefined && /[A-Za-z0-9_(]/.test(after)) return null;
  const col = lettersToCol(m[2]!);
  const row = Number(m[4]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { part: { col, row, colAbs: m[1] === "$", rowAbs: m[3] === "$" }, len: m[0].length };
}

/** Reads a reference at `s` (after any sheet prefix): A1, A1:B2, A:B, 2:3, A2:A, A2:2. */
function readRef(s: string): { start: RefPart; end?: RefPart; len: number } | null {
  const a = cellPart(s);
  if (a) {
    if (s[a.len] === ":") {
      const rest = s.slice(a.len + 1);
      const b = cellPart(rest);
      if (b) return { start: a.part, end: b.part, len: a.len + 1 + b.len };
      // open-ended: A2:A  (to the last row) or A2:2 (to the last column)
      const c = COL_PART.exec(rest);
      if (c) {
        const col = lettersToCol(c[2]!);
        return { start: a.part, end: { col, colAbs: c[1] === "$", rowAbs: false }, len: a.len + 1 + c[0].length };
      }
      const r = ROW_PART.exec(rest);
      if (r) {
        const row = Number(r[2]) - 1;
        return { start: a.part, end: { row, rowAbs: r[1] === "$", colAbs: false }, len: a.len + 1 + r[0].length };
      }
    }
    return { start: a.part, len: a.len };
  }
  // whole columns A:B
  const c1 = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(])/.exec(s);
  if (c1) {
    const x = lettersToCol(c1[2]!);
    const y = lettersToCol(c1[4]!);
    if (x >= 0 && y >= 0) {
      return {
        start: { col: x, colAbs: c1[1] === "$", rowAbs: false },
        end: { col: y, colAbs: c1[3] === "$", rowAbs: false },
        len: c1[0].length,
      };
    }
  }
  // whole rows 2:3
  const r1 = /^(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![0-9.])/.exec(s);
  if (r1) {
    return {
      start: { row: Number(r1[2]) - 1, rowAbs: r1[1] === "$", colAbs: false },
      end: { row: Number(r1[4]) - 1, rowAbs: r1[3] === "$", colAbs: false },
      len: r1[0].length,
    };
  }
  return null;
}

export function tokenize(formula: string): Token[] {
  const src = formula.startsWith("=") ? formula.slice(1) : formula;
  const out: Token[] = [];
  let i = 0;
  const prevSignificant = () => {
    for (let k = out.length - 1; k >= 0; k--) if (out[k]!.type !== "ws") return out[k]!;
    return undefined;
  };
  while (i < src.length) {
    const ch = src[i]!;
    const rest = src.slice(i);
    if (/\s/.test(ch)) {
      const m = /^\s+/.exec(rest)!;
      out.push({ type: "ws", text: m[0] });
      i += m[0].length;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let v = "";
      for (;;) {
        if (j >= src.length) throw new FormulaSyntaxError("Unclosed text");
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            v += '"';
            j += 2;
            continue;
          }
          break;
        }
        v += src[j];
        j++;
      }
      out.push({ type: "string", text: src.slice(i, j + 1), value: v });
      i = j + 1;
      continue;
    }
    if (ch === "#") {
      const e = ERRORS.find((x) => rest.toUpperCase().startsWith(x));
      if (e) {
        out.push({ type: "error", text: rest.slice(0, e.length), value: e });
        i += e.length;
        continue;
      }
      throw new FormulaSyntaxError(`Unknown error value at ${i}`);
    }
    // Sheet-qualified reference
    if (ch === "'" || /[A-Za-z_À-￿]/.test(ch)) {
      const pre = readSheetPrefix(src, i);
      if (pre) {
        const r = readRef(src.slice(pre.next));
        if (r) {
          const text = src.slice(i, pre.next + r.len);
          out.push({ type: "ref", text, sheet: pre.sheet, start: r.start, end: r.end });
          i = pre.next + r.len;
          continue;
        }
        // Sheet!#REF!
        if (src.slice(pre.next).toUpperCase().startsWith("#REF!")) {
          const text = src.slice(i, pre.next + 5);
          out.push({ type: "error", text, value: "#REF!" });
          i = pre.next + 5;
          continue;
        }
        if (ch === "'") throw new FormulaSyntaxError("Bad sheet reference");
      }
    }
    // Plain references (cells, open ranges, whole columns/rows). Rows-only "2:3" only when the
    // previous token can't end a value (so "1:2" after an operator is a row range).
    if (/[$A-Za-z0-9]/.test(ch)) {
      const prev = prevSignificant();
      const canStartValue =
        !prev || prev.type === "op" || prev.type === "sep" || (prev.type === "paren" && prev.text === "(") || prev.type === "func";
      if (canStartValue || prev?.type === "ws") {
        const r = readRef(rest);
        if (r && !(/^\d/.test(rest) && !r.end)) {
          out.push({ type: "ref", text: rest.slice(0, r.len), start: r.start, end: r.end });
          i += r.len;
          continue;
        }
      }
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest);
      if (m) {
        out.push({ type: "number", text: m[0], value: Number(m[0]) });
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z_À-￿]/.test(ch)) {
      const m = /^[A-Za-z_À-￿][A-Za-z0-9_.À-￿]*/.exec(rest)!;
      const word = m[0];
      let j = i + word.length;
      while (src[j] === " ") j++;
      if (src[j] === "(") {
        out.push({ type: "func", text: word, value: word.toUpperCase() });
        i += word.length;
        continue;
      }
      const up = word.toUpperCase();
      if (up === "TRUE" || up === "FALSE") {
        out.push({ type: "bool", text: word, value: up === "TRUE" });
      } else {
        out.push({ type: "name", text: word, value: word });
      }
      i += word.length;
      continue;
    }
    const two = rest.slice(0, 2);
    if (two === "<=" || two === ">=" || two === "<>") {
      out.push({ type: "op", text: two, value: two });
      i += 2;
      continue;
    }
    if ("+-*/^&=<>%:".includes(ch)) {
      out.push({ type: "op", text: ch, value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      out.push({ type: "paren", text: ch });
      i++;
      continue;
    }
    if (ch === "{" || ch === "}") {
      out.push({ type: "brace", text: ch });
      i++;
      continue;
    }
    if (ch === "," || ch === ";") {
      out.push({ type: "sep", text: ch });
      i++;
      continue;
    }
    throw new FormulaSyntaxError(`Unexpected "${ch}"`);
  }
  return out;
}

/** Writes tokens back as a formula (with its `=`). */
export function untokenize(tokens: Token[]): string {
  return "=" + tokens.map((t) => t.text).join("");
}
