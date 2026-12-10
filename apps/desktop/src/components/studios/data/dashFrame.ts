import d3Source from "d3-bundle?raw";
import { READY_LOOKS, type Look, type LookTheme } from "@karli/dashboard";
import runtimeSource from "./dashRuntime.js?raw";

/** Karli's own look: the emerald accent first, then hues far from it and from each other. */
export const KARLI_LOOK: { light: Required<LookTheme>; dark: Required<LookTheme> } = {
  light: {
    ground: "#f6f7f9",
    card: "#ffffff",
    text: "#14161a",
    muted: "#5c6270",
    border: "#e3e5ea",
    good: "#0f7a3d",
    warning: "#a35a00",
    bad: "#c02626",
    charts: ["#0e9f84", "#3b6fd8", "#e07b39", "#8a5cd1", "#d1477a", "#b8971b", "#2b98b8", "#6b7280"],
  },
  dark: {
    ground: "#141518",
    card: "#1c1d22",
    text: "#f3f4f6",
    muted: "#9aa0ac",
    border: "#2b2d33",
    good: "#34c46b",
    warning: "#f0a43a",
    bad: "#f47272",
    charts: ["#18b89b", "#6d9bf2", "#f29a5e", "#a985ea", "#ee7aa2", "#dcc04f", "#52bfdc", "#a1a7b3"],
  },
};

