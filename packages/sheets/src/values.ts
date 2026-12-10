/**
 * Typed input → stored value, and dates as serial numbers (days since 1899-12-30, noon = .5),
 * the way every spreadsheet keeps them.
 */

const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

export function dateToSerial(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY_MS);
}

export function serialToDate(serial: number): { y: number; m: number; d: number } {
  const t = new Date(EPOCH + Math.floor(serial) * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function timeToSerial(h: number, min: number, s: number): number {
  return (h * 3600 + min * 60 + s) / 86400;
}

export function serialToTime(serial: number): { h: number; min: number; s: number } {
  let secs = Math.round((serial - Math.floor(serial)) * 86400);
  if (secs >= 86400) secs = 0;
  return { h: Math.floor(secs / 3600), min: Math.floor((secs % 3600) / 60), s: secs % 60 };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function serialToIsoDate(serial: number): string {
  const { y, m, d } = serialToDate(serial);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

export function serialToIsoTime(serial: number): string {
  const { h, min, s } = serialToTime(serial);
  return `${pad(h)}:${pad(min)}:${pad(s)}`;
}

/** Today's serial in a time zone (UTC when none). */
export function nowSerial(timeZone: string | null, at: Date = new Date()): number {
  let ms = at.getTime();
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).formatToParts(at);
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
      ms = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    } catch {
      /* unknown zone: UTC */
    }
  }
  return (ms - EPOCH) / DAY_MS;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthIndex(word: string): number {
  const w = word.toLowerCase().slice(0, 3);
  return MONTHS.indexOf(w);
}

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 9999) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export interface ParsedDate {
  serial: number;
  hasDate: boolean;
  hasTime: boolean;
  /** Pattern that shows it as typed. */
  pattern: string;
}

function parseTimePart(s: string): { serial: number; pattern: string } | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/.exec(s.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const sec = m[3] ? Number(m[3]) : 0;
  const ap = m[4]?.toLowerCase();
  if (min > 59 || sec > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === "pm" && h !== 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
  } else if (h > 23) return null;
  const pattern = ap ? (m[3] ? "h:mm:ss AM/PM" : "h:mm AM/PM") : m[3] ? "hh:mm:ss" : "hh:mm";
  return { serial: timeToSerial(h, min, sec), pattern };
}

function parseDatePart(s: string, thisYear: number): { serial: number; pattern: string } | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return validDate(y, mo, d) ? { serial: dateToSerial(y, mo, d), pattern: "yyyy-mm-dd" } : null;
  }
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(t);
  if (m) {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    let y = m[3] ? Number(m[3]) : thisYear;
    if (m[3] && m[3].length === 2) y += y < 30 ? 2000 : 1900;
    return validDate(y, mo, d) ? { serial: dateToSerial(y, mo, d), pattern: "m/d/yyyy" } : null;
  }
  // "Mar 15, 2026", "March 15 2026", "Mar 15", "15 Mar 2026"
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(t);
  if (m && monthIndex(m[1]!) >= 0) {
    const mo = monthIndex(m[1]!) + 1;
    const d = Number(m[2]);
    const y = m[3] ? Number(m[3]) : thisYear;
    return validDate(y, mo, d) ? { serial: dateToSerial(y, mo, d), pattern: "mmm d, yyyy" } : null;
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(t);
  if (m && monthIndex(m[2]!) >= 0) {
    const mo = monthIndex(m[2]!) + 1;
    const d = Number(m[1]);
    const y = Number(m[3]);
    return validDate(y, mo, d) ? { serial: dateToSerial(y, mo, d), pattern: "d mmm yyyy" } : null;
  }
  return null;
}

