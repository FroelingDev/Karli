import { describe, expect, it } from "vitest";
import { applyEdits, blankWorkbook, Calc } from "@karli/sheets";
import { workbookToXlsx, xlsxToWorkbook } from "../studios/sheets/sheetXlsx";

describe("sheetXlsx export & import round-trip", () => {
  it("exports and re-imports multi-sheet workbooks with formulas, values, styles, merges, and frozen panes", async () => {
    const wb0 = blankWorkbook();
    const res = applyEdits(wb0, wb0.revision, [
      {
        kind: "writeCells",
        sheet: "Sheet1",
        topLeft: "A1",
        rows: [
          ["Metric", "Q1", "Q2", "Total"],
          ["Revenue", 1200, 1800, "=SUM(B2:C2)"],
          ["Active", true, false, "=B2>1000"],
        ],
      },
      {
        kind: "formatCells",
        sheet: "Sheet1",
        ranges: ["A1:D1"],
        format: { font: { bold: true }, fillColor: { kind: "rgb", hex: "#e6f4ea" } },
      },
      { kind: "setSheetSettings", sheet: "Sheet1", settings: { lastFrozenRow: 1 } },
      { kind: "mergeCells", sheet: "Sheet1", ranges: ["A4:B4"] },
      { kind: "addSheet", name: "Notes" },
      { kind: "writeCells", sheet: "Notes", topLeft: "A1", rows: [["Prepared by Karli"]] },
    ]);
    if (!res.ok) throw new Error(res.detail);

    const calc = new Calc(res.workbook);
    const bytes = await workbookToXlsx(res.workbook, calc);
    expect(bytes.byteLength).toBeGreaterThan(500);

    const imported = await xlsxToWorkbook(bytes);
    expect(imported.sheets.map((s) => s.name)).toEqual(["Sheet1", "Notes"]);

    const s1 = imported.sheets[0]!;
    expect(s1.frozenRows).toBe(1);
    expect(s1.merges).toEqual(["A4:B4"]);
    expect(s1.cells["0:0"]?.v).toBe("Metric");
    expect(s1.cells["0:0"]?.s?.font?.bold).toBe(true);
    expect(s1.cells["0:0"]?.s?.fillColor).toEqual({ kind: "rgb", hex: "#e6f4ea" });
    expect(s1.cells["1:1"]?.v).toBe(1200);
    expect(s1.cells["1:3"]?.f).toBe("=SUM(B2:C2)");
    expect(s1.cells["2:1"]?.v).toBe(true);
    expect(s1.cells["2:2"]?.v).toBe(false);

    const importedCalc = new Calc(imported);
    expect(importedCalc.value(0, 1, 3)).toBe(3000);
    expect(imported.sheets[1]!.cells["0:0"]?.v).toBe("Prepared by Karli");
  });
});
