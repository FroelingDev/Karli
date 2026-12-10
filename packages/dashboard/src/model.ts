import type { Dashboard, Dataset, Look, LookTheme, Source } from "./types.js";

export const DATASET_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
/** A saved-rows path: parts of letters, digits and `_ - . ~ : @ +`. */
export const STORE_PATH = /^[A-Za-z0-9_.~:@+-]+(\/[A-Za-z0-9_.~:@+-]+)*$/;
export const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Limits that keep a dashboard light enough to sync. */
export const LIMITS = {
  fileText: 1_000_000,
  sourceText: 4_000_000,
  total: 12_000_000,
  savedRows: 5_000,
} as const;

export function blankDashboard(title = "Untitled dashboard"): Dashboard {
  return { v: 1, revision: 0, meta: { title }, params: {}, datasets: {}, files: {}, saved: {} };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** The dashboard in an artifact's `uiState`, or null when it has none yet. */
export function parseDashboard(uiState: Record<string, unknown> | null | undefined): Dashboard | null {
  const raw = uiState?.dashboard;
  if (!isObj(raw)) return null;
  const meta = isObj(raw.meta) ? raw.meta : {};
  const datasets: Record<string, Dataset> = {};
  if (isObj(raw.datasets)) {
    for (const [id, ds] of Object.entries(raw.datasets)) {
      if (DATASET_ID.test(id) && isObj(ds) && sourceProblem(ds.source) === null) datasets[id] = ds as unknown as Dataset;
    }
  }
  const files: Record<string, { text: string }> = {};
  if (isObj(raw.files)) {
    for (const [name, f] of Object.entries(raw.files)) {
      if (FILE_NAME.test(name) && isObj(f) && typeof f.text === "string") files[name] = { text: f.text };
    }
  }
  const saved: Dashboard["saved"] = {};
  if (isObj(raw.saved)) {
    for (const [path, docs] of Object.entries(raw.saved)) if (isObj(docs)) saved[path] = docs as Dashboard["saved"][string];
  }
  return {
    v: 1,
    revision: typeof raw.revision === "number" ? raw.revision : 0,
    meta: {
      title: typeof meta.title === "string" ? meta.title : "Untitled dashboard",
      ...(typeof meta.lang === "string" ? { lang: meta.lang } : {}),
    },
    params: isObj(raw.params) ? raw.params : {},
    ...(isObj(raw.look) ? { look: raw.look as Look } : {}),
    datasets,
    files,
    saved,
  };
}

/** Why a source can't be used, or null. */
export function sourceProblem(source: unknown): string | null {
  if (!isObj(source)) return "`source` is missing.";
  switch (source.kind) {
    case "file":
      if (typeof source.text !== "string") return "A file source needs its `text`.";
      if (!["csv", "tsv", "json", "text"].includes(String(source.format)))
        return 'A file source\'s `format` is "csv", "tsv", "json" or "text".';
      if (typeof source.name !== "string" || !source.name.trim()) return "A file source needs a `name`.";
      if (source.text.length > LIMITS.sourceText) return `A file source holds at most ${LIMITS.sourceText.toLocaleString("en-US")} characters.`;
      return null;
    case "sheet":
      if (typeof source.artifactId !== "string" || !source.artifactId) return "A sheet source needs the Sheet's `artifactId`.";
      if (source.sheet !== undefined && typeof source.sheet !== "string") return "`sheet` is a tab name.";
      if (source.range !== undefined && (typeof source.range !== "string" || !/^[A-Z]{1,3}[0-9]+:[A-Z]{1,3}[0-9]+$/i.test(source.range)))
        return "`range` is like A1:F200.";
      return null;
    case "store":
      if (typeof source.path !== "string" || !STORE_PATH.test(source.path)) return "A store source's `path` names its saved rows, like `targets` or `team/tasks`.";
      return null;
    default:
      return `A source's kind is "file", "sheet" or "store", not ${JSON.stringify(source.kind)}.`;
  }
}

export function datasetProblem(ds: unknown): string | null {
  if (!isObj(ds)) return "A dataset is an object.";
  if (typeof ds.title !== "string" || !ds.title.trim()) return "A dataset needs a `title`.";
  if (ds.description !== undefined && typeof ds.description !== "string") return "`description` is text.";
  if (ds.link !== undefined && (typeof ds.link !== "string" || !/^https:\/\//.test(ds.link))) return "`link` is an https address.";
  if (ds.updated !== undefined) {
    const u = ds.updated as Record<string, unknown>;
    if (!isObj(u) || typeof u.at !== "string" || !/T\d{2}/.test(u.at) || Number.isNaN(Date.parse(u.at)))
      return "`updated.at` is an ISO time with its hour, like 2026-12-10T14:05:00Z.";
  }
  return sourceProblem(ds.source);
}

/* ------------------------------------------------------------------ looks */

const COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([0-9a-z.,%\s/+-]+\))$/i;
const LENGTH = /^\d+(\.\d+)?(px|rem)$/;
const FONT_STACK = /^[A-Za-z0-9 _.,'"-]+$/;

export function isLookColor(v: unknown): v is string {
  return typeof v === "string" && COLOR.test(v.trim());
}

/** Relative luminance of a hex colour, or null for other forms. */
export function luminance(hex: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function cleanTheme(t: unknown, dark: boolean, dropped: string[], label: string): LookTheme | undefined {
  if (!isObj(t)) return undefined;
  const out: LookTheme = {};
  if (!isLookColor(t.ground)) {
    dropped.push(`${label}: its ground is missing or not a colour, so the whole theme is left out`);
    return undefined;
  }
  const lum = luminance(t.ground);
  if (lum !== null && (dark ? lum > 0.35 : lum < 0.35)) {
    dropped.push(`${label}: its ground is too ${dark ? "light" : "dark"}, so the whole theme is left out`);
    return undefined;
  }
  for (const key of ["ground", "card", "text", "muted", "border", "good", "warning", "bad"] as const) {
    const v = t[key];
    if (v === undefined) continue;
    if (isLookColor(v)) out[key] = v.trim();
    else dropped.push(`${label}.${key}`);
  }
  if (Array.isArray(t.charts)) {
    out.charts = [];
    t.charts.forEach((c, i) => {
      if (isLookColor(c)) out.charts!.push(c.trim());
      else dropped.push(`${label}.charts[${i}]`);
    });
  }
  return out;
}

/** A look with every value checked; what didn't pass is named in `dropped`. */
export function cleanLook(look: unknown): { look: Look; dropped: string[] } {
  const dropped: string[] = [];
  const out: Look = {};
  if (!isObj(look)) return { look: out, dropped: ["the look isn't an object"] };
  if (isObj(look.system) && typeof look.system.name === "string") {
    out.system = { name: look.system.name, ...(typeof look.system.url === "string" ? { url: look.system.url } : {}) };
  }
  const light = cleanTheme(look.light, false, dropped, "light");
  const dark = cleanTheme(look.dark, true, dropped, "dark");
  if (light) out.light = light;
  if (dark) out.dark = dark;
  if (look.corners !== undefined) {
    if (typeof look.corners === "string" && LENGTH.test(look.corners)) out.corners = look.corners;
    else dropped.push("corners");
  }
  if (isObj(look.sizes)) {
    out.sizes = {};
    for (const k of ["caption", "body", "heading", "title"] as const) {
      const v = look.sizes[k];
      if (v === undefined) continue;
      if (typeof v === "string" && LENGTH.test(v)) out.sizes[k] = v;
      else dropped.push(`sizes.${k}`);
    }
  }
  if (isObj(look.fonts)) {
    out.fonts = {};
    for (const k of ["text", "display"] as const) {
      const v = look.fonts[k];
      if (v === undefined) continue;
      if (typeof v === "string" && FONT_STACK.test(v)) out.fonts[k] = v;
      else dropped.push(`fonts.${k}`);
    }
  }
  if (isObj(look.tweaks)) {
    const t = look.tweaks;
    const tw: NonNullable<Look["tweaks"]> = {};
    const pick = <K extends keyof NonNullable<Look["tweaks"]>>(k: K, ok: readonly unknown[]) => {
      if (!(k in t) || t[k] === null) return;
      if (ok.includes(t[k])) (tw as Record<string, unknown>)[k] = t[k];
      else dropped.push(`tweaks.${k} “${String(t[k])}” isn't one of ${ok.join(", ")}`);
    };
    pick("palette", ["Clay", "Ocean", "Meadow", "own"]);
    pick("page", ["white"]);
    pick("font", ["serif", "mono"]);
    pick("size", ["smaller", "larger"]);
    if (typeof t.corners === "number" && Number.isFinite(t.corners)) tw.corners = Math.max(0, Math.min(32, Math.round(t.corners)));
    else if ("corners" in t && t.corners !== null) dropped.push("tweaks.corners must be a number from 0 to 32");
    if (Object.keys(tw).length) out.tweaks = tw;
  }
  return { look: out, dropped };
}

/** Ready-made looks: whole `dash/look` documents. */
export const READY_LOOKS: Record<"Clay" | "Ocean" | "Meadow", Look> = {
  Clay: {
    system: { name: "Clay" },
    light: {
      ground: "#f6f1e9", card: "#ffffff", text: "#2b2620", muted: "#7a6f62", border: "#e6dfd3",
      good: "#006300", warning: "#734500", bad: "#8e2626",
      charts: ["#d97757", "#3d3929", "#c2b280", "#788c5d", "#6a9bcc", "#8b5d7d", "#c9952b", "#5f6b73"],
    },
    dark: {
      ground: "#14110d", card: "#221d17", text: "#f0efec", muted: "#898781", border: "#272726",
      good: "#0ca30c", warning: "#db9300", bad: "#ec7e7e",
      charts: ["#e08363", "#c9c2b3", "#b98e5a", "#93a877", "#7eaddb", "#a97a9b", "#d8a747", "#8d9aa3"],
    },
  },
  Ocean: {
    system: { name: "Ocean" },
    light: {
      ground: "#f0f5fa", card: "#ffffff", text: "#0f2233", muted: "#5a6d80", border: "#d8e2ec",
      good: "#006300", warning: "#734500", bad: "#8e2626",
      charts: ["#1d4e89", "#2a78d6", "#1b9aaa", "#62b6e6", "#7fd1ae", "#7a4fb8", "#7a8b99", "#d9c8a0"],
    },
    dark: {
      ground: "#0b1219", card: "#15202b", text: "#f0efec", muted: "#898781", border: "#272726",
      good: "#0ca30c", warning: "#db9300", bad: "#ec7e7e",
      charts: ["#608fcc", "#2f7fe8", "#49b2c2", "#81cffe", "#9deac8", "#a58be8", "#93a3b1", "#edddb6"],
    },
  },
  Meadow: {
    system: { name: "Meadow" },
    light: {
      ground: "#f2f5ec", card: "#ffffff", text: "#1e2a1f", muted: "#66735f", border: "#dde4d2",
      good: "#006300", warning: "#734500", bad: "#8e2626",
      charts: ["#2d6a4f", "#52b788", "#a3b43c", "#7a5c3e", "#d99a2b", "#2b8c8c", "#8a8f85", "#a8415b"],
    },
    dark: {
      ground: "#0e130e", card: "#192019", text: "#f0efec", muted: "#898781", border: "#272726",
      good: "#0ca30c", warning: "#db9300", bad: "#ec7e7e",
      charts: ["#488166", "#72d0a2", "#d8e983", "#917356", "#f1b454", "#4ea4a4", "#a3a79e", "#c05c73"],
    },
  },
};

/** Bytes of text a dashboard holds, roughly. */
export function dashboardSize(d: Dashboard): number {
  return JSON.stringify(d).length;
}

export function describeSource(source: Source): string {
  switch (source.kind) {
    case "file":
      return `Attached file · ${source.name}`;
    case "sheet":
      return `Karli Sheet${source.sheet ? ` · ${source.sheet}` : ""}${source.range ? ` · ${source.range}` : ""}`;
    case "store":
      return "Saved on this page";
  }
}
