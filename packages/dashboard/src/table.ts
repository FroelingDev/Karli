import type { Loaded, Row } from "./types.js";

/** Splits delimited text into records, honouring quotes, doubled quotes and newlines in quotes. */
export function splitDelimited(text: string, delimiter: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      row.push(field);
      out.push(row);
      row = [];
      field = "";
      i += ch === "\r" && src[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    i++;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    out.push(row);
  }
  return out;
}

/** The delimiter the header line has most of: comma, semicolon or tab. */
export function sniffDelimiter(text: string): string {
  const nl = text.search(/\r?\n/);
  const header = nl === -1 ? text : text.slice(0, nl);
  let best = ",";
  let bestCount = -1;
  for (const d of [",", ";", "\t"]) {
    const n = header.split(d).length - 1;
    if (n > bestCount) {
      best = d;
      bestCount = n;
    }
  }
  return best;
}

/** Unique, non-empty column names in order. */
function columnNames(header: string[]): string[] {
  const seen = new Map<string, number>();
  return header.map((raw, i) => {
    const base = raw.trim() || `column_${i + 1}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}_${n + 1}`;
  });
}

/** Delimited text → rows of text cells; an empty cell is null. */
export function delimitedToTable(text: string, delimiter?: string): { columns: string[]; rows: Row[] } {
  const records = splitDelimited(text, delimiter ?? sniffDelimiter(text)).filter(
    (r) => !(r.length === 1 && r[0] === ""),
  );
  if (records.length === 0) return { columns: [], rows: [] };
  const columns = columnNames(records[0]!);
  const rows = records.slice(1).map((rec) => {
    const row: Row = {};
    columns.forEach((c, i) => {
      const cell = rec[i];
      row[c] = cell === undefined || cell === "" ? null : cell;
    });
    return row;
  });
  // A column whose every filled cell is a plain number holds numbers. Codes with leading
  // zeros ("00123"), thousands separators and units stay text.
  for (const c of columns) {
    let any = false;
    const numeric = rows.every((r) => {
      const v = r[c];
      if (v === null) return true;
      any = true;
      return typeof v === "string" && PLAIN_NUMBER.test(v);
    });
    if (numeric && any) for (const r of rows) if (r[c] !== null) r[c] = Number(r[c]);
  }
  return { columns, rows };
}

const PLAIN_NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;

function isRowArray(v: unknown): v is Row[] {
  return Array.isArray(v) && v.length > 0 && v.every((r) => r !== null && typeof r === "object" && !Array.isArray(r));
}

/** Columns in the order the rows first name them. */
export function columnsOf(rows: Row[]): string[] {
  const seen = new Set<string>();
  for (const r of rows.slice(0, 500)) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

/** A cell as text: nested values become JSON text, as a reader would see them. */
function flatten(rows: Row[]): Row[] {
  return rows.map((r) => {
    let copy: Row | null = null;
    for (const [k, v] of Object.entries(r)) {
      if (v !== null && typeof v === "object") {
        copy ??= { ...r };
        copy[k] = JSON.stringify(v);
      }
    }
    return copy ?? r;
  });
}

/**
 * Parsed text of a file. Objects whose values are the cells — bare, or under `rows`, `data` or
 * `results` — are rows as they come; any other answer loads as it came, for a loader to reshape.
 */
export function parseFile(text: string, format: "csv" | "tsv" | "json" | "text"): Loaded {
  if (format === "text") return { status: "ok", data: text, columns: [] };
  if (format === "csv" || format === "tsv") {
    const t = delimitedToTable(text, format === "tsv" ? "\t" : undefined);
    return { status: "ok", data: t.rows, columns: t.columns };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { status: "error", data: [], columns: [], message: `This JSON can't be read: ${(e as Error).message}` };
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return { status: "ok", data: [], columns: [] };
    if (isRowArray(parsed)) {
      const rows = flatten(parsed);
      return { status: "ok", data: rows, columns: columnsOf(rows) };
    }
    return { status: "ok", data: parsed, columns: [] };
  }
  if (parsed !== null && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    for (const key of ["rows", "data", "results"]) {
      const inner = obj[key];
      if (Array.isArray(inner) && (inner.length === 0 || isRowArray(inner))) {
        const rows = flatten(inner as Row[]);
        const columns = Array.isArray(obj.columns) ? obj.columns.map(String) : columnsOf(rows);
        return { status: "ok", data: rows, columns, ...(obj.meta !== undefined ? { meta: obj.meta } : {}) };
      }
    }
  }
  return { status: "ok", data: parsed, columns: [] };
}

/** Rows → CSV, columns in the order given. */
export function toCsv(columns: string[], rows: Row[]): string {
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map(cell).join(",")];
  for (const r of rows) lines.push(columns.map((c) => cell(r[c])).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

/** Saved rows → a dataset: one row per document, its name as `id`, first 1,000 by id. */
export function savedToLoaded(docs: Record<string, Row> | undefined): Loaded {
  const ids = Object.keys(docs ?? {}).sort();
  const rows = ids.slice(0, 1000).map((id) => ({ id, ...(docs![id] ?? {}) }));
  const columns = rows.length ? ["id", ...columnsOf(rows).filter((c) => c !== "id")] : ["id"];
  return { status: "ok", data: rows, columns, ...(ids.length > 1000 ? { truncated: true } : {}) };
}
