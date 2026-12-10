import { describe, expect, it } from "vitest";
import {
  applyEdits,
  blankWorkbook,
  buildConditionalEvaluator,
  Calc,
  extractChartData,
  filterColumnValues,
  filteredOutRows,
  readSheets,
} from "../index.js";

describe("@karli/sheets charts, filters & conditional formatting", () => {
  function sampleWorkbook() {
    const wb = blankWorkbook();
    const res = applyEdits(wb, wb.revision, [
      {
        kind: "writeCells",
        sheet: "Sheet1",
        topLeft: "A1",
        rows: [
          ["Region", "Revenue", "Target", "Status"],
          ["North", 120, 100, "On track"],
          ["South", 80, 100, "At risk"],
          ["East", 150, 120, "On track"],
          ["West", 60, 90, "Delayed"],
        ],
      },
    ]);
    if (!res.ok) throw new Error(res.detail);
    return res.workbook;
  }

  it("supports addChart, setChart, deleteChart and extracts live series data", () => {
    const wb0 = sampleWorkbook();
    const r1 = applyEdits(wb0, wb0.revision, [
      {
        kind: "addChart",
        sheet: "Sheet1",
        chart: { id: "cht_rev", type: "column", title: "Regional Revenue", range: "A1:C5" },
      },
    ]);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.workbook.sheets[0]!.charts).toHaveLength(1);
    expect(r1.workbook.sheets[0]!.charts![0]!.title).toBe("Regional Revenue");

    const calc = new Calc(r1.workbook);
    const extracted = extractChartData(r1.workbook.sheets[0]!, 0, calc, "A1:C5");
    expect(extracted.categories).toEqual(["North", "South", "East", "West"]);
    expect(extracted.series).toEqual([
      { name: "Revenue", values: [120, 80, 150, 60] },
      { name: "Target", values: [100, 100, 120, 90] },
    ]);

    const r2 = applyEdits(r1.workbook, r1.revision, [
      { kind: "setChart", sheet: "Sheet1", chartId: "cht_rev", chart: { type: "line", title: "Trend" } },
    ]);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.workbook.sheets[0]!.charts![0]!.type).toBe("line");
    expect(r2.workbook.sheets[0]!.charts![0]!.title).toBe("Trend");

    const summary = readSheets(r2.workbook) as { sheets: Array<{ charts?: unknown[] }> };
    expect(summary.sheets[0]!.charts).toHaveLength(1);

    const r3 = applyEdits(r2.workbook, r2.revision, [
      { kind: "deleteChart", sheet: "Sheet1", chartId: "cht_rev" },
    ]);
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.workbook.sheets[0]!.charts).toBeUndefined();
  });

  it("evaluates conditional formatting rules including threshold, text, colorScale, and dataBar", () => {
    const wb0 = sampleWorkbook();
    const r1 = applyEdits(wb0, wb0.revision, [
      {
        kind: "replaceConditionalFormats",
        sheet: "Sheet1",
        rules: [
          {
            ranges: ["B2:B5"],
            kind: "greaterThan",
            value: 100,
            fillColor: { kind: "standard", hue: "green", shade: 100 },
            bold: true,
          },
          {
            ranges: ["D2:D5"],
            kind: "contains",
            value: "risk",
            textColor: { kind: "standard", hue: "red", shade: 600 },
          },
          {
            ranges: ["C2:C5"],
            kind: "colorScale",
          },
          {
            ranges: ["B2:B5"],
            kind: "dataBar",
          },
        ],
      },
    ]);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const sheet = r1.workbook.sheets[0]!;
    const calc = new Calc(r1.workbook);
    const ev = buildConditionalEvaluator(sheet, 0, calc);
    expect(ev).not.toBeNull();

    // B2 = 120 > 100 -> matches bold + fillColor + dataBar
    const b2 = ev!.evalCell(1, 1);
    expect(b2?.bold).toBe(true);
    expect(b2?.fillColor).toEqual({ kind: "standard", hue: "green", shade: 100 });
    expect(b2?.dataBarRatio).toBeCloseTo(120 / 150, 2);

    // B3 = 80 <= 100 -> no threshold match, still has dataBar
    const b3 = ev!.evalCell(2, 1);
    expect(b3?.bold).toBeUndefined();
    expect(b3?.dataBarRatio).toBeCloseTo(80 / 150, 2);

    // D3 = "At risk" -> matches contains "risk"
    const d3 = ev!.evalCell(2, 3);
    expect(d3?.textColor).toEqual({ kind: "standard", hue: "red", shade: 600 });

    // C4 = 120 (max of C2:C5 = [100,100,120,90]) -> scaleRatio = 1
    const c4 = ev!.evalCell(3, 2);
    expect(c4?.scaleRatio).toBe(1);
    // C5 = 90 (min) -> scaleRatio = 0
    const c5 = ev!.evalCell(4, 2);
    expect(c5?.scaleRatio).toBe(0);
  });

  it("applies and clears column filters and computes hidden rows without breaking formulas", () => {
    const wb0 = sampleWorkbook();
    const r1 = applyEdits(wb0, wb0.revision, [
      {
        kind: "setFilter",
        sheet: "Sheet1",
        range: "A1:D5",
        columns: { D: { hiddenValues: ["Delayed"] } },
      },
    ]);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const sheet = r1.workbook.sheets[0]!;
    const calc = new Calc(r1.workbook);
    const vals = filterColumnValues(sheet, 0, calc, 3);
    expect(vals.map((v) => v.value)).toEqual(["At risk", "Delayed", "On track"]);

    const hidden = filteredOutRows(sheet, 0, calc);
    expect([...hidden]).toEqual([4]); // Row 5 (0-based 4 = West / Delayed)

    const r2 = applyEdits(r1.workbook, r1.revision, [{ kind: "clearFilter", sheet: "Sheet1" }]);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.workbook.sheets[0]!.filter).toBeUndefined();
  });
});
