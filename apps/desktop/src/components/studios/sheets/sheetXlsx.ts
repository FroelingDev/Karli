import {
  addrToA1,
  blankSheet,
  blankWorkbook,
  cellKey,
  colToLetters,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  isError,
  parseCell,
  parseKey,
  type Calc,
  type CellFormat,
  type CellRecord,
  type SheetData,
  type Workbook,
} from "@karli/sheets";
import { fillHex, fontHex } from "./sheetColors";

/**
 * Writes a workbook as an .xlsx file. It keeps values, formulas (with what they came to, so
 * Excel shows them before recalculating), fonts, fills, borders, alignment, number formats,
 * column widths, row heights, merges and frozen panes. The zip is stored (no compression),
 * so no library is needed.
 */
export async function workbookToXlsx(wb: Workbook, calc: Calc): Promise<Uint8Array> {
  const styles = new StyleTable();
  const shared = new SharedStrings();
  const files: Array<[string, string]> = [];
  const visible = wb.sheets;

  visible.forEach((sheet, si) => files.push([`xl/worksheets/sheet${si + 1}.xml`, sheetXml(sheet, si, calc, styles, shared)]));

  const definedNames = (wb.namedRanges ?? []).map((n) => `<definedName name="${esc(n.name)}">${esc(n.range)}</definedName>`).join("");
  files.push(
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${visible
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${visible
        .map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`)
        .join("")}</sheets>${definedNames ? `<definedNames>${definedNames}</definedNames>` : ""}<calcPr fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${visible
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${visible.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${visible.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", styles.xml()],
    ["xl/sharedStrings.xml", shared.xml()],
  );
  return storeZip(files.map(([name, text]) => [name, new TextEncoder().encode(text)]));
}

/* ------------------------------------------------------------------ sheet */

function sheetXml(sheet: SheetData, si: number, calc: Calc, styles: StyleTable, shared: SharedStrings): string {
  const byRow = new Map<number, number[]>();
  for (const key of Object.keys(sheet.cells)) {
    const { row, col } = parseKey(key);
    const list = byRow.get(row);
    if (list) list.push(col);
    else byRow.set(row, [col]);
  }
  for (const k of Object.keys(sheet.rowHeights ?? {})) if (!byRow.has(Number(k))) byRow.set(Number(k), []);
  const rows = [...byRow.keys()].sort((a, b) => a - b);
  let maxR = 0;
  let maxC = 0;
  const rowXml = rows.map((r) => {
    const cols = byRow.get(r)!.sort((a, b) => a - b);
    maxR = Math.max(maxR, r);
    const h = sheet.rowHeights?.[String(r)];
    const cells = cols
      .map((c) => {
        maxC = Math.max(maxC, c);
        const rec = sheet.cells[`${r}:${c}`]!;
        const ref = addrToA1(r, c);
        const s = rec.s ? styles.id(rec.s) : 0;
        const sAttr = s ? ` s="${s}"` : "";
        const v = calc.value(si, r, c);
        if (rec.f) {
          const f = `<f>${esc(rec.f.slice(1))}</f>`;
          if (typeof v === "number") return `<c r="${ref}"${sAttr}>${f}<v>${v}</v></c>`;
          if (typeof v === "boolean") return `<c r="${ref}"${sAttr} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
          if (typeof v === "string") return `<c r="${ref}"${sAttr} t="str">${f}<v>${esc(v)}</v></c>`;
          if (isError(v)) return `<c r="${ref}"${sAttr} t="e">${f}<v>${esc(v.error)}</v></c>`;
          return `<c r="${ref}"${sAttr}>${f}</c>`;
        }
        if (typeof v === "number") return `<c r="${ref}"${sAttr}><v>${v}</v></c>`;
        if (typeof v === "boolean") return `<c r="${ref}"${sAttr} t="b"><v>${v ? 1 : 0}</v></c>`;
        if (typeof v === "string" && v !== "") return `<c r="${ref}"${sAttr} t="s"><v>${shared.id(v)}</v></c>`;
        return sAttr ? `<c r="${ref}"${sAttr}/>` : "";
      })
      .join("");
    return `<row r="${r + 1}"${h ? ` ht="${(h * 0.75).toFixed(2)}" customHeight="1"` : ""}>${cells}</row>`;
  });

  const widths = Object.entries(sheet.colWidths ?? {})
    .map(([c, w]) => [Number(c), w] as const)
    .sort((a, b) => a[0] - b[0]);
  const colsXml = widths.length
    ? `<cols>${widths.map(([c, w]) => `<col min="${c + 1}" max="${c + 1}" width="${(Math.max(0, w - 5) / 7).toFixed(2)}" customWidth="1"/>`).join("")}</cols>`
    : "";

  const fr = sheet.frozenRows ?? 0;
  const fc = sheet.frozenCols ?? 0;
  let pane = "";
  if (fr || fc) {
    const topLeft = addrToA1(fr, fc);
    const which = fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight";
    pane = `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${topLeft}" activePane="${which}" state="frozen"/>`;
  }
  const view = `<sheetViews><sheetView workbookViewId="0"${sheet.gridlinesHidden ? ' showGridLines="0"' : ""}>${pane}</sheetView></sheetViews>`;
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${esc(m)}"/>`).join("")}</mergeCells>` : "";
  const dim = `<dimension ref="A1:${colToLetters(maxC)}${maxR + 1}"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${dim}${view}<sheetFormatPr defaultRowHeight="21"/>${colsXml}<sheetData>${rowXml.join("")}</sheetData>${merges}</worksheet>`;
}

