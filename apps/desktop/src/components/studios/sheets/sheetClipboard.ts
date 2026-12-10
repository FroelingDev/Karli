import { addrToA1, cellKey, formatValue, isError, type Calc, type CellRecord, type Rect, type SheetData } from "@karli/sheets";
import { fillHex, fontHex } from "./sheetColors";
import { fontPx } from "./sheetLayout";

/** What the page copied last: full cell records, matched back by the plain text. */
export interface SheetCopy {
  text: string;
  sheetName: string;
  rect: Rect;
  records: Array<Array<CellRecord | null>>;
  cut: boolean;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function tsvField(s: string): string {
  return /[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Copies a range as TSV, a styled HTML table, and the page's own records. */
export function copyRange(sheet: SheetData, si: number, calc: Calc, rect: Rect, cut: boolean): { copy: SheetCopy; html: string } {
  const lines: string[] = [];
  const records: Array<Array<CellRecord | null>> = [];
  let html = `<table style="border-collapse:collapse">`;
  for (let r = rect.r1; r <= rect.r2; r++) {
    const fields: string[] = [];
    const recRow: Array<CellRecord | null> = [];
    html += "<tr>";
    for (let c = rect.c1; c <= rect.c2; c++) {
      const rec = sheet.cells[cellKey(r, c)];
      recRow.push(rec ? structuredClone(rec) : null);
      const v = calc.value(si, r, c);
      const text = v === null ? "" : isError(v) ? v.error : formatValue(v, calc.effectivePattern(si, r, c)).text;
      fields.push(tsvField(text));
      const s = rec?.s;
      const style: string[] = ["border:1px solid #ccc", "padding:2px 6px"];
      if (s?.font?.bold) style.push("font-weight:bold");
      if (s?.font?.italic) style.push("font-style:italic");
      const deco = [s?.font?.underline && s.font.underline !== "none" ? "underline" : "", s?.font?.strikethrough ? "line-through" : ""].filter(Boolean).join(" ");
      if (deco) style.push(`text-decoration:${deco}`);
      if (s?.font?.size) style.push(`font-size:${s.font.size}pt`);
      const color = fontHex(s?.font?.color, false);
      if (color) style.push(`color:${color}`);
      const bg = fillHex(s?.fillColor, false);
      if (bg) style.push(`background:${bg}`);
      if (s?.alignment?.horizontal && s.alignment.horizontal !== "general") style.push(`text-align:${s.alignment.horizontal}`);
      html += `<td style="${style.join(";")}">${escapeHtml(text)}</td>`;
    }
    html += "</tr>";
    lines.push(fields.join("\t"));
    records.push(recRow);
  }
  html += "</table>";
  return { copy: { text: lines.join("\n"), sheetName: sheet.name, rect, records, cut }, html };
}

/** Parses TSV (quoted fields allowed) into rows of strings. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === "\t") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

/** Parses CSV (RFC 4180, with `,` or `;` guessed) into rows of strings. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const first = src.split("\n", 1)[0] ?? "";
  const delim = first.includes("\t") ? "\t" : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  const w = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(w - r.length).fill("")]);
}

/** Reads the first table of pasted HTML (Excel, Google Sheets, Docs). */
export function parseHtmlTable(html: string): string[][] | null {
  if (!/<table/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return null;
  const grid: string[][] = [];
  const taken = new Set<string>();
  Array.from(table.rows).forEach((tr, r) => {
    let c = 0;
    grid[r] ??= [];
    for (const td of Array.from(tr.cells)) {
      while (taken.has(`${r}:${c}`)) c++;
      const text = (td.innerText || td.textContent || "").replace(/ /g, " ").trim();
      const rs = Math.max(1, td.rowSpan || 1);
      const cs = Math.max(1, td.colSpan || 1);
      for (let i = 0; i < rs; i++)
        for (let j = 0; j < cs; j++) {
          taken.add(`${r + i}:${c + j}`);
          grid[r + i] ??= [];
          grid[r + i]![c + j] = i === 0 && j === 0 ? text : "";
        }
      c += cs;
    }
  });
  const w = Math.max(0, ...grid.map((r) => r?.length ?? 0));
  return grid.map((r) => Array.from({ length: w }, (_, i) => r?.[i] ?? ""));
}

/** CSV of a sheet's filled area. */
export function sheetToCsv(sheet: SheetData, si: number, calc: Calc): string {
  let r2 = -1;
  let c2 = -1;
  for (const key of Object.keys(sheet.cells)) {
    const [r, c] = key.split(":").map(Number) as [number, number];
    r2 = Math.max(r2, r);
    c2 = Math.max(c2, c);
  }
  const lines: string[] = [];
  for (let r = 0; r <= r2; r++) {
    const fields: string[] = [];
    for (let c = 0; c <= c2; c++) {
      const v = calc.value(si, r, c);
      const text = v === null ? "" : isError(v) ? v.error : formatValue(v, calc.effectivePattern(si, r, c)).text;
      fields.push(/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    }
    lines.push(fields.join(","));
  }
  return lines.join("\r\n");
}

export function rectLabel(rect: Rect): string {
  const a = addrToA1(rect.r1, rect.c1);
  return rect.r1 === rect.r2 && rect.c1 === rect.c2 ? a : `${a}:${addrToA1(rect.r2, rect.c2)}`;
}

export { fontPx };