/** Reads a date, a time or both as typed: `2026-03-15`, `3/15/2026`, `Mar 15, 2026`, `2:30 PM`, `3/15/2026 2:30 PM`. */
export function parseDateTime(s: string, thisYear = new Date().getUTCFullYear()): ParsedDate | null {
  const t = s.trim();
  const time = parseTimePart(t);
  if (time) return { serial: time.serial, hasDate: false, hasTime: true, pattern: time.pattern };
  const date = parseDatePart(t, thisYear);
  if (date) return { serial: date.serial, hasDate: true, hasTime: false, pattern: date.pattern };
  // date + time: split on "T" or the last space before a time
  const iso = /^(\d{4}-\d{1,2}-\d{1,2})[T ](\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (iso) {
    const d = parseDatePart(iso[1]!, thisYear);
    const tm = parseTimePart(iso[2]!);
    if (d && tm) return { serial: d.serial + tm.serial, hasDate: true, hasTime: true, pattern: "yyyy-mm-dd hh:mm:ss" };
  }
  const sp = /^(.*\S)\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp][Mm])?)$/.exec(t);
  if (sp) {
    const d = parseDatePart(sp[1]!, thisYear);
    const tm = parseTimePart(sp[2]!);
    if (d && tm) {
      const tp = tm.pattern.includes("AM/PM") ? "h:mm AM/PM" : "hh:mm";
      return { serial: d.serial + tm.serial, hasDate: true, hasTime: true, pattern: `${d.pattern} ${tp}` };
    }
  }
  return null;
}

export interface TypedValue {
  /** null clears the cell. */
  value: number | string | boolean | null;
  formula?: string;
  /** A number format that the typing implies (`50%`, `$12.50`, a date). */
  pattern?: string;
}

const CURRENCIES: Record<string, string> = { $: "$", "€": "€", "£": "£", "¥": "¥" };

/**
 * Reads a string as if typed in a cell. `currentPattern` is the cell's number format: in a cell
 * that shows percents, `7` is 7%.
 */
export function parseTyped(input: string, currentPattern?: string): TypedValue {
  const raw = input;
  if (raw === "") return { value: null };
  if (raw.startsWith("'")) return { value: raw.slice(1) };
  const t = raw.trim();
  if (t.startsWith("=") && t.length > 1) return { value: null, formula: t };
  const upper = t.toUpperCase();
  if (upper === "TRUE") return { value: true };
  if (upper === "FALSE") return { value: false };

  // Numbers, with optional sign, currency, thousands commas, percent.
  const m = /^([+-])?\s*([$€£¥])?\s*([+-])?(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*(%)?$/.exec(t);
  if (m && (m[4] !== undefined || m[5] !== undefined)) {
    const sign = m[1] === "-" || m[3] === "-" ? -1 : 1;
    const intPart = (m[4] ?? "0").replace(/,/g, "");
    let n = sign * Number(intPart + (m[5] ?? ""));
    const decimals = m[5] ? m[5].length - 1 : 0;
    if (m[6]) {
      n /= 100;
      return { value: n, pattern: decimals > 0 ? `0.${"0".repeat(decimals)}%` : "0%" };
    }
    if (m[2]) {
      const sym = CURRENCIES[m[2]]!;
      return { value: n, pattern: `${sym}#,##0.00` };
    }
    if (m[4]?.includes(",")) {
      return { value: n, pattern: decimals > 0 ? `#,##0.${"0".repeat(decimals)}` : "#,##0" };
    }
    if (currentPattern && /%/.test(stripQuoted(currentPattern)) && !/^0*$/.test(String(n))) {
      return { value: n / 100 };
    }
    return { value: n };
  }
  // Scientific
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(t)) return { value: Number(t) };

  const dt = parseDateTime(t);
  if (dt) {
    const keep = currentPattern && isDatePattern(currentPattern);
    return { value: dt.serial, pattern: keep ? undefined : dt.pattern };
  }
  return { value: raw };
}

function stripQuoted(p: string): string {
  return p.replace(/"[^"]*"/g, "").replace(/\\./g, "");
}

export function isDatePattern(pattern: string): boolean {
  const p = stripQuoted(pattern).replace(/\[[^\]]*\]/g, "");
  return /[ymdhs]/i.test(p) && !/^[#0.,%\s]*$/.test(p) && !/E[+-]/i.test(p);
}

export function patternHasDate(pattern: string): boolean {
  const p = stripQuoted(pattern).replace(/\[[^\]]*\]/g, "");
  return /[yd]/i.test(p) || (/m/i.test(p) && !/[hs]/i.test(p));
}

export function patternHasTime(pattern: string): boolean {
  const p = stripQuoted(pattern).replace(/\[[^\]]*\]/g, "");
  return /[hs]/i.test(p) || /AM\/PM/i.test(p);
}
