import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DOMPurify from "dompurify";
import {
  Book,
  ChartBar,
  ChatCircle,
  Check,
  CheckCircle,
  Clock,
  Cloud,
  Code,
  Database,
  Gear,
  Globe,
  GraduationCap,
  Handshake,
  House,
  Key,
  Lightbulb,
  Lightning,
  Link,
  Lock,
  MagnifyingGlass,
  PaperPlaneTilt,
  Play,
  Pulse,
  SealCheck,
  Star,
  ThumbsUp,
  Toolbox,
  Users,
  Warning,
  Wrench,
  type Icon,
} from "@phosphor-icons/react";
import {
  SLIDE_HEIGHT,
  escapeText,
  isAllowedFontHref,
  isSlideSkipped,
  sanitizeDeckCss,
  slideWidth,
  withSectionId,
  type DeckFont,
  type DeckSize,
  type SlideDeck,
} from "./slidesModel";
import { connectorGeometry, pointsAttr } from "./slidesConnectors";

/* ------------------------------------------------------------- sanitizer */

const FORBID_TAGS = [
  "script", "style", "iframe", "object", "embed", "form", "input", "button", "textarea",
  "select", "option", "link", "meta", "base", "video", "audio", "source", "canvas",
  "foreignObject", "template", "frame", "frameset",
];

/* ---------------------------------------------------------------- embeds */

/** Claude's limits for `<x-embed>`: a small live page, pinned, at most 8 per slide. */
export const MAX_EMBED_CHARS = 16 * 1024;
export const MAX_EMBEDS_PER_SLIDE = 8;
const EMBED_ATTR = "data-karli-embed";
/** Frame name the main process uses to keep embeds from navigating anywhere. */
export const EMBED_FRAME_NAME = "karli-embed";
const EMBED_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

function decodeEmbed(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Moves each `<x-embed>` page out of the markup and into an encoded attribute, so the sanitizer
 * never sees (or keeps) its scripts as slide content. Only pinned embeds that are direct children
 * of the section survive, within the size and count limits.
 */
function extractEmbeds(html: string): string {
  if (!/<x-embed/i.test(html)) return html;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  let kept = 0;
  for (const el of Array.from(tpl.content.querySelectorAll("x-embed"))) {
    const parent = el.parentNode;
    const direct = parent === tpl.content || (parent instanceof Element && parent.tagName === "SECTION");
    const raw = el.hasAttribute(EMBED_ATTR) ? decodeEmbed(el.getAttribute(EMBED_ATTR)) : el.innerHTML;
    if (!direct || raw === null || raw.length > MAX_EMBED_CHARS || /<\/x-embed/i.test(raw) || kept >= MAX_EMBEDS_PER_SLIDE) {
      el.remove();
      continue;
    }
    kept += 1;
    el.replaceChildren();
    el.setAttribute(EMBED_ATTR, encodeURIComponent(raw));
  }
  return tpl.innerHTML;
}

/** The sandboxed page for one embed: no network, no fonts but data: ones, transparent until painted. */
export function embedSrcdoc(raw: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EMBED_CSP}"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}</style></head><body>${raw}</body></html>`;
}

/** An unattached iframe for an embed (it loads only once it is put in a live document). */
function makeEmbedFrame(raw: string): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.setAttribute("name", EMBED_FRAME_NAME);
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("csp", EMBED_CSP);
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("tabindex", "-1");
  frame.setAttribute("title", "Live embed");
  frame.setAttribute("srcdoc", embedSrcdoc(raw));
  return frame;
}

/**
 * The stored form of a sanitized slide: each embed's page goes back inside its `<x-embed>` tag
 * (Claude's format), so Karli and teammates read and edit it as plain HTML.
 */
export function toStoredSlideHtml(sanitized: string): string {
  if (!sanitized.includes(EMBED_ATTR)) return sanitized;
  const tpl = document.createElement("template");
  tpl.innerHTML = sanitized;
  const pages: string[] = [];
  const token = `karli-embed-${Math.random().toString(36).slice(2)}-`;
  for (const el of Array.from(tpl.content.querySelectorAll(`x-embed[${EMBED_ATTR}]`))) {
    const raw = decodeEmbed(el.getAttribute(EMBED_ATTR)) ?? "";
    el.removeAttribute(EMBED_ATTR);
    el.textContent = `${token}${pages.length}`;
    pages.push(raw);
  }
  let out = tpl.innerHTML;
  pages.forEach((raw, i) => {
    out = out.replace(`${token}${i}`, () => raw);
  });
  return out;
}

