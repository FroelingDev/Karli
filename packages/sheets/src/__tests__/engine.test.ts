import { describe, expect, it } from "vitest";
import {
  applyEdits,
  blankWorkbook,
  Calc,
  formatValue,
  parseTyped,
  readCellFormats,
  readCells,
  readSheets,
  type ApplyOk,
  type Edit,
  type Workbook,
} from "../index.js";

const NOW = 46096.5; // 2026-03-15 12:00

function wbWith(rows: unknown[][], topLeft = "A1"): Workbook {
  const res = applyEdits(blankWorkbook(), 1, [{ kind: "writeCells", sheet: "Sheet1", topLeft, rows }]);
  if (!res.ok) throw new Error(res.detail);
  return res.workbook;
}

function apply(wb: Workbook, edits: Edit[]): Workbook {
  const res = applyEdits(wb, wb.revision, edits);
  if (!res.ok) throw new Error(`${res.refusal}: ${res.detail}`);
  return res.workbook;
}

function val(wb: Workbook, a1: string, sheet = 0): unknown {
  const calc = new Calc(wb, { now: NOW });
  const m = /^([A-Z]+)(\d+)$/.exec(a1)!;
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + ch.charCodeAt(0) - 64;
  return calc.value(sheet, Number(m[2]) - 1, col - 1);
}

describe("typed input", () => {
  it("parses numbers, percents, currency and dates as typed", () => {
    expect(parseTyped("1,234.5").value).toBe(1234.5);
    expect(parseTyped("50%")).toMatchObject({ value: 0.5 });
    expect(parseTyped("$12.50")).toMatchObject({ value: 12.5 });
    expect(parseTyped("2026-03-15").value).toBe(46096);
    expect(parseTyped("'=not a formula").value).toBe("=not a formula");
    expect(parseTyped("=SUM(A1)").formula).toBe("=SUM(A1)");
    expect(parseTyped("TRUE").value).toBe(true);
  });

  it("formats with number patterns", () => {
    expect(formatValue(46096, "yyyy-mm-dd").text).toBe("2026-03-15");
    expect(formatValue(0.25, "0%").text).toBe("25%");
    expect(formatValue(1234.5, "#,##0.00").text).toBe("1,234.50");
  });
});

describe("formulas", () => {
  it("adds, averages and looks up", () => {
    const wb = wbWith([
      ["Item", "Qty", "Price"],
      ["Apple", 3, 1.5],
      ["Pear", 2, 2],
      ["Fig", 5, 0.4],
      ["=SUM(B2:B4)", "=SUMPRODUCT(B2:B4,C2:C4)", '=VLOOKUP("Pear",A2:C4,3,FALSE)'],
      ["=AVERAGE(B2:B4)", '=COUNTIF(B2:B4,">2")', '=XLOOKUP("Fig",A2:A4,B2:B4)'],
    ]);
    expect(val(wb, "A5")).toBe(10);
    expect(val(wb, "B5")).toBeCloseTo(10.5);
    expect(val(wb, "C5")).toBe(2);
    expect(val(wb, "A6")).toBeCloseTo(10 / 3);
    expect(val(wb, "B6")).toBe(2);
    expect(val(wb, "C6")).toBe(5);
  });

  it("follows precedence and text joins", () => {
    const wb = wbWith([["=1+2*3", "=-2^2", '="a"&1+1', "=10/0", "=IFERROR(1/0,7)"]]);
    expect(val(wb, "A1")).toBe(7);
    expect(val(wb, "B1")).toBe(4);
    expect(val(wb, "C1")).toBe("a2");
    expect(val(wb, "D1")).toMatchObject({ error: "#DIV/0!" });
    expect(val(wb, "E1")).toBe(7);
  });

  it("spills arrays and blocks spills", () => {
    const wb = wbWith([["=SEQUENCE(3)", null], [null, null], [null, null], ["=SEQUENCE(2)", null], ["x", null]]);
    expect(val(wb, "A1")).toBe(1);
    expect(val(wb, "A3")).toBe(3);
    expect(val(wb, "A4")).toMatchObject({ error: "#SPILL!" });
    const read = readCells(wb, { sheet: "Sheet1", ranges: ["A1:A3"] }, new Calc(wb, { now: NOW }));
    expect(read.ranges[0]!.rows[1]![0]).toEqual({ spilledFrom: "A1", value: 2 });
  });

  it("computes dates and keeps date formats", () => {
    const wb = wbWith([["2026-03-15", "=A1+10", "=B1-A1", "=DATE(2026,3,15)", "=EOMONTH(A1,0)"]]);
    expect(val(wb, "A1")).toBe(46096);
    expect(val(wb, "B1")).toBe(46106);
    expect(val(wb, "C1")).toBe(10);
    expect(val(wb, "D1")).toBe(46096);
    const read = readCells(wb, { sheet: "Sheet1", ranges: ["A1:E1"] }, new Calc(wb, { now: NOW }));
    const row = read.ranges[0]!.rows[0]!;
    expect(row[0]).toEqual({ date: "2026-03-15" });
    expect(row[1]).toEqual({ formula: "=A1+10", value: { date: "2026-03-25" } });
    expect(row[2]).toEqual({ formula: "=B1-A1", value: 10 });
    expect(row[4]).toEqual({ formula: "=EOMONTH(A1,0)", value: { date: "2026-03-31" } });
  });

  it("reports circular references", () => {
    const wb = wbWith([["=B1", "=A1"]]);
    expect(val(wb, "A1")).toMatchObject({ error: "#REF!" });
  });

  it("falls back to formulajs for long-tail functions", () => {
    const wb = wbWith([["=NORM.S.DIST(0,TRUE)", "=PMT(0.05/12,60,-10000)"]]);
    expect(val(wb, "A1")).toBeCloseTo(0.5);
    expect(val(wb, "B1")).toBeCloseTo(188.71, 2);
  });
});