const FONT_SANS = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, sans-serif`;
const FONT_SERIF = `"New York", "Iowan Old Style", Charter, "Source Serif Pro", Georgia, serif`;
const FONT_MONO = `"SF Mono", "JetBrains Mono", ui-monospace, monospace`;

/** The look a dashboard wears, with the person's chart-colour and page choices over it. */
function themes(look: Look | undefined): { light: LookTheme; dark: LookTheme } {
  const palette = look?.tweaks?.palette;
  const light: LookTheme = { ...(look?.light ?? {}) };
  const dark: LookTheme = { ...(look?.dark ?? {}) };
  if (palette === "Clay" || palette === "Ocean" || palette === "Meadow") {
    light.charts = READY_LOOKS[palette].light!.charts;
    dark.charts = READY_LOOKS[palette].dark!.charts;
  }
  if (look?.tweaks?.page === "white") {
    light.ground = "#ffffff";
    light.card = "#ffffff";
  }
  return { light, dark };
}

function themeVars(t: Required<LookTheme>, own: LookTheme | undefined, dark: boolean): string {
  const v = { ...t, ...Object.fromEntries(Object.entries(own ?? {}).filter(([, x]) => x !== undefined)) } as Required<LookTheme>;
  const charts = [...(own?.charts ?? []), ...t.charts.slice((own?.charts ?? []).length)].slice(0, 8);
  while (charts.length < 8) charts.push(charts[charts.length - 8] ?? t.charts[charts.length]!);
  const ground = v.ground;
  return [
    `--color-fg:${v.text}`,
    `--color-fg-muted:${v.muted}`,
    `--color-bg:${ground}`,
    `--color-panel:${v.card}`,
    `--color-border-line:${v.border}`,
    `--color-ok:${v.good}`,
    `--color-warn:${v.warning}`,
    `--color-bad:${v.bad}`,
    ...charts.map((c, i) => `--dash-series-${i + 1}:${c}`),
    `--cds-text-primary:${v.text}`,
    `--cds-text-secondary:${v.muted}`,
    `--cds-chart-grid:color-mix(in srgb, ${v.border} ${dark ? 70 : 80}%, transparent)`,
    `--cds-chart-axis:color-mix(in srgb, ${v.muted} 45%, ${v.border})`,
    `--cds-chart-reference:color-mix(in srgb, ${v.muted} 70%, transparent)`,
    `--cds-chart-muted:color-mix(in srgb, ${v.muted} ${dark ? 45 : 35}%, ${v.card})`,
    `--cds-chart-status-critical:${v.bad}`,
    `--cds-surface-popover:${v.card}`,
    `--cds-border:${v.border}`,
    `--cds-shadow-popover:${dark ? "0 8px 24px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.3)" : "0 8px 24px rgba(0,0,0,.12), 0 2px 6px rgba(0,0,0,.08)"}`,
    `--dash-hot:${dark ? "#6aabf1" : "#257de0"}`,
    `--dash-karli:${dark ? "#18b89b" : "#0e9f84"}`,
    `color-scheme:${dark ? "dark" : "light"}`,
  ].join(";");
}

/** Every token the page may use, for both themes; the frame switches with `data-theme`. */
/** Room the host's floating chrome takes over the page, in CSS pixels. Screen only: print ignores it. */
export interface FrameInsets {
  top: number;
  bottom: number;
}

/** The page's ground colour, so the studio around the frame reads as the same surface. */
export function pageGround(look: Look | undefined, dark: boolean): string {
  const mode = dark ? "dark" : "light";
  return themes(look)[mode].ground ?? KARLI_LOOK[mode].ground;
}

export function tokensCss(look: Look | undefined, insets?: FrameInsets): string {
  const tw = look?.tweaks ?? {};
  const t = themes(look);
  const scale = tw.size === "smaller" ? 0.9 : tw.size === "larger" ? 1.15 : 1;
  const px = (v: string | undefined, fallback: number) => {
    const n = v ? parseFloat(v) * (v.endsWith("rem") ? 16 : 1) : fallback;
    return `${Math.round(n * scale * 10) / 10}px`;
  };
  const radius = typeof tw.corners === "number" ? `${Math.max(0, Math.min(32, tw.corners))}px` : (look?.corners ?? "10px");
  const text = tw.font === "serif" ? FONT_SERIF : tw.font === "mono" ? FONT_MONO : (look?.fonts?.text ?? FONT_SANS);
  const display = tw.font === "mono" ? FONT_MONO : tw.font === "serif" ? FONT_SERIF : (look?.fonts?.display ?? FONT_SERIF);
  const shared = [
    `--font-anthropic-sans:${text}`,
    `--font-anthropic-serif:${display}`,
    `--font-mono:${FONT_MONO}`,
    `--cds-font-size-caption:${px(look?.sizes?.caption, 12)}`,
    `--cds-font-size-body:${px(look?.sizes?.body, 14)}`,
    `--cds-font-size-heading:${px(look?.sizes?.heading, 16)}`,
    `--cds-font-size-title:${px(look?.sizes?.title, 28)}`,
    `--cds-font-weight-medium:550`,
    `--cds-gap-xs:4px`,
    `--cds-gap-sm:8px`,
    `--cds-gap-md:12px`,
    `--cds-gap-lg:16px`,
    `--cds-gap-xl:24px`,
    `--cds-pad-xs:4px`,
    `--cds-pad-sm:8px`,
    `--cds-pad-md:12px`,
    `--cds-pad-lg:16px`,
    `--cds-pad-xl:24px`,
    `--cds-radius:${radius}`,
    `--cds-dur-fast:120ms`,
    `--cds-dur-base:200ms`,
    `--cds-dur-slow:450ms`,
    `--cds-ease-out:cubic-bezier(.165,.84,.44,1)`,
    `--dash-gutter:clamp(12px, 4%, 24px)`,
    `--dash-underline-gap:2px`,
    `--dash-outline-gap:1px`,
    `--karli-inset-top:${Math.max(0, Math.round(insets?.top ?? 0))}px`,
    `--karli-inset-bottom:${Math.max(0, Math.round(insets?.bottom ?? 0))}px`,
  ].join(";");
  return [
    `:root{${shared}}`,
    `:root,:root[data-theme="light"]{${themeVars(KARLI_LOOK.light, t.light, false)}}`,
    `:root[data-theme="dark"]{${themeVars(KARLI_LOOK.dark, t.dark, true)}}`,
    // Print always uses the light colours.
    `@media print{:root[data-theme="dark"]{${themeVars(KARLI_LOOK.light, t.light, false)}}}`,
  ].join("\n");
}

/** What the frame itself styles: the page ground, cards, selects, skeletons, marks, the pencil. */
const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;background:var(--color-bg);color:var(--color-fg)}
body{font-family:var(--font-anthropic-sans);font-size:var(--cds-font-size-body);line-height:1.5;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
#dash-root{padding:var(--dash-gutter);min-height:100vh;position:relative;overflow-wrap:break-word}
@media screen{#dash-root{padding-top:calc(var(--dash-gutter) + var(--karli-inset-top,0px));padding-bottom:calc(var(--dash-gutter) + var(--karli-inset-bottom,0px))}}
#dash-root :where(h1){font-family:var(--font-anthropic-serif);font-weight:400;font-size:var(--cds-font-size-title);line-height:1.15;letter-spacing:-.01em;margin:0 0 var(--cds-gap-sm)}
#dash-root :where(h2){font-size:var(--cds-font-size-heading);font-weight:var(--cds-font-weight-medium);margin:var(--cds-gap-xl) 0 var(--cds-gap-sm)}
#dash-root :where(h3){font-size:var(--cds-font-size-body);font-weight:var(--cds-font-weight-medium);margin:var(--cds-gap-lg) 0 var(--cds-gap-xs)}
#dash-root :where(p){margin:0 0 var(--cds-gap-md)}
#dash-root :where(a){color:var(--dash-series-1)}
#dash-root :where(table){border-collapse:collapse;font-variant-numeric:tabular-nums}
#dash-root :where(th){text-align:left;font-weight:var(--cds-font-weight-medium);color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)}
#dash-root :where(th,td){padding:6px 10px;border-bottom:1px solid var(--color-border-line)}
#dash-root :where(button){font:inherit}
#dash-root svg text{fill:currentColor}
.dash-card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg)}
.dash-select{appearance:none;font:inherit;font-size:var(--cds-font-size-body);color:var(--color-fg);background-color:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);height:32px;padding:0 30px 0 10px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238b91a0' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;cursor:pointer}
.dash-select:focus-visible{outline:2px solid var(--dash-series-1);outline-offset:1px}
.dash-skeleton{position:relative;color:transparent!important;min-height:1em}
.dash-skeleton>*{visibility:hidden}
.dash-skeleton::after{content:"";position:absolute;inset:0;border-radius:calc(var(--cds-radius) / 2);background:linear-gradient(90deg,color-mix(in srgb,var(--color-fg) 6%,transparent) 0%,color-mix(in srgb,var(--color-fg) 11%,transparent) 50%,color-mix(in srgb,var(--color-fg) 6%,transparent) 100%);background-size:200% 100%}
.dash-skeleton:not(:empty):not(:has(*))::after{inset:auto 0 .2em 0;height:.8em;max-width:6em}
@media (prefers-reduced-motion:no-preference){.dash-skeleton::after{animation:dash-shimmer 1.4s ease-in-out infinite}}
@keyframes dash-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
[data-dash-source-state="refreshing"],[data-dash-source-state="stale"]{opacity:.55;transition:opacity var(--cds-dur-base)}
[data-dash-source-state="loading"]:not(.dash-skeleton){opacity:.4}
/* Marks: where each number came from */
.dash-marks-on #dash-root [data-source]{cursor:pointer}
.dash-marks-on #dash-root [data-source][data-dash-figure]{text-decoration:underline dotted color-mix(in srgb,var(--color-fg) 45%,transparent) 1.5px;text-underline-offset:calc(3px + var(--dash-underline-gap))}
.dash-marks-on #dash-root [data-source]:not([data-dash-figure]):not(td){outline:1.5px dotted color-mix(in srgb,var(--color-fg) 32%,transparent);outline-offset:var(--dash-outline-gap);border-radius:2px}
.dash-marks-on #dash-root td[data-source]{text-decoration:underline dotted color-mix(in srgb,var(--color-fg) 40%,transparent) 1.5px;text-underline-offset:4px}
.dash-marks-on #dash-root [data-source][data-dash-figure]:hover,.dash-marks-on #dash-root td[data-source]:hover{text-decoration-style:solid}
.dash-marks-on #dash-root [data-source]:not([data-dash-figure]):not(td):hover{outline-style:solid}
#dash-root .dash-mark-hot{background:color-mix(in srgb,var(--dash-hot) 14%,transparent);outline:1.5px solid var(--dash-hot)!important;outline-offset:var(--dash-outline-gap);border-radius:2px}
#dash-root .dash-mark-selected{outline:2px solid var(--dash-hot)!important;outline-offset:var(--dash-outline-gap);border-radius:2px}
#dash-root .dash-flash{animation:dash-flash 3s var(--cds-ease-out)}
@keyframes dash-flash{0%,55%{background:color-mix(in srgb,var(--dash-karli) 22%,transparent);box-shadow:0 0 0 2px var(--dash-karli)}100%{background:transparent;box-shadow:0 0 0 2px transparent}}
/* The pencil */
.dash-editing #dash-root .dash-editable{border-radius:3px;background:color-mix(in srgb,var(--dash-karli) 9%,transparent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dash-karli) 9%,transparent);cursor:text;outline:none}
.dash-editing #dash-root .dash-editable:hover{background:color-mix(in srgb,var(--dash-karli) 15%,transparent)}
.dash-editing #dash-root .dash-editable:focus{background:transparent;box-shadow:0 0 0 2px var(--dash-karli)}
.dash-editing #dash-root [data-draw]{opacity:.75}
@media print{.dash-skeleton::after{display:none}}
`;

const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const safeScript = (s: string) => s.replace(/<\/(script)/gi, "<\\/$1");

/** The frame's document: no network, the tokens, d3 and the runtime; the page arrives by message. */
export function buildDashSrcDoc(look: Look | undefined, theme: "light" | "dark", insets?: FrameInsets): string {
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><style id="dash-tokens">${tokensCss(look, insets)}</style><style>${BASE_CSS}</style></head><body><div id="dash-root"></div><script>${safeScript(d3Source)}</script><script>${safeScript(runtimeSource)}</script></body></html>`;
}