let hooksInstalled = false;
function installHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
    const name = data.attrName;
    const value = data.attrValue ?? "";
    // Inline styles may not fetch anything.
    if (name === "style" && /url\s*\(|expression\s*\(|@import/i.test(value)) {
      data.attrValue = value.replace(/url\s*\([^)]*\)/gi, "none").replace(/expression\s*\(/gi, "(").replace(/@import/gi, "");
    }
    if (name === "src" && (node as Element).tagName?.toLowerCase() === "img") {
      if (!/^(data:image\/(png|jpe?g|gif|webp);base64,|https:\/\/)/i.test(value.trim())) data.keepAttr = false;
    }
    if ((name === "href" || name === "xlink:href") && (node as Element).tagName?.toLowerCase() !== "a") {
      // SVG references stay local (#id) only.
      if (!value.trim().startsWith("#")) data.keepAttr = false;
    }
    if (name === "srcset") data.keepAttr = false;
  });
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if ((node as Element).tagName?.toLowerCase() === "a") {
      const href = (node as Element).getAttribute("href") ?? "";
      if (!/^(https?:|mailto:)/i.test(href)) (node as Element).removeAttribute("href");
    }
  });
}

/**
 * Sanitizes one slide (AI- or teammate-written HTML) into exactly one `<section id>`:
 * no scripts, handlers, frames, styles blocks or remote fetches beyond https images.
 */
export function sanitizeSlideHtml(html: string, id: string): string {
  installHooks();
  const clean = DOMPurify.sanitize(extractEmbeds(html.slice(0, 400_000)), {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    ADD_TAGS: ["section", "aside", "x-shape", "x-icon", "x-connector", "x-embed"],
    ADD_ATTR: ["kind", "name", "x1", "y1", "x2", "y2", "head", "head-start", "head-end", "route", "from", "hidden", "lang", "dir"],
    FORBID_TAGS,
    ALLOW_DATA_ATTR: true,
    CUSTOM_ELEMENT_HANDLING: {
      tagNameCheck: /^x-(shape|icon|connector|embed)$/,
      attributeNameCheck: /^(kind|name|x1|y1|x2|y2|head|head-start|head-end|route|from|style|class|id)$/,
      allowCustomizedBuiltInElements: false,
    },
  });
  const tpl = document.createElement("template");
  tpl.innerHTML = clean;
  const sections = Array.from(tpl.content.children).filter((c) => c.tagName === "SECTION");
  let section: Element;
  if (sections.length === 1 && tpl.content.children.length === 1) {
    section = sections[0]!;
  } else {
    section = document.createElement("section");
    const first = sections[0];
    if (first) {
      for (const attr of Array.from(first.attributes)) section.setAttribute(attr.name, attr.value);
      section.innerHTML = first.innerHTML;
    } else {
      section.innerHTML = tpl.innerHTML;
    }
  }
  section.setAttribute("id", id);
  return section.outerHTML;
}

/* -------------------------------------------------------------- reading */

function parseSection(html: string): HTMLElement | null {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  return tpl.content.querySelector("section");
}

export function getSlideNotes(html: string): string {
  const section = parseSection(html);
  const aside = section ? Array.from(section.children).find((c) => c.tagName === "ASIDE") : null;
  return aside?.textContent?.trim() ?? "";
}

export function setSlideNotes(html: string, notes: string): string {
  const section = parseSection(html);
  if (!section) return html;
  for (const a of Array.from(section.children)) if (a.tagName === "ASIDE") a.remove();
  const text = notes.trim().slice(0, 4000);
  if (text) {
    const aside = document.createElement("aside");
    aside.textContent = text;
    section.appendChild(aside);
  }
  return section.outerHTML;
}

