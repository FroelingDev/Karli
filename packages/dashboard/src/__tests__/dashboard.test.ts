import { describe, expect, it } from "vitest";
import { applyEdits, blankWorkbook } from "@karli/sheets";
import {
  applyOps,
  blankDashboard,
  cleanLook,
  dashRead,
  delimitedToTable,
  loadDataset,
  parseDashboard,
  parseFile,
  READY_LOOKS,
  sheetToLoaded,
  toCsv,
  type DashOp,
} from "../index.js";

const csv = "week,signups,platform\n2026-01-05,120,ios\n2026-01-12,\"1,340\",web\n";

describe("tables", () => {
  it("parses CSV with quoted delimiters, empty cells as null", () => {
    const t = delimitedToTable("a,b\n1,\n\"x, y\",\"he said \"\"hi\"\"\"\n");
    expect(t.columns).toEqual(["a", "b"]);
    expect(t.rows).toEqual([
      { a: "1", b: null },
      { a: "x, y", b: 'he said "hi"' },
    ]);
  });

  it("splits at the delimiter the header has most of", () => {
    expect(delimitedToTable("a;b;c\n1,5;2;3\n").rows[0]).toEqual({ a: "1,5", b: 2, c: 3 });
    expect(delimitedToTable("a\tb\n1\t2").rows[0]).toEqual({ a: 1, b: 2 });
  });

  it("reads all-number columns as numbers, codes and mixed columns as text", () => {
    const t = delimitedToTable("zip,amount,note,neg\n00123,1200.5,7,-3\n94110,,x,1e3\n");
    expect(t.rows).toEqual([
      { zip: "00123", amount: 1200.5, note: "7", neg: -3 },
      { zip: "94110", amount: null, note: "x", neg: 1000 },
    ]);
  });

  it("reads JSON rows bare or under rows/data/results, keeping meta", () => {
    expect(parseFile('[{"a":1},{"a":2,"b":{"c":1}}]', "json")).toMatchObject({
      columns: ["a", "b"],
      data: [{ a: 1 }, { a: 2, b: '{"c":1}' }],
    });
    const withMeta = parseFile('{"rows":[{"x":1}],"meta":[{"label":"fit.py","value":"…"}]}', "json");
    expect(withMeta.columns).toEqual(["x"]);
    expect(withMeta.meta).toEqual([{ label: "fit.py", value: "…" }]);
    expect(parseFile('{"nested":{"a":1}}', "json").data).toEqual({ nested: { a: 1 } });
    expect(parseFile("{oops", "json").status).toBe("error");
  });

  it("writes CSV that round-trips", () => {
    const rows = [{ a: "x, y", b: 2 }, { a: null, b: 'q"' }];
    const back = delimitedToTable(toCsv(["a", "b"], rows));
    expect(back.rows).toEqual([{ a: "x, y", b: "2" }, { a: null, b: 'q"' }]);
  });
});

