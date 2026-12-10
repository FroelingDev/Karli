import { describe, expect, it } from "vitest";
import { Calc, applyEdits, blankWorkbook } from "@karli/sheets";
import { parseCsv, parseTsv } from "../studios/sheets/sheetClipboard";
import { GUTTER, HEADER, rectPieces, type Layout } from "../studios/sheets/sheetLayout";
import { crc32, storeZip, workbookToXlsx } from "../studios/sheets/sheetXlsx";

function layout(frozenRows: number, frozenCols: number): Layout {
  const colX = new Float64Array(11).map((_, i) => i * 100);
  const rowY = new Float64Array(11).map((_, i) => i * 20);
  return {
    colX,
    rowY,
    zoom: 1,
    frozenRows,
    frozenCols,
    frozenW: colX[frozenCols]!,
    frozenH: rowY[frozenRows]!,
    totalW: colX[10]!,
    totalH: rowY[10]!,
  } as Layout;
}

describe("rectPieces", () => {
  it("keeps a range in one piece without frozen panes", () => {
    const p = rectPieces(layout(0, 0), { r1: 1, c1: 1, r2: 2, c2: 3 });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ quadrant: "main", left: GUTTER + 100, top: HEADER + 20, width: 300, height: 40 });
    expect(p[0]!.edges).toEqual({ top: true, bottom: true, left: true, right: true });
  });

  it("splits a range at frozen rows and columns, in layer coordinates", () => {
    const p = rectPieces(layout(2, 1), { r1: 0, c1: 0, r2: 3, c2: 2 });
    const by = Object.fromEntries(p.map((x) => [x.quadrant, x]));
    expect(Object.keys(by).sort()).toEqual(["corner", "left", "main", "top"]);
    expect(by.corner).toMatchObject({ left: 0, top: 0, width: 100, height: 40 });
    expect(by.top).toMatchObject({ left: GUTTER + 100, top: 0, width: 200, height: 40 });
    expect(by.left).toMatchObject({ left: 0, top: HEADER + 40, width: 100, height: 40 });
    expect(by.main!.edges).toEqual({ top: false, bottom: true, left: false, right: true });
  });
});

describe("clipboard parsing", () => {
  it("reads tab-separated text with quoted cells", () => {
    expect(parseTsv('a\tb\n"line1\nline2"\tc\n')).toEqual([
      ["a", "b"],
      ["line1\nline2", "c"],
    ]);
  });

  it("detects the CSV delimiter", () => {
    expect(parseCsv('name,amount\n"Smith, J",12\n')).toEqual([
      ["name", "amount"],
      ["Smith, J", "12"],
    ]);
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

});

describe("xlsx export", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes a stored zip with every part", async () => {
    const zip = storeZip([["a.txt", new TextEncoder().encode("hello")]]);
    expect(new DataView(zip.buffer).getUint32(0, true)).toBe(0x04034b50);

    let wb = blankWorkbook();
    const res = applyEdits(wb, wb.revision, [
      { kind: "writeCells", sheet: wb.sheets[0]!.name, topLeft: "A1", rows: [["Item", "Cost"], ["Tea", 3], ["Total", "=SUM(B2:B2)"]] },
      { kind: "formatCells", sheet: wb.sheets[0]!.name, ranges: ["A1:B1"], format: { font: { bold: true } } },
    ]);
    if (!res.ok) throw new Error(res.detail);
    wb = res.workbook;
    const bytes = await workbookToXlsx(wb, new Calc(wb));
    const text = new TextDecoder("latin1").decode(bytes);
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml", "xl/sharedStrings.xml"]) expect(text).toContain(part);
    expect(text).toContain("<f>SUM(B2:B2)</f><v>3</v>");
    expect(text).toContain("<b/>");
  });
});