/** First heading (else first text) cut to ~60 characters, like Claude's slideTitle. */
export function getSlideTitle(html: string): string {
  const section = parseSection(html);
  if (!section) return "";
  const heading = section.querySelector("h1, h2, h3");
  const text = (heading?.textContent || firstText(section)).replace(/\s+/g, " ").trim();
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function firstText(section: Element): string {
  for (const el of Array.from(section.querySelectorAll("p, li, td, th"))) {
    if (el.closest("aside")) continue;
    const t = el.textContent?.trim();
    if (t) return t;
  }
  return "";
}

/* ---------------------------------------------------------- serializing */

const TRANSIENT_ATTRS = ["contenteditable", "data-karli-element-id", "data-karli-element-label", "data-karli-sel", "spellcheck"];

function stripTransient(clone: HTMLElement): void {
  for (const el of [clone, ...Array.from(clone.querySelectorAll("*"))]) {
    for (const a of TRANSIENT_ATTRS) el.removeAttribute(a);
    if (el instanceof HTMLElement && el.getAttribute("style") === "") el.removeAttribute("style");
  }
  // Drawn connector lines and embed frames are rebuilt on every render.
  for (const el of Array.from(clone.querySelectorAll("x-icon, x-connector, x-embed"))) el.replaceChildren();
}

/** Serializes the live section from a slide's shadow root, minus editor-only marks (stored form). */
export function serializeLiveSection(root: ShadowRoot | null, id: string): string | null {
  const section = root?.querySelector("section");
  if (!section) return null;
  const clone = section.cloneNode(true) as HTMLElement;
  stripTransient(clone);
  return toStoredSlideHtml(sanitizeSlideHtml(withSectionId(clone.outerHTML, id), id));
}

/* ---------------------------------------------------------- element refs */

const TEXT_TAGS = new Set(["H1", "H2", "H3", "P"]);
const ATOM_TAGS = new Set(["IMG", "TABLE", "HR", "X-SHAPE", "X-ICON", "X-CONNECTOR", "X-EMBED", "UL", "OL"]);

function isPainted(el: Element): boolean {
  const cs = getComputedStyle(el);
  const bg = cs.backgroundColor;
  const hasBg = bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
  const hasBorder = ["Top", "Right", "Bottom", "Left"].some(
    (s) => parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) > 0,
  );
  return hasBg || hasBorder || cs.boxShadow !== "none" || cs.backgroundImage !== "none";
}

/** The selectable box under a click: a text block, list, image, shape, table or painted card. */
export function resolveSelectable(target: Element | null): HTMLElement | null {
  const pinned = target?.closest?.("x-connector, x-embed");
  if (pinned) return pinned as HTMLElement;
  let el: Element | null = target;
  while (el && el.tagName !== "SECTION") {
    if (el.tagName === "svg" || el.tagName === "SVG") return el as HTMLElement;
    if (el instanceof SVGElement) {
      el = el.ownerSVGElement ?? el.parentElement;
      continue;
    }
    if (el.tagName === "LI") {
      el = el.closest("ul, ol");
      continue;
    }
    if (TEXT_TAGS.has(el.tagName) || ATOM_TAGS.has(el.tagName)) return el as HTMLElement;
    if (el.tagName === "DIV" && isPainted(el)) return el as HTMLElement;
    el = el.parentElement;
  }
  return null;
}

/** `slideId/2/0` — child indexes from the section down to the element. */
export function elementPath(slideId: string, el: Element): string {
  const parts: number[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName !== "SECTION") {
    const parent: Element | null = cur.parentElement;
    if (!parent) break;
    parts.unshift(Array.from(parent.children).indexOf(cur));
    cur = parent;
  }
  return [slideId, ...parts].join("/");
}

export function elementLabel(el: Element): string {
  const tag = el.tagName.toUpperCase();
  if (tag === "IMG") {
    const alt = el.getAttribute("alt");
    return alt ? `Image — ${alt.slice(0, 40)}` : "Image";
  }
  if (tag === "X-ICON") return `Icon — ${el.getAttribute("name") ?? ""}`.trim();
  if (tag === "X-SHAPE") return `Shape — ${el.getAttribute("kind") ?? "rect"}`;
  if (tag === "X-CONNECTOR") return "Connector";
  if (tag === "X-EMBED") return "Live embed";
  if (tag === "SVG") return el.getAttribute("aria-label") ? `Drawing — ${el.getAttribute("aria-label")}` : "Drawing";
  if (tag === "TABLE") {
    const rows = el.querySelectorAll("tr");
    return `Table ${rows.length}×${rows[0]?.children.length ?? 0}`;
  }
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!text) return tag === "DIV" ? "Box" : "Empty text";
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

