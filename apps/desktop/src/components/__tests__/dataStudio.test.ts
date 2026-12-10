import { describe, expect, it } from "vitest";
import { applyOps, blankDashboard } from "@karli/dashboard";
import { ago, change, datasetIdFor, describeChange, isOneWriter } from "../studios/data/dashModel";
import { buildDashSrcDoc, pageGround, tokensCss } from "../studios/data/dashFrame";

describe("data studio helpers", () => {
  it("makes free dataset ids from titles", () => {
    expect(datasetIdFor("Sales 2026.csv", {})).toBe("sales_2026");
    expect(datasetIdFor("Sales 2026", { sales_2026: 1 })).toBe("sales_2026_2");
    expect(datasetIdFor("!!!", {})).toBe("data");
  });

  it("says how long ago, and what Karli changed", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(ago("2026-12-10T11:59:50Z", now)).toBe("just now");
    expect(ago("2026-12-10T11:00:00Z", now)).toBe("1 h ago");
    const res = applyOps(blankDashboard(), 0, [{ op: "set", path: "datasets/rev", data: { title: "Revenue", source: { kind: "store", path: "rev" } } }]);
    if (!res.ok) throw new Error(res.detail);
    expect(describeChange(["files/index.html", "datasets/rev"], res.dashboard, 2)).toBe("Karli updated the page, Revenue · 2 figures changed");
    expect(describeChange([], res.dashboard, 0)).toBe("Karli updated the dashboard");
  });

  it("knows one-writer pages", () => {
    expect(isOneWriter('<meta name="dash-one-writer"><h1>Hi</h1>')).toBe(true);
    expect(isOneWriter("<h1>Hi</h1>")).toBe(false);
  });

  it("keeps only valid style tweaks", () => {
    const d = change(blankDashboard(), [{ op: "update", path: "dash/look", data: { tweaks: { palette: "Ocean", corners: 99, font: "comic" } } }]);
    expect(d.dash?.look?.tweaks).toEqual({ palette: "Ocean", corners: 32 });
    const reset = change(d.dash!, [{ op: "update", path: "dash/look", data: { tweaks: { palette: { __delete__: true } } } }]);
    expect(reset.dash?.look?.tweaks).toEqual({ corners: 32 });
  });

  it("keeps the page clear of the floating chrome on screen only", () => {
    const css = tokensCss(undefined, { top: 56, bottom: 120 });
    expect(css).toContain("--karli-inset-top:56px");
    expect(css).toContain("--karli-inset-bottom:120px");
    expect(tokensCss(undefined)).toContain("--karli-inset-top:0px");
    expect(buildDashSrcDoc(undefined, "light", { top: 100, bottom: 120 })).toMatch(/@media screen\{#dash-root\{padding-top:calc\(var\(--dash-gutter\) \+ var\(--karli-inset-top/);
    expect(pageGround({ tweaks: { page: "white" } }, false)).toBe("#ffffff");
    expect(pageGround(undefined, true)).toBe("#141518");
  });

  it("turns tweaks into tokens and seals the frame", () => {
    const css = tokensCss({ tweaks: { corners: 4, size: "larger", palette: "Clay", page: "white" } });
    expect(css).toContain("--cds-radius:4px");
    expect(css).toContain("--cds-font-size-body:16.1px");
    expect(css).toContain("--color-bg:#ffffff");
    expect(css).toContain("--dash-series-1:#d97757");
    const doc = buildDashSrcDoc(undefined, "dark");
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('data-theme="dark"');
    expect(doc.match(/<\/script>/g)?.length).toBe(2);
  });
});
