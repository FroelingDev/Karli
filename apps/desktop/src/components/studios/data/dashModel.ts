import DOMPurify from "dompurify";
import {
  applyOps,
  loadDataset,
  parseFile,
  type Dashboard,
  type DashOp,
  type Loaded,
  type SheetResolver,
} from "@karli/dashboard";
import { parseWorkbook } from "@karli/sheets";
import type { Artifact } from "@karli/protocol";

/** What the frame reports after each settled run. */
export interface FrameReport {
  revision: number;
  status: "still_loading" | "passed" | "failed";
  page: Array<{ problem: string; where?: string }>;
  marks: Array<{ problem: string; source: string; field?: string; where?: string; shown?: string; value?: unknown }>;
  sources: Record<string, { status: string; rows?: number; message?: string; calc?: boolean }>;
  calcs: Record<string, { title: string; description: string; inputs: string[]; fn: string; status: string; value: unknown; columns: string[]; message?: string }>;
  loaders: Record<string, { description: string; fn: string }>;
  /** Mark key → text it shows, to see which printed figures moved. */
  values: Record<string, string>;
  shows: string;
  width: number;
  filters: Record<string, unknown>;
  link: string | null;
}

export function sheetResolverFrom(artifactsById: Record<string, Artifact> | undefined): SheetResolver {
  return (id) => {
    const a = artifactsById?.[id];
    if (!a) return null;
    const workbook = parseWorkbook(a.uiState);
    return workbook ? { title: a.title, workbook } : null;
  };
}

/** Every dataset as the page will see it. */
export function loadAll(dash: Dashboard, resolve: SheetResolver): Record<string, Loaded> {
  const out: Record<string, Loaded> = {};
  for (const id of Object.keys(dash.datasets)) {
    try {
      out[id] = loadDataset(dash, id, resolve);
    } catch (e) {
      out[id] = { status: "error", data: [], columns: [], message: `It couldn't be read: ${(e as Error).message}` };
    }
  }
  return out;
}

/** A user change as one revision; null when it changes nothing or is refused. */
export function change(dash: Dashboard, ops: DashOp[]): { dash: Dashboard; error?: undefined } | { dash?: undefined; error: string } {
  const res = applyOps(dash, dash.revision, ops);
  if (!res.ok) return { error: res.detail };
  return { dash: res.dashboard };
}

export const isOneWriter = (html: string | undefined) => !!html && /<meta\s+name=["']?dash-one-writer/i.test(html);

const INLINE_TAGS = ["b", "strong", "i", "em", "u", "s", "small", "sup", "sub", "code", "mark", "a", "span", "br", "abbr", "time", "q", "dfn", "kbd", "var", "x-keep"];

/**
 * Writes the pencil's edits into the stored page. Element numbers count every element of the
 * stored HTML in document order, as the frame numbered them when it mounted the page; each
 * `<x-keep data-eid>` placeholder is put back as the stored drawing it stood for.
 */
export function applyTextEdits(html: string, edits: Array<{ eid: number; html: string }>): { html: string; applied: number } {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const all = [...tpl.content.querySelectorAll("*")];
  const kept = new Map<number, Element>();
  for (const e of edits) {
    const el = all[e.eid];
    if (!el) continue;
    for (const d of el.querySelectorAll("[data-draw]")) {
      const i = all.indexOf(d);
      if (i >= 0) kept.set(i, d.cloneNode(true) as Element);
    }
  }
  let applied = 0;
  for (const e of edits) {
    const el = all[e.eid];
    if (!el || typeof e.html !== "string") continue;
    const clean = DOMPurify.sanitize(e.html, {
      ALLOWED_TAGS: INLINE_TAGS,
      ALLOWED_ATTR: ["href", "class", "id", "title", "lang", "datetime", "data-eid"],
      ALLOW_DATA_ATTR: false,
      RETURN_TRUSTED_TYPE: false,
    }) as string;
    const frag = document.createElement("template");
    frag.innerHTML = clean.replace(/ /g, " ");
    for (const ph of frag.content.querySelectorAll("x-keep")) {
      const keep = kept.get(Number(ph.getAttribute("data-eid")));
      if (keep) ph.replaceWith(keep.cloneNode(true));
      else ph.remove();
    }
    for (const a of frag.content.querySelectorAll("a[href]")) {
      if (!/^(https?:|mailto:|#)/i.test(a.getAttribute("href") ?? "")) a.removeAttribute("href");
    }
    el.replaceChildren(...frag.content.childNodes);
    applied++;
  }
  return { html: tpl.innerHTML, applied };
}

/** A file someone picked, as a dataset source. */
export async function fileToSource(file: File): Promise<{ source: { kind: "file"; name: string; format: "csv" | "tsv" | "json" | "text"; text: string }; rows: number } | { error: string }> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const format = ext === "tsv" || ext === "tab" ? "tsv" : ext === "json" ? "json" : ext === "csv" ? "csv" : ext === "txt" ? "text" : null;
  if (!format) return { error: "Choose a .csv, .tsv or .json file." };
  if (file.size > 4_000_000) return { error: "That file is over 4 MB. Attach a smaller one, or link a Sheet instead." };
  const text = await file.text();
  const parsed = parseFile(text, format);
  if (parsed.status === "error") return { error: parsed.message ?? "That file can't be read." };
  return { source: { kind: "file", name: file.name, format, text }, rows: Array.isArray(parsed.data) ? parsed.data.length : 0 };
}

/** A free dataset id from a title. */
export function datasetIdFor(title: string, taken: Record<string, unknown>): string {
  const base =
    title
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "data";
  let id = base;
  for (let n = 2; taken[id]; n++) id = `${base}_${n}`;
  return id;
}

export function ago(iso: string | number | undefined, now = Date.now()): string {
  if (iso === undefined) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** What a set of changed paths amounts to, in a few words. */
export function describeChange(paths: string[], dash: Dashboard, moved: number): string {
  const parts: string[] = [];
  if (paths.some((p) => p.startsWith("files/"))) parts.push("the page");
  const ds = paths.filter((p) => p.startsWith("datasets/")).map((p) => dash.datasets[p.slice(9)]?.title ?? p.slice(9));
  if (ds.length === 1) parts.push(ds[0]!);
  else if (ds.length > 1) parts.push(`${ds.length} sources`);
  if (paths.includes("dash/look")) parts.push("the style");
  if (paths.includes("dash/params")) parts.push("the filters");
  if (paths.includes("dash/meta") && !parts.length) parts.push("the title");
  if (paths.some((p) => p.startsWith("saved/")) && !parts.length) parts.push("saved rows");
  let text = parts.length ? `Karli updated ${parts.join(", ")}` : "Karli updated the dashboard";
  if (moved > 0) text += ` · ${moved} figure${moved === 1 ? "" : "s"} changed`;
  return text;
}