export function isTextEditable(el: Element): boolean {
  return TEXT_TAGS.has(el.tagName) || el.tagName === "UL" || el.tagName === "OL";
}

/* ----------------------------------------------- connectors & live embeds */

const SVG_NS = "http://www.w3.org/2000/svg";
/** Each painted connector's line box (container px), for selection outlines and snapping. */
const connectorBoxes = new WeakMap<Element, { x: number; y: number; w: number; h: number }>();

function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Draws one `<x-connector>` as an SVG line (with heads) inside it, sized to its containing box. */
export function paintConnector(el: HTMLElement): void {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const cs = getComputedStyle(el);
  const border = parseFloat(cs.borderTopWidth) || 0;
  const stroke = Math.min(32, border || 2);
  const style = cs.borderTopStyle;
  const geo = connectorGeometry(
    {
      x1: el.getAttribute("x1"),
      y1: el.getAttribute("y1"),
      x2: el.getAttribute("x2"),
      y2: el.getAttribute("y2"),
      head: el.getAttribute("head"),
      headStart: el.getAttribute("head-start"),
      headEnd: el.getAttribute("head-end"),
      route: el.getAttribute("route"),
    },
    w,
    h,
    stroke,
  );
  const svg = svgEl("svg", { width: String(Math.max(1, w)), height: String(Math.max(1, h)), "aria-hidden": "true" });
  (svg as SVGSVGElement).style.left = `${-border}px`;
  (svg as SVGSVGElement).style.top = `${-border}px`;
  const g = svgEl("g", { "data-karli-conn-vis": "" });
  const line: Record<string, string> = {
    points: pointsAttr(geo.line),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": String(stroke),
    "stroke-linejoin": "round",
    "stroke-linecap": style === "dotted" ? "round" : "butt",
  };
  if (style === "dashed") line["stroke-dasharray"] = `${stroke * 3} ${stroke * 2}`;
  if (style === "dotted") line["stroke-dasharray"] = `0 ${stroke * 2}`;
  g.appendChild(svgEl("polyline", line));
  for (const head of geo.heads) {
    const [tip, a, b] = head.points;
    if (head.kind === "filled") {
      g.appendChild(svgEl("polygon", { points: pointsAttr([tip, a, b]), fill: "currentColor" }));
    } else {
      g.appendChild(
        svgEl("polyline", {
          points: pointsAttr([a, tip, b]),
          fill: "none",
          stroke: "currentColor",
          "stroke-width": String(stroke),
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }),
      );
    }
  }
  svg.appendChild(g);
  svg.appendChild(
    svgEl("polyline", {
      class: "karli-conn-hit",
      points: pointsAttr(geo.route),
      fill: "none",
      stroke: "transparent",
      "stroke-width": String(Math.max(18, stroke + 14)),
    }),
  );
  el.replaceChildren(svg);
  connectorBoxes.set(el, geo.box);
}

export function paintConnectors(root: ParentNode): void {
  for (const el of Array.from(root.querySelectorAll("x-connector"))) paintConnector(el as HTMLElement);
}

/** A connector's two ends in client (screen) px, plus the container's origin and px→screen factor. */
export function connectorEnds(
  el: HTMLElement,
): { a: { x: number; y: number }; b: { x: number; y: number }; origin: { x: number; y: number }; k: number } | null {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (w <= 0) return null;
  const r = el.getBoundingClientRect();
  const k = r.width / w;
  const geo = connectorGeometry(
    { x1: el.getAttribute("x1"), y1: el.getAttribute("y1"), x2: el.getAttribute("x2"), y2: el.getAttribute("y2"), head: "none", route: "straight" },
    w,
    h,
  );
  const [a, b] = [geo.route[0]!, geo.route[geo.route.length - 1]!];
  return {
    a: { x: r.left + a.x * k, y: r.top + a.y * k },
    b: { x: r.left + b.x * k, y: r.top + b.y * k },
    origin: { x: r.left, y: r.top },
    k,
  };
}

/**
 * Folds a connector's `translate(…)` (from dragging it) into its x1/y1/x2/y2, so the saved
 * slide keeps Claude's plain coordinate form. % coordinates stay %.
 */