describe("ops", () => {
  const build: DashOp[] = [
    { op: "set", path: "dash/meta", data: { title: "Signups" } },
    { op: "set", path: "datasets/signups", data: { title: "Weekly signups", source: { kind: "file", name: "signups.csv", format: "csv", text: csv } } },
    { op: "set", path: "files/index.html", data: { text: '<meta name="dash-one-writer"><h1 id="t">Signups</h1><b data-draw="total">—</b>' } },
  ];

  it("applies a batch as one revision", () => {
    const res = applyOps(blankDashboard(), 0, build);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.revision).toBe(1);
    expect(res.changed).toEqual(["dash/meta", "datasets/signups", "files/index.html"]);
    expect(loadDataset(res.dashboard, "signups").data).toHaveLength(2);
  });

  it("refuses a stale base and changes nothing on a bad op", () => {
    const first = applyOps(blankDashboard(), 0, build);
    if (!first.ok) throw new Error("setup");
    expect(applyOps(first.dashboard, 0, [{ op: "set", path: "dash/meta", data: { title: "X" } }])).toMatchObject({
      ok: false,
      refusal: "baseIsNotTheRevision",
    });
    const bad = applyOps(first.dashboard, 1, [
      { op: "set", path: "dash/meta", data: { title: "Changed" } },
      { op: "set", path: "datasets/bad id", data: {} },
    ]);
    expect(bad).toMatchObject({ ok: false, refusal: "badPath", at: 1 });
    expect(first.dashboard.meta.title).toBe("Signups");
  });

  it("merges updates at every depth and deletes keys", () => {
    const first = applyOps(blankDashboard(), 0, build);
    if (!first.ok) throw new Error("setup");
    const res = applyOps(first.dashboard, 1, [
      { op: "update", path: "datasets/signups", data: { description: "From the CRM export.", source: { name: "signups-v2.csv" } } },
    ]);
    if (!res.ok) throw new Error(res.detail);
    expect(res.dashboard.datasets.signups?.source).toMatchObject({ kind: "file", name: "signups-v2.csv", format: "csv" });
    const del = applyOps(res.dashboard, 2, [{ op: "update", path: "datasets/signups", data: { description: { __delete__: true } } }]);
    if (!del.ok) throw new Error(del.detail);
    expect(del.dashboard.datasets.signups?.description).toBeUndefined();
  });

  it("str_replaces a file only when the text occurs once", () => {
    const first = applyOps(blankDashboard(), 0, build);
    if (!first.ok) throw new Error("setup");
    const ok = applyOps(first.dashboard, 1, [{ op: "str_replace", path: "files/index.html", old: ">Signups<", new: ">Weekly signups<" }]);
    expect(ok.ok && ok.dashboard.files["index.html"]?.text).toContain("Weekly signups");
    expect(applyOps(first.dashboard, 1, [{ op: "str_replace", path: "files/index.html", old: "nope", new: "x" }])).toMatchObject({ refusal: "notFound" });
  });

  it("validates sources, params and looks", () => {
    const d = blankDashboard();
    expect(applyOps(d, 0, [{ op: "set", path: "datasets/x", data: { title: "X", source: { kind: "call" } } }])).toMatchObject({ refusal: "invalid" });
    expect(applyOps(d, 0, [{ op: "set", path: "dash/params", data: { "1bad": 1 } }])).toMatchObject({ refusal: "invalid" });
    const look = applyOps(d, 0, [{ op: "set", path: "dash/look", data: { ...READY_LOOKS.Clay, corners: "big" } }]);
    expect(look.ok && look.warnings[0]).toContain("corners");
    expect(cleanLook({ light: { ground: "#101010" } }).dropped[0]).toContain("too dark");
  });

  it("round-trips through uiState", () => {
    const res = applyOps(blankDashboard(), 0, build);
    if (!res.ok) throw new Error("setup");
    const back = parseDashboard(JSON.parse(JSON.stringify({ dashboard: res.dashboard })));
    expect(back).toEqual(res.dashboard);
  });
});

describe("sheet sources and reads", () => {
  const wb0 = blankWorkbook();
  const wbRes = applyEdits(wb0, wb0.revision, [
    { kind: "writeCells", sheet: "Sheet1", topLeft: "A1", rows: [["Month", "Revenue", "Day"], ["Jan", 1200, "2026-01-15"], ["Feb", "=B2*2", "2026-02-15"]] },
  ]);
  if (!wbRes.ok) throw new Error("sheet setup");
  const wb = wbRes.workbook;

  it("reads a Sheet range with computed values and ISO dates", () => {
    const loaded = sheetToLoaded(wb);
    expect(loaded.columns).toEqual(["Month", "Revenue", "Day"]);
    expect(loaded.data).toEqual([
      { Month: "Jan", Revenue: 1200, Day: "2026-01-15" },
      { Month: "Feb", Revenue: 2400, Day: "2026-02-15" },
    ]);
    expect(sheetToLoaded(wb, "Nope").status).toBe("error");
  });

  it("answers overview, rows and check reads", () => {
    const res = applyOps(blankDashboard(), 0, [
      { op: "set", path: "dash/meta", data: { title: "Revenue" } },
      { op: "set", path: "datasets/rev", data: { title: "Monthly revenue", source: { kind: "sheet", artifactId: "s1" } } },
      { op: "set", path: "saved/targets", data: { jan: { month: "Jan", target: 1000 } } },
      { op: "set", path: "datasets/targets", data: { title: "Targets", source: { kind: "store", path: "targets" } } },
    ]);
    if (!res.ok) throw new Error(res.detail);
    const resolveSheet = (id: string) => (id === "s1" ? { title: "Budget", workbook: wb } : null);
    const overview = dashRead(res.dashboard, { kind: "overview" }, { resolveSheet });
    expect(overview).toMatchObject({ revision: 1, datasets: { rev: { rows: 2, kind: "sheet" }, targets: { rows: 1 } } });
    expect(dashRead(res.dashboard, { kind: "rows", dataset: "targets" })).toMatchObject({ rows: [{ id: "jan", month: "Jan", target: 1000 }] });
    expect(dashRead(res.dashboard, { kind: "rows", dataset: "rev" }, {})).toMatchObject({ status: "error" });
    expect(dashRead(res.dashboard, { kind: "check" })).toMatchObject({ check: null });
    expect(dashRead(res.dashboard, { kind: "guide" }).guide).toContain("data-draw");
  });
});