describe("applyEdits", () => {
  it("refuses a stale base and lands nothing on a refusal", () => {
    const wb = wbWith([[1]]);
    const stale = applyEdits(wb, 1, [{ kind: "writeCells", sheet: "Sheet1", topLeft: "A1", rows: [[2]] }]);
    expect(stale).toMatchObject({ ok: false, refusal: "baseIsNotTheRevision" });
    const bad = applyEdits(wb, wb.revision, [
      { kind: "writeCells", sheet: "Sheet1", topLeft: "A1", rows: [[2]] },
      { kind: "renameSheet", sheet: "Nope", name: "X" },
    ]);
    expect(bad).toMatchObject({ ok: false, refusal: "noSuchSheet", editIndex: 1 });
    expect(val(wb, "A1")).toBe(1);
  });

  it("bumps the revision and records what changed", () => {
    const wb = wbWith([[1]]);
    const res = applyEdits(wb, wb.revision, [{ kind: "writeCells", sheet: "Sheet1", topLeft: "B2", rows: [[5, 6]] }]) as ApplyOk;
    expect(res.ok).toBe(true);
    expect(res.revision).toBe(wb.revision + 1);
    expect(res.changes[0]!.ranges).toEqual(["B2:C2"]);
  });

  it("shifts formulas when rows are inserted and deleted", () => {
    let wb = wbWith([[1], [2], [3], ["=SUM(A1:A3)"]]);
    wb = apply(wb, [{ kind: "insertRows", sheet: "Sheet1", besideRow: 2, side: "below", count: 2 }]);
    expect(wb.sheets[0]!.cells["5:0"]!.f).toBe("=SUM(A1:A5)");
    wb = apply(wb, [{ kind: "writeCells", sheet: "Sheet1", topLeft: "A3", rows: [[10], [20]] }]);
    expect(val(wb, "A6")).toBe(36);
    wb = apply(wb, [{ kind: "deleteRows", sheet: "Sheet1", rows: "1:1" }]);
    expect(wb.sheets[0]!.cells["4:0"]!.f).toBe("=SUM(A1:A4)");
    expect(val(wb, "A5")).toBe(35);
  });

  it("turns references to a deleted sheet into #REF!", () => {
    let wb = wbWith([["=Data!A1"]]);
    wb = apply(wb, [{ kind: "addSheet", name: "Data" }]);
    wb = apply(wb, [{ kind: "writeCells", sheet: "Data", topLeft: "A1", rows: [[42]] }]);
    expect(val(wb, "A1")).toBe(42);
    wb = apply(wb, [{ kind: "renameSheet", sheet: "Data", name: "Q1 data" }]);
    expect(wb.sheets[0]!.cells["0:0"]!.f).toBe("='Q1 data'!A1");
    wb = apply(wb, [{ kind: "deleteSheet", sheet: "Q1 data" }]);
    expect(val(wb, "A1")).toMatchObject({ error: "#REF!" });
  });

  it("sorts rows and keeps formulas pointing at their own row", () => {
    let wb = wbWith([
      ["Name", "Score", "Double"],
      ["b", 2, "=B2*2"],
      ["c", 3, "=B3*2"],
      ["a", 1, "=B4*2"],
    ]);
    wb = apply(wb, [{ kind: "sortRows", sheet: "Sheet1", rows: "2:4", byColumn: "A", direction: "ascending" }]);
    expect(val(wb, "A2")).toBe("a");
    expect(val(wb, "C2")).toBe(2);
    expect(val(wb, "C4")).toBe(6);
  });

  it("validates dropdown values and renames options in cells", () => {
    let wb = wbWith([["Status"], ["Open"]]);
    wb = apply(wb, [
      {
        kind: "makeDropdown",
        sheet: "Sheet1",
        range: "A2:A5",
        options: [{ label: "Open" }, { label: "Done", color: { kind: "standard", hue: "green", shade: 200 } }],
      },
    ]);
    const bad = applyEdits(wb, wb.revision, [{ kind: "writeCells", sheet: "Sheet1", topLeft: "A3", rows: [["Maybe"]] }]);
    expect(bad).toMatchObject({ ok: false, refusal: "notAnOption" });
    wb = apply(wb, [{ kind: "writeCells", sheet: "Sheet1", topLeft: "A3", rows: [["done"]] }]);
    expect(val(wb, "A3")).toBe("Done");
    const read = readCells(wb, { sheet: "Sheet1", ranges: ["A2:A3"] });
    const dd = read.dropdowns![0]!;
    const open = dd.options.find((o) => o.label === "Open")!;
    wb = apply(wb, [
      {
        kind: "setDropdownOptions",
        sheet: "Sheet1",
        dropdownId: dd.dropdownId,
        options: [{ optionId: open.optionId, label: "To do" }, ...dd.options.filter((o) => o.label !== "Open")],
      },
    ]);
    expect(val(wb, "A2")).toBe("To do");
  });

  it("formats cells and reads formats back grouped", () => {
    let wb = wbWith([["a", "b", "c"]]);
    wb = apply(wb, [
      { kind: "formatCells", sheet: "Sheet1", ranges: ["A1:C1"], format: { font: { bold: true }, fillColor: { kind: "standard", hue: "blue", shade: 100 } } },
      { kind: "formatCells", sheet: "Sheet1", ranges: ["D2:D3"], format: { numberFormat: { pattern: "0.0%" } } },
      { kind: "writeCells", sheet: "Sheet1", topLeft: "D2", rows: [[0.123], ["45%"]] },
    ]);
    const f = readCellFormats(wb, { sheet: "Sheet1", ranges: ["A1:D3"] }) as { formats: Array<{ ranges: string[] }> };
    expect(f.formats.map((g) => g.ranges)).toEqual([["A1:C1"], ["D2:D3"]]);
    const read = readCells(wb, { sheet: "Sheet1", ranges: ["D2:D3"] });
    expect(read.ranges[0]!.rows).toEqual([[{ number: 0.123, shown: "12.3%" }], [{ number: 0.45, shown: "45.0%" }]]);
  });

  it("merges only when the other cells are empty", () => {
    const wb = wbWith([["a", "b"]]);
    const res = applyEdits(wb, wb.revision, [{ kind: "mergeCells", sheet: "Sheet1", ranges: ["A1:B1"] }]);
    expect(res).toMatchObject({ ok: false, refusal: "mergeWouldLoseCells" });
  });

  it("refuses edits Karli does not support yet", () => {
    const wb = blankWorkbook();
    expect(applyEdits(wb, 1, [{ kind: "setPivotTable" }])).toMatchObject({ ok: false, refusal: "notSupportedYet" });
  });

  it("lists sheets", () => {
    const wb = wbWith([[1, 2], [3, 4]], "B2");
    expect(readSheets(wb)).toMatchObject({ sheets: [{ name: "Sheet1", filledRange: "B2:C3", rowCount: 1000, columnCount: 26 }] });
  });
});