/* ----------------------------------------------------------------- styles */

class StyleTable {
  private fonts = ['<font><sz val="10"/><name val="Arial"/></font>'];
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  private numFmts: string[] = [];
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private cache = new Map<string, number>();

  id(s: CellFormat): number {
    const key = JSON.stringify(s);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const font = s.font;
    const color = fontHex(font?.color, false);
    const fontXml = `<font>${font?.bold ? "<b/>" : ""}${font?.italic ? "<i/>" : ""}${font?.strikethrough ? "<strike/>" : ""}${
      font?.underline && font.underline !== "none" ? `<u${font.underline === "double" ? ' val="double"' : ""}/>` : ""
    }<sz val="${font?.size ?? 10}"/>${color ? `<color rgb="FF${color.replace("#", "").toUpperCase()}"/>` : ""}<name val="Arial"/></font>`;
    const fontId = indexOf(this.fonts, fontXml);
    const fill = fillHex(s.fillColor, false);
    const fillId = fill ? indexOf(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill.replace("#", "").toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (name: string, b: NonNullable<CellFormat["border"]>["top"]) => {
      if (!b || b.kind === "none") return `<${name}/>`;
      const style = b.style === "thin" ? "thin" : b.style === "medium" ? "medium" : b.style === "thick" ? "thick" : b.style === "dashed" ? "dashed" : b.style === "dotted" ? "dotted" : "double";
      const c = fontHex(b.color, false) ?? "#000000";
      return `<${name} style="${style}"><color rgb="FF${c.replace("#", "").toUpperCase()}"/></${name}>`;
    };
    const borderId = s.border ? indexOf(this.borders, `<border>${side("left", s.border.left)}${side("right", s.border.right)}${side("top", s.border.top)}${side("bottom", s.border.bottom)}<diagonal/></border>`) : 0;
    let numFmtId = 0;
    const pattern = s.numberFormat?.pattern;
    if (pattern && pattern !== "General") {
      const builtIn: Record<string, number> = { "0": 1, "0.00": 2, "#,##0": 3, "#,##0.00": 4, "0%": 9, "0.00%": 10, "0.00E+00": 11, "@": 49 };
      numFmtId = builtIn[pattern] ?? 164 + indexOf(this.numFmts, pattern);
    }
    const a = s.alignment;
    const h = a?.horizontal && a.horizontal !== "general" ? ` horizontal="${a.horizontal}"` : "";
    const v = a?.vertical ? ` vertical="${a.vertical}"` : ' vertical="bottom"';
    const wrap = a?.wrap === "wrap" ? ' wrapText="1"' : "";
    const align = h || wrap || a?.vertical ? `<alignment${h}${v}${wrap}/>` : "";
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${align ? ' applyAlignment="1">' + align + "</xf>" : "/>"}`;
    const id = indexOf(this.xfs, xf);
    this.cache.set(key, id);
    return id;
  }

  xml(): string {
    const numFmts = this.numFmts.length ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((p, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(p)}"/>`).join("")}</numFmts>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts><fills count="${this.fills.length}">${this.fills.join("")}</fills><borders count="${this.borders.length}">${this.borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

class SharedStrings {
  private list: string[] = [];
  private map = new Map<string, number>();
  id(s: string): number {
    let i = this.map.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.map.set(s, i);
    }
    return i;
  }
  xml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.list.length}" uniqueCount="${this.list.length}">${this.list
      .map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`)
      .join("")}</sst>`;
  }
}