export function bakeConnectorOffset(el: HTMLElement): boolean {
  const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(el.style.transform || "");
  if (!m) return false;
  const tx = Number(m[1]);
  const ty = Number(m[2]);
  const w = el.offsetWidth || 1;
  const h = el.offsetHeight || 1;
  const shift = (name: string, by: number, size: number) => {
    const v = (el.getAttribute(name) ?? "0").trim();
    if (v.endsWith("%")) {
      const pct = (parseFloat(v) || 0) + (by / size) * 100;
      el.setAttribute(name, `${Math.round(pct * 100) / 100}%`);
    } else {
      el.setAttribute(name, String(Math.round((parseFloat(v) || 0) + by)));
    }
  };
  shift("x1", tx, w);
  shift("x2", tx, w);
  shift("y1", ty, h);
  shift("y2", ty, h);
  el.style.transform = (el.style.transform || "").replace(/translate\([^)]*\)\s*/g, "").trim();
  if (!el.style.transform) el.style.removeProperty("transform");
  paintConnector(el);
  return true;
}

/** Puts each embed's sandboxed frame in place (live views only). */
function mountEmbeds(root: ParentNode): void {
  for (const el of Array.from(root.querySelectorAll(`x-embed[${EMBED_ATTR}]`))) {
    const raw = decodeEmbed(el.getAttribute(EMBED_ATTR));
    if (raw === null) continue;
    el.replaceChildren(makeEmbedFrame(raw));
  }
}

/** Builds what plain HTML can't show by itself: connector lines and live embeds. */
export function hydrateSlide(root: ParentNode, opts: { embeds?: boolean } = {}): void {
  paintConnectors(root);
  if (opts.embeds !== false) mountEmbeds(root);
}

/** Where an element shows on screen: a connector's line, not the whole box it is drawn in. */
export function visualRect(el: Element): DOMRect {
  const r = el.getBoundingClientRect();
  if (el.tagName === "X-CONNECTOR") {
    const box = connectorBoxes.get(el);
    const ow = (el as HTMLElement).offsetWidth;
    if (box && ow > 0) {
      const k = r.width / ow;
      return new DOMRect(r.left + box.x * k, r.top + box.y * k, Math.max(1, box.w * k), Math.max(1, box.h * k));
    }
  }
  return r;
}

/* -------------------------------------------------------------- icons */

const ICONS: Record<string, Icon> = {
  Activity: Pulse, Book, Chart: ChartBar, Chat: ChatCircle, Check, CheckCircle, Clock, Cloud, Code,
  Database, Globe, GraduationCap, Home: House, Key, Lightbulb, Lightning, Link, Lock,
  PaperPlane: PaperPlaneTilt, Play, Search: MagnifyingGlass, Settings: Gear, Star, ThumbsUp,
  Tool: Toolbox, Trust: Handshake, Users, Verified: SealCheck, Warning, Wrench,
};

let iconCss: string | null = null;
/**
 * One mask rule per supported `<x-icon name>`, rendered once from Phosphor. Static markup
 * rendering is synchronous everywhere (a `flushSync` render inside an effect is skipped).
 */
function getIconCss(): string {
  if (iconCss !== null) return iconCss;
  const rules: string[] = [];
  for (const [name, Cmp] of Object.entries(ICONS)) {
    let svg = renderToStaticMarkup(<Cmp size={256} weight="regular" color="#000" />);
    if (!svg.includes("xmlns=")) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    const uri = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
    rules.push(`x-icon[name="${name}"]{-webkit-mask-image:${uri};mask-image:${uri}}`);
  }
  iconCss = rules.join("\n");
  return iconCss;
}

/* ------------------------------------------------------------ base css */

