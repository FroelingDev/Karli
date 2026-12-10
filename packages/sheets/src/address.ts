/**
 * A1-style addresses. Rows and columns are 0-based internally; addresses are 1-based text.
 */

export interface CellAddr {
  row: number;
  col: number;
}

/** A rectangle of cells, inclusive on both ends. */
export interface Rect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

export function colToLetters(col: number): string {
  let n = col + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function lettersToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

export function addrToA1(row: number, col: number): string {
  return `${colToLetters(col)}${row + 1}`;
}

export function rectToA1(r: Rect): string {
  const a = addrToA1(r.r1, r.c1);
  if (r.r1 === r.r2 && r.c1 === r.c2) return a;
  return `${a}:${addrToA1(r.r2, r.c2)}`;
}

const CELL_RE = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/;

export function parseCell(text: string): CellAddr | null {
  const m = CELL_RE.exec(text.trim());
  if (!m) return null;
  const col = lettersToCol(m[1]!);
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { row, col };
}

/** `A1:C4` or `B2` → rect. Ranges must name both corners (no whole columns). */
export function parseRange(text: string): Rect | null {
  const parts = text.trim().split(":");
  if (parts.length === 1) {
    const a = parseCell(parts[0]!);
    return a ? { r1: a.row, c1: a.col, r2: a.row, c2: a.col } : null;
  }
  if (parts.length !== 2) return null;
  const a = parseCell(parts[0]!);
  const b = parseCell(parts[1]!);
  if (!a || !b) return null;
  return normalizeRect({ r1: a.row, c1: a.col, r2: b.row, c2: b.col });
}

/** `3:4` or `3` → 0-based [start, end]. */
export function parseRows(text: string): [number, number] | null {
  const parts = text.trim().split(":");
  if (parts.length > 2) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p.trim()) ? Number(p) - 1 : NaN));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const a = nums[0]!;
  const b = nums[1] ?? a;
  return a <= b ? [a, b] : [b, a];
}

/** `B:C` or `B` → 0-based [start, end]. */
export function parseCols(text: string): [number, number] | null {
  const parts = text.trim().split(":");
  if (parts.length > 2) return null;
  const nums = parts.map((p) => (/^[A-Za-z]{1,3}$/.test(p.trim()) ? lettersToCol(p.trim()) : NaN));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const a = nums[0]!;
  const b = nums[1] ?? a;
  return a <= b ? [a, b] : [b, a];
}

export function rowsToA1(a: number, b: number): string {
  return a === b ? `${a + 1}` : `${a + 1}:${b + 1}`;
}

export function colsToA1(a: number, b: number): string {
  return a === b ? colToLetters(a) : `${colToLetters(a)}:${colToLetters(b)}`;
}

export function normalizeRect(r: Rect): Rect {
  return {
    r1: Math.min(r.r1, r.r2),
    c1: Math.min(r.c1, r.c2),
    r2: Math.max(r.r1, r.r2),
    c2: Math.max(r.c1, r.c2),
  };
}

export function rectContains(r: Rect, row: number, col: number): boolean {
  return row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
}

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function parseKey(key: string): CellAddr {
  const i = key.indexOf(":");
  return { row: Number(key.slice(0, i)), col: Number(key.slice(i + 1)) };
}

/** Quotes a sheet name for a formula when it needs it: `'My sheet'!A1`. */
export function quoteSheetName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseCell(name) ? name : `'${name.replace(/'/g, "''")}'`;
}