function indexOf(list: string[], item: string): number {
  const i = list.indexOf(item);
  if (i >= 0) return i;
  list.push(item);
  return list.length - 1;
}

function esc(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* -------------------------------------------------------------------- zip */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip archive with every entry stored as is. */
export function storeZip(entries: Array<[string, Uint8Array]>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local, data);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let p = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

/* ----------------------------------------------------------- .xlsx import */

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writeDone = writer.write(new Uint8Array(data)).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await writeDone;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Reads a ZIP archive (supports stored method 0 and deflated method 8). */
export async function readZip(raw: ArrayBuffer | Uint8Array): Promise<Map<string, Uint8Array>> {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the tail
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a valid .xlsx (ZIP) archive.");

  const entryCount = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const files = new Map<string, Uint8Array>();

  let pos = cdOffset;
  for (let i = 0; i < entryCount && pos + 46 <= bytes.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/") || localOffset + 30 > bytes.length) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      files.set(name, new Uint8Array(slice));
    } else if (method === 8) {
      files.set(name, await inflateRaw(slice));
    }
  }
  return files;
}

function unescXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, "&");
}

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z0-9:_-]+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) out[m[1]!] = unescXml(m[2]!);
  return out;
}

const BUILTIN_NUMFMTS: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  14: "yyyy-mm-dd",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-mm-dd h:mm",
  49: "@",
};

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml)) !== null) {
    let text = "";
    let tm: RegExpExecArray | null;
    tRe.lastIndex = 0;
    while ((tm = tRe.exec(m[1]!)) !== null) text += unescXml(tm[1]!);
    out.push(text);
  }
  return out;
}