const BASE_CSS = `
:host { all: initial; display: block; }
.karli-deck { position: relative; overflow: hidden; height: ${SLIDE_HEIGHT}px; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
.karli-deck > section { position: relative; box-sizing: border-box; width: 100%; height: 100%; margin: 0; overflow: hidden; }
:where(.karli-deck > section) { display: block; }
:where(.karli-deck > section[hidden]) { display: block; }
h1, h2, h3, p, ul, ol, table, figure { margin: 0; }
h1 { font-size: 96px; font-weight: 600; } h2 { font-size: 64px; font-weight: 600; }
h3 { font-size: 44px; font-weight: 600; } p { font-size: 32px; font-weight: 400; }
aside { display: none !important; }
img { display: block; max-width: none; }
table { border-collapse: collapse; }
th, td { padding: 0.35em 0.6em; border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent); text-align: left; }
th { font-weight: 600; }
x-shape { display: block; }
:where(x-shape[kind="rounded"]) { border-radius: 24px; }
:where(x-shape[kind="ellipse"]) { border-radius: 50%; }
x-shape[kind="diamond"] { clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
x-shape[kind="arrow-right"] { clip-path: polygon(0 30%, 60% 30%, 60% 0, 100% 50%, 60% 100%, 60% 70%, 0 70%); }
x-shape[kind="arrow-left"] { clip-path: polygon(100% 30%, 40% 30%, 40% 0, 0 50%, 40% 100%, 40% 70%, 100% 70%); }
x-shape[kind="arrow-up"] { clip-path: polygon(30% 100%, 30% 40%, 0 40%, 50% 0, 100% 40%, 70% 40%, 70% 100%); }
x-shape[kind="arrow-down"] { clip-path: polygon(30% 0, 30% 60%, 0 60%, 50% 100%, 100% 60%, 70% 60%, 70% 0); }
x-shape[kind="line"] { height: 0 !important; background: none !important; border-top: 4px solid currentColor; }
x-icon { display: inline-block; width: 64px; height: 64px; background: currentColor; -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-position: center; mask-position: center; }
x-connector { position: absolute !important; inset: 0 !important; display: block !important; box-sizing: border-box !important; width: auto !important; height: auto !important; margin: 0 !important; padding: 0 !important; border: 2px solid; border-color: transparent !important; background: none !important; pointer-events: none; overflow: visible; }
x-connector > svg { position: absolute; overflow: visible; pointer-events: none; }
.karli-deck[data-mode="edit"] x-connector .karli-conn-hit { pointer-events: stroke; cursor: move; }
x-embed { display: block; position: absolute; width: 480px; height: 270px; overflow: hidden; }
x-embed > iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; background: transparent; }
.karli-deck[data-mode="edit"] *, .karli-deck[data-mode="thumb"] * { animation: none !important; transition: none !important; }
:where(.karli-deck[data-mode="present"] .fragment:not(.visible)) { opacity: 0; }
:where(.karli-deck[data-mode="present"] .fragment) { transition: opacity 0.3s ease, transform 0.3s ease; }
.karli-deck [contenteditable="true"] { outline: none; cursor: text; }
`;

const DECK_FONT_LINKS = new Set<string>();
export function useDeckFonts(fonts: DeckFont[]): void {
  React.useEffect(() => {
    for (const f of fonts) {
      if (!isAllowedFontHref(f.href) || DECK_FONT_LINKS.has(f.href)) continue;
      DECK_FONT_LINKS.add(f.href);
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = f.href;
      link.referrerPolicy = "no-referrer";
      document.head.appendChild(link);
    }
  }, [fonts]);
}

/* ------------------------------------------------------------ SlideView */

export type SlideViewMode = "thumb" | "edit" | "present";

export interface SlideViewProps {
  slideId: string;
  html: string;
  css: string;
  size: DeckSize;
  /** Rendered width in CSS px; height follows the deck's aspect ratio. */
  width: number;
  mode: SlideViewMode;
  /** Present mode: how many `.fragment`s are revealed. */
  fragmentStep?: number;
  className?: string;
  /** Called after the slide's DOM is (re)built, with its shadow root. */
  onRender?: (root: ShadowRoot, section: HTMLElement | null) => void;
}

/**
 * Renders one slide at its native 1920×1080 (or 1440×1080) size inside a shadow root, scaled
 * to `width`. The shadow root keeps deck CSS from leaking into the app and app CSS out of
 * the slide; the sanitizer keeps scripts and remote fetches out.
 */
