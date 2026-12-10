import type { Workbook } from "@karli/sheets";
import { describeSource } from "./model.js";
import { sheetToLoaded } from "./sheet.js";
import { parseFile, savedToLoaded } from "./table.js";
import { DASHBOARD_GUIDE } from "./guide.js";
import type { Dashboard, DashCheck, Dataset, Loaded } from "./types.js";

/** Finds another artifact's workbook for a sheet source: null when it doesn't exist. */
export type SheetResolver = (artifactId: string) => { title: string; workbook: Workbook } | null;

/** Loads one dataset's rows the way the page sees them. */
export function loadDataset(dash: Dashboard, id: string, resolveSheet?: SheetResolver): Loaded {
  const ds = dash.datasets[id];
  if (!ds) return { status: "missing", data: [], columns: [], message: `There is no dataset “${id}”.` };
  const src = ds.source;
  switch (src.kind) {
    case "file":
      return parseFile(src.text, src.format);
    case "store":
      return savedToLoaded(dash.saved[src.path]);
    case "sheet": {
      const found = resolveSheet?.(src.artifactId);
      if (!found) return { status: "error", data: [], columns: [], message: "The Sheet this source reads can't be found. It may have been deleted." };
      return sheetToLoaded(found.workbook, src.sheet, src.range);
    }
  }
}

function summary(ds: Dataset, loaded: Loaded | null): Record<string, unknown> {
  const s: Record<string, unknown> = { title: ds.title, kind: ds.source.kind, from: describeSource(ds.source) };
  if (ds.description) s.description = ds.description;
  if (ds.source.kind === "sheet") s.source = { artifactId: ds.source.artifactId, sheet: ds.source.sheet, range: ds.source.range };
  if (ds.source.kind === "store") s.path = ds.source.path;
  if (ds.source.kind === "file") s.format = ds.source.format;
  if (ds.updated) s.updated = ds.updated;
  if (ds.fixed) s.fixed = true;
  if (loaded) {
    s.status = loaded.status;
    if (loaded.message) s.message = loaded.message;
    if (Array.isArray(loaded.data) && loaded.columns.length) {
      s.rows = loaded.data.length;
      s.columns = loaded.columns;
    } else if (loaded.status === "ok") s.shape = Array.isArray(loaded.data) ? "list" : typeof loaded.data;
    if (loaded.truncated) s.truncated = true;
  }
  return s;
}

export interface DashReadContext {
  resolveSheet?: SheetResolver;
  /** What the open page last reported. */
  check?: DashCheck | null;
}

/** Answers a `karli_data_read` payload. */
export function dashRead(dash: Dashboard, payload: Record<string, unknown>, ctx: DashReadContext = {}): Record<string, unknown> {
  switch (payload.kind) {
    case "guide":
      return { guide: DASHBOARD_GUIDE };
    case "overview": {
      const datasets: Record<string, unknown> = {};
      for (const [id, ds] of Object.entries(dash.datasets)) datasets[id] = summary(ds, loadDataset(dash, id, ctx.resolveSheet));
      return {
        revision: dash.revision,
        meta: dash.meta,
        params: dash.params,
        look: dash.look ? { system: dash.look.system?.name ?? "own", ...(dash.look.tweaks ? { tweaks: dash.look.tweaks } : {}) } : "default",
        datasets,
        files: Object.fromEntries(Object.entries(dash.files).map(([n, f]) => [n, { chars: f.text.length }])),
        saved: Object.fromEntries(Object.entries(dash.saved).map(([p, docs]) => [p, { rows: Object.keys(docs).length }])),
        ...(ctx.check ? { check: { at: ctx.check.at, revision: ctx.check.revision, status: ctx.check.status } } : { check: null }),
      };
    }
    case "get": {
      const path = String(payload.path ?? "");
      let doc: unknown;
      if (path === "dash/meta") doc = dash.meta;
      else if (path === "dash/params") doc = dash.params;
      else if (path === "dash/look") doc = dash.look ?? null;
      else if (path.startsWith("datasets/")) doc = dash.datasets[path.slice(9)];
      else if (path.startsWith("files/")) doc = dash.files[path.slice(6)];
      else if (path.startsWith("saved/")) doc = dash.saved[path.slice(6)];
      if (doc === undefined) return { refusal: "notFound", detail: `There is no document at “${path}”.`, revision: dash.revision };
      return { revision: dash.revision, path, doc };
    }
    case "rows": {
      const id = String(payload.dataset ?? "");
      const loaded = loadDataset(dash, id, ctx.resolveSheet);
      const offset = Math.max(0, Number(payload.offset ?? 0) || 0);
      const limit = Math.min(500, Math.max(1, Number(payload.limit ?? 100) || 100));
      if (!Array.isArray(loaded.data) || !loaded.columns.length) {
        return { revision: dash.revision, dataset: id, status: loaded.status, ...(loaded.message ? { message: loaded.message } : {}), data: loaded.data };
      }
      return {
        revision: dash.revision,
        dataset: id,
        status: loaded.status,
        columns: loaded.columns,
        total: loaded.data.length,
        offset,
        rows: loaded.data.slice(offset, offset + limit),
        ...(loaded.meta !== undefined ? { meta: loaded.meta } : {}),
        ...(loaded.truncated ? { truncated: true } : {}),
      };
    }
    case "check": {
      if (!ctx.check)
        return {
          revision: dash.revision,
          check: null,
          detail: "The page hasn’t reported this revision yet. If the dashboard is open it reports a second or two after it settles: read again shortly. If nobody has it open, nothing has judged it.",
        };
      const stale = ctx.check.revision !== dash.revision;
      return {
        revision: dash.revision,
        check: ctx.check,
        ...(stale ? { detail: `This report is from revision ${ctx.check.revision}; the page hasn't run revision ${dash.revision} yet. Read again shortly.` } : {}),
      };
    }
    default:
      return {
        refusal: "unknownRead",
        detail: `There is no read “${String(payload.kind)}”. Reads: guide, overview, get {path}, rows {dataset, offset, limit}, check.`,
      };
  }
}