function normalizeArgb(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.replace(/^#/, "").trim();
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return `#${clean.slice(2).toLowerCase()}`;
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toLowerCase()}`;
  return undefined;
}

function parseStyles(xml: string | undefined): CellFormat[] {
  if (!xml) return [];
  const numFmts = new Map<number, string>(Object.entries(BUILTIN_NUMFMTS).map(([k, v]) => [Number(k), v]));
  for (const m of xml.matchAll(/<numFmt\b([^>]*)\/>/g)) {
    const a = attrsOf(m[1]!);
    if (a.numFmtId && a.formatCode) numFmts.set(Number(a.numFmtId), a.formatCode);
  }

  const fonts: Array<NonNullable<CellFormat["font"]>> = [];
  const fontsBlock = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(xml)?.[1] ?? "";
  for (const m of fontsBlock.matchAll(/<font\b[^>]*>([\s\S]*?)<\/font>/g)) {
    const inner = m[1]!;
    const f: NonNullable<CellFormat["font"]> = {};
    if (/<b(?:\s+val="[^0][^"]*"|\s*\/)?>/.test(inner)) f.bold = true;
    if (/<i(?:\s+val="[^0][^"]*"|\s*\/)?>/.test(inner)) f.italic = true;
    if (/<strike\b/.test(inner)) f.strikethrough = true;
    if (/<u\b[^>]*val="double"/.test(inner)) f.underline = "double";
    else if (/<u(?:\s|\/|>)/.test(inner)) f.underline = "single";
    const sz = /<sz\b[^>]*val="([^"]+)"/.exec(inner)?.[1];
    if (sz && Number.isFinite(Number(sz))) f.size = Math.round(Number(sz));
    const rgb = normalizeArgb(/<color\b[^>]*rgb="([^"]+)"/.exec(inner)?.[1]);
    if (rgb && rgb !== "#000000") f.color = { kind: "rgb", hex: rgb };
    fonts.push(f);
  }

  const fills: Array<CellFormat["fillColor"]> = [];
  const fillsBlock = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(xml)?.[1] ?? "";
  for (const m of fillsBlock.matchAll(/<fill\b[^>]*>([\s\S]*?)<\/fill>/g)) {
    const inner = m[1]!;
    if (/patternType="solid"/.test(inner)) {
      const rgb = normalizeArgb(/<fgColor\b[^>]*rgb="([^"]+)"/.exec(inner)?.[1]);
      fills.push(rgb ? { kind: "rgb", hex: rgb } : undefined);
    } else {
      fills.push(undefined);
    }
  }

  const xfs: CellFormat[] = [];
  const xfsBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  for (const m of xfsBlock.matchAll(/<xf\b([^>]*)(?:\/>|>([\s\S]*?)<\/xf>)/g)) {
    const a = attrsOf(m[1]!);
    const body = m[2] ?? "";
    const fmt: CellFormat = {};
    const nf = numFmts.get(Number(a.numFmtId ?? 0));
    if (nf && nf !== "General") fmt.numberFormat = { pattern: nf };
    const font = fonts[Number(a.fontId ?? 0)];
    if (font && Object.keys(font).length > 0) fmt.font = { ...font };
    const fill = fills[Number(a.fillId ?? 0)];
    if (fill) fmt.fillColor = fill;
    const alignMatch = /<alignment\b([^>]*)\/>/.exec(body);
    if (alignMatch) {
      const aa = attrsOf(alignMatch[1]!);
      const al: NonNullable<CellFormat["alignment"]> = {};
      if (aa.horizontal === "left" || aa.horizontal === "center" || aa.horizontal === "right") al.horizontal = aa.horizontal;
      if (aa.vertical === "top" || aa.vertical === "center" || aa.vertical === "bottom") al.vertical = aa.vertical;
      if (aa.wrapText === "1" || aa.wrapText === "true") al.wrap = "wrap";
      if (Object.keys(al).length > 0) fmt.alignment = al;
    }
    xfs.push(fmt);
  }
  return xfs;
}

/**
 * Imports an Excel `.xlsx` file into a Karli `Workbook` — preserves multiple sheets, values,
 * formulas, shared/inline strings, booleans, number formats, fonts/fills/alignment, column widths,
 * row heights, merged cells, and frozen panes. Zero external dependencies.
 */
export async function xlsxToWorkbook(raw: ArrayBuffer | Uint8Array): Promise<Workbook> {
  const zip = await readZip(raw);
  const dec = new TextDecoder();
  const readText = (path: string): string | undefined => {
    const hit = zip.get(path) ?? zip.get(path.replace(/^\//, ""));
    return hit ? dec.decode(hit) : undefined;
  };

  const wbXml = readText("xl/workbook.xml");
  if (!wbXml) throw new Error("Missing xl/workbook.xml in .xlsx file.");
  const relsXml = readText("xl/_rels/workbook.xml.rels") ?? "";
  const relMap = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const a = attrsOf(m[1]!);
    if (a.Id && a.Target) {
      const target = a.Target.startsWith("/") ? a.Target.slice(1) : a.Target.startsWith("xl/") ? a.Target : `xl/${a.Target}`;
      relMap.set(a.Id, target);
    }
  }

  const shared = parseSharedStrings(readText("xl/sharedStrings.xml"));
  const xfs = parseStyles(readText("xl/styles.xml"));

  const sheets: SheetData[] = [];
  for (const sm of wbXml.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const sa = attrsOf(sm[1]!);
    const name = sa.name || `Sheet${sheets.length + 1}`;
    const rid = sa["r:id"] || sa.id;
    const sheetPath = (rid && relMap.get(rid)) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const xml = readText(sheetPath);
    const sheet = blankSheet(name);
    if (sa.state === "hidden" || sa.state === "veryHidden") sheet.hidden = true;
    if (!xml) {
      sheets.push(sheet);
      continue;
    }

    // View settings: gridlines & frozen panes
    const viewMatch = /<sheetView\b([^>]*)>/.exec(xml);
    if (viewMatch) {
      const va = attrsOf(viewMatch[1]!);
      if (va.showGridLines === "0" || va.showGridLines === "false") sheet.gridlinesHidden = true;
    }
    const paneMatch = /<pane\b([^>]*)\/>/.exec(xml);
    if (paneMatch) {
      const pa = attrsOf(paneMatch[1]!);
      if (pa.state === "frozen" || pa.state === "frozenSplit") {
        if (pa.ySplit && Number(pa.ySplit) > 0) sheet.frozenRows = Math.round(Number(pa.ySplit));
        if (pa.xSplit && Number(pa.xSplit) > 0) sheet.frozenCols = Math.round(Number(pa.xSplit));
      }
    }

    // Column widths
    const colWidths: Record<string, number> = {};
    for (const cm of xml.matchAll(/<col\b([^>]*)\/>/g)) {
      const ca = attrsOf(cm[1]!);
      const minC = Number(ca.min ?? 0) - 1;
      const maxC = Number(ca.max ?? 0) - 1;
      const w = Number(ca.width ?? 0);
      if (minC >= 0 && maxC >= minC && w > 0) {
        const px = Math.max(24, Math.min(800, Math.round(w * 7 + 5)));
        for (let c = minC; c <= Math.min(maxC, minC + 200); c++) colWidths[String(c)] = px;
      }
    }
    if (Object.keys(colWidths).length > 0) sheet.colWidths = colWidths;

    // Merged cells
    const merges: string[] = [];
    for (const mm of xml.matchAll(/<mergeCell\b([^>]*)\/>/g)) {
      const ma = attrsOf(mm[1]!);
      if (ma.ref) merges.push(ma.ref);
    }
    if (merges.length > 0) sheet.merges = merges;

    // Rows & cells
    const rowHeights: Record<string, number> = {};
    let maxRow = 0;
    let maxCol = 0;
    const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(xml)) !== null) {
      const ra = attrsOf(rm[1]!);
      const rowIdx = ra.r ? Number(ra.r) - 1 : maxRow;
      if (ra.ht && Number(ra.ht) > 0) rowHeights[String(rowIdx)] = Math.max(16, Math.min(800, Math.round(Number(ra.ht) / 0.75)));

      let cm: RegExpExecArray | null;
      cellRe.lastIndex = 0;
      let autoCol = 0;
      while ((cm = cellRe.exec(rm[2]!)) !== null) {
        const ca = attrsOf(cm[1]!);
        const body = cm[2] ?? "";
        const parsed = ca.r ? parseCell(ca.r) : { row: rowIdx, col: autoCol };
        if (!parsed) continue;
        autoCol = parsed.col + 1;
        maxRow = Math.max(maxRow, parsed.row);
        maxCol = Math.max(maxCol, parsed.col);

        const rec: CellRecord = {};
        const t = ca.t;
        const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body);
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);

        if (fMatch && fMatch[1]!.trim()) {
          const formula = unescXml(fMatch[1]!.trim());
          rec.f = formula.startsWith("=") ? formula : `=${formula}`;
        } else if (t === "s" && vMatch) {
          const idx = Number(vMatch[1]!.trim());
          if (shared[idx] !== undefined) rec.v = shared[idx]!;
        } else if (t === "inlineStr") {
          let txt = "";
          for (const tm of body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) txt += unescXml(tm[1]!);
          if (txt !== "") rec.v = txt;
        } else if (t === "str" && vMatch) {
          rec.v = unescXml(vMatch[1]!);
        } else if (t === "b" && vMatch) {
          rec.v = vMatch[1]!.trim() === "1" || vMatch[1]!.trim().toLowerCase() === "true";
        } else if (vMatch && vMatch[1]!.trim() !== "") {
          const rawVal = unescXml(vMatch[1]!.trim());
          const num = Number(rawVal);
          rec.v = Number.isFinite(num) ? num : rawVal;
        }

        const styleIdx = ca.s ? Number(ca.s) : 0;
        const style = styleIdx > 0 ? xfs[styleIdx] : undefined;
        if (style && Object.keys(style).length > 0) rec.s = structuredClone(style);

        if (rec.f !== undefined || rec.v !== undefined || rec.s !== undefined) {
          sheet.cells[cellKey(parsed.row, parsed.col)] = rec;
        }
      }
    }

    if (Object.keys(rowHeights).length > 0) sheet.rowHeights = rowHeights;
    sheet.rowCount = Math.max(DEFAULT_ROWS, maxRow + 100);
    sheet.columnCount = Math.max(DEFAULT_COLS, maxCol + 10);
    sheets.push(sheet);
  }

  const wb = blankWorkbook();
  if (sheets.length > 0) wb.sheets = sheets;
  return wb;
}