export const SlideView = React.memo(function SlideView({
  slideId,
  html,
  css,
  size,
  width,
  mode,
  fragmentStep,
  className,
  onRender,
}: SlideViewProps): React.ReactElement {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const rootRef = React.useRef<ShadowRoot | null>(null);
  const onRenderRef = React.useRef(onRender);
  onRenderRef.current = onRender;
  const nativeW = slideWidth(size);
  const scale = width / nativeW;

  const deckCss = React.useMemo(() => sanitizeDeckCss(css), [css]);
  const cleanHtml = React.useMemo(() => sanitizeSlideHtml(html, slideId), [html, slideId]);

  React.useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const root = rootRef.current ?? host.attachShadow({ mode: "open" });
    rootRef.current = root;
    root.innerHTML = `<style>${BASE_CSS}\n${getIconCss()}\n${deckCss}</style><div class="karli-deck" data-mode="${mode}" style="width:${nativeW}px">${cleanHtml}</div>`;
    hydrateSlide(root);
    const section = root.querySelector("section");
    onRenderRef.current?.(root, section);
  }, [cleanHtml, deckCss, mode, nativeW]);

  React.useEffect(() => {
    if (mode !== "present") return;
    const root = rootRef.current;
    if (!root) return;
    const frags = orderedFragments(root);
    frags.forEach((f, i) => {
      f.el.classList.toggle("visible", i < (fragmentStep ?? 0));
      f.el.classList.toggle("current-fragment", i === (fragmentStep ?? 0) - 1);
    });
  }, [mode, fragmentStep, cleanHtml]);

  return (
    <div
      className={className}
      style={{ width, height: SLIDE_HEIGHT * scale, position: "relative", overflow: "hidden" }}
    >
      <div
        ref={hostRef}
        style={{
          width: nativeW,
          height: SLIDE_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          position: "absolute",
          left: 0,
          top: 0,
        }}
      />
    </div>
  );
});

/** Fragment click-steps in reveal.js order: indexed ones first (lowest first), then file order. */
export function orderedFragments(root: ParentNode): Array<{ el: Element; step: number }> {
  const all = Array.from(root.querySelectorAll(".fragment"));
  const indexed = all
    .map((el, i) => ({ el, i, idx: Number(el.getAttribute("data-fragment-index")) }))
    .sort((a, b) => {
      const ai = Number.isFinite(a.idx) && a.el.hasAttribute("data-fragment-index") ? a.idx : Infinity;
      const bi = Number.isFinite(b.idx) && b.el.hasAttribute("data-fragment-index") ? b.idx : Infinity;
      return ai === bi ? a.i - b.i : ai - bi;
    });
  return indexed.map((f, step) => ({ el: f.el, step }));
}

export function countFragmentSteps(html: string): number {
  const section = parseSection(html);
  return section ? section.querySelectorAll(".fragment").length : 0;
}

/* -------------------------------------------------------- export document */

export interface DeckDocumentOptions {
  /** "print": one slide per page at its native size (for PDF and images). "web": slides stacked on a dark page. */
  target: "print" | "web";
  /** Print speaker notes under each slide (print target only). */
  includeNotes?: boolean;
  /** Only these slides (in deck order). Default: every slide that isn't skipped. */
  slideIds?: string[];
  /** Adds the CSS the main process's capture window uses to photograph pages and single objects. */
  capture?: boolean;
  /** Called with each slide laid out off-screen, before it is copied into the document. */
  prepare?: (section: HTMLElement, slideId: string) => void;
}

/** Height of the notes band under each slide when printing with notes. */
export const PRINT_NOTES_HEIGHT = 520;

/**
 * Lays one slide out off-screen exactly as the editor does (connectors drawn, embeds left as
 * placeholders), runs `fn` on its section, then removes it.
 */
export function withOffscreenSlide<T>(deck: SlideDeck, slide: { id: string; html: string }, fn: (section: HTMLElement) => T): T {
  const w = slideWidth(deck.size);
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-100000px;top:0;width:${w}px;height:${SLIDE_HEIGHT}px;pointer-events:none;`;
  document.body.appendChild(host);
  try {
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${BASE_CSS}\n${getIconCss()}\n${sanitizeDeckCss(deck.css)}</style><div class="karli-deck" data-mode="thumb" style="width:${w}px">${sanitizeSlideHtml(slide.html, slide.id)}</div>`;
    hydrateSlide(root, { embeds: false });
    const section = root.querySelector("section") as HTMLElement;
    return fn(section);
  } finally {
    host.remove();
  }
}

/** A laid-out section as static HTML: connector lines kept, embeds as sandboxed frames. */
function exportSectionHtml(section: HTMLElement): string {
  const clone = section.cloneNode(true) as HTMLElement;
  for (const el of [clone, ...Array.from(clone.querySelectorAll("*"))]) {
    for (const a of TRANSIENT_ATTRS) el.removeAttribute(a);
  }
  for (const el of Array.from(clone.querySelectorAll(`x-embed[${EMBED_ATTR}]`))) {
    const raw = decodeEmbed(el.getAttribute(EMBED_ATTR));
    el.removeAttribute(EMBED_ATTR);
    el.replaceChildren(...(raw === null ? [] : [makeEmbedFrame(raw)]));
  }
  return clone.outerHTML;
}

const CAPTURE_CSS = `html,body{background:transparent!important}
body[data-cap="page"] .karli-export-page{background:#fff}
body[data-cap="el"] .karli-export-page,body[data-cap="el"] .karli-export-page *{visibility:hidden!important}
body[data-cap="el"] [data-karli-cap],body[data-cap="el"] [data-karli-cap] *{visibility:visible!important}
body[data-cap="el"] [data-karli-cap] [data-karli-own],body[data-cap="el"] [data-karli-cap] [data-karli-own] *{visibility:hidden!important}
body[data-cap="bg"] .karli-export-page section *{visibility:hidden!important}`;

/**
 * A standalone HTML document of the deck, built from the same sanitized slide HTML, base CSS,
 * icon masks and deck CSS the editor renders. Skipped slides are left out; builds show fully.
 */
export function buildDeckDocument(deck: SlideDeck, title: string, opts: DeckDocumentOptions): string {
  const w = slideWidth(deck.size);
  const withNotes = opts.target === "print" && Boolean(opts.includeNotes);
  const pageH = SLIDE_HEIGHT + (withNotes ? PRINT_NOTES_HEIGHT : 0);
  const fonts = deck.fonts
    .filter((f) => isAllowedFontHref(f.href))
    .map((f) => `<link rel="stylesheet" href="${escapeText(f.href)}" referrerpolicy="no-referrer">`)
    .join("\n");
  const wanted = opts.slideIds ? new Set(opts.slideIds) : null;
  const slides = deck.slides.filter((s) => (wanted ? wanted.has(s.id) : !isSlideSkipped(s.html)));
  const pages = slides
    .map((s, i) => {
      const sectionHtml = withOffscreenSlide(deck, s, (section) => {
        opts.prepare?.(section, s.id);
        return exportSectionHtml(section);
      });
      const slide = `<div class="karli-deck" data-mode="thumb" style="width:${w}px">${sectionHtml}</div>`;
      const attrs = `class="karli-export-page" data-page-index="${i}"`;
      if (!withNotes) return `<div ${attrs}>${slide}</div>`;
      const notes = getSlideNotes(s.html);
      return `<div ${attrs}>${slide}<div class="karli-export-notes">${notes ? escapeText(notes) : '<span class="karli-export-empty">No speaker notes</span>'}</div></div>`;
    })
    .join("\n");
  const pageCss =
    opts.target === "print"
      ? `@page{size:${w}px ${pageH}px;margin:0}
html,body{margin:0;padding:0;background:#fff}
.karli-export-page{width:${w}px;height:${pageH}px;overflow:hidden;break-after:page;page-break-after:always}
.karli-export-page:last-child{break-after:auto;page-break-after:auto}`
      : `html,body{margin:0}body{background:#111;padding:24px;display:flex;flex-direction:column;align-items:center;gap:24px}
.karli-export-page{width:${w}px;box-shadow:0 8px 32px rgba(0,0,0,.4)}
@media print{body{background:none;padding:0;gap:0}.karli-export-page{box-shadow:none;break-after:page}@page{size:${w}px ${SLIDE_HEIGHT}px;margin:0}}`;
  const notesCss = withNotes
    ? `.karli-export-notes{box-sizing:border-box;height:${PRINT_NOTES_HEIGHT}px;padding:56px 128px;border-top:2px solid #e6e4de;background:#fff;color:#1f1f1f;font:400 30px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;white-space:pre-wrap;overflow:hidden}
.karli-export-empty{color:#9a978f}`
    : "";
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeText(title || "Presentation")}</title>
${fonts}
<style>${BASE_CSS}
${getIconCss()}
${pageCss}
${notesCss}
${sanitizeDeckCss(deck.css)}
${opts.capture ? CAPTURE_CSS : ""}</style></head>
<body>${pages}</body></html>`;
}
