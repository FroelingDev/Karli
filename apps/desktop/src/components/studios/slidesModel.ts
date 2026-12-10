/**
 * Slides deck model (pure, DOM-free so it can be unit tested in node).
 *
 * The format follows Claude's Slides artifact: a deck is shared CSS plus one HTML
 * `<section id="…">` per slide on a fixed 1920×1080 canvas (1440×1080 for 4:3), with
 * speaker notes as the slide's last `<aside>`. Karli stores it in `artifact.uiState.deck`.
 */

export type DeckSize = "16:9" | "4:3";

export interface DeckSlide {
  id: string;
  /** Exactly one `<section id="{id}" …>…</section>`. */
  html: string;
}

export interface DeckSection {
  id: string;
  /** One sentence shown on the section's divider. */
  description: string;
  /** Id of the section's first slide. */
  start: string;
}

export interface DeckFont {
  family: string;
  /** Only `https://fonts.googleapis.com/css2?…` links are honoured. */
  href: string;
}

export interface SlideDeck {
  v: 1;
  size: DeckSize;
  /** Rules and `--variables` every slide shares. */
  css: string;
  fonts: DeckFont[];
  sections: DeckSection[];
  slides: DeckSlide[];
}

export const SLIDE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const SLIDE_HEIGHT = 1080;
export const MAX_DECK_FONTS = 4;

export function slideWidth(size: DeckSize): number {
  return size === "4:3" ? 1440 : 1920;
}

/* ----------------------------------------------------------------- theme */

export const DEFAULT_DECK_CSS = `.karli-deck {
  --ink: #17181c;
  --paper: #f6f4ef;
  --muted: #5f6470;
  --line: #e2ded5;
  --card: #fffdf8;
  --accent: #d97757;
  --accent-ink: #1b1209;
  --heading: "Space Grotesk", "Inter", -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
  font-family: "Inter", -apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
  color: var(--ink);
}
section {
  background: var(--paper);
  padding: 128px;
  display: flex;
  flex-direction: column;
  gap: 40px;
}
h1, h2, h3 { font-family: var(--heading); letter-spacing: -0.02em; }
h1 { font-size: 128px; line-height: 1.02; font-weight: 600; }
h2 { font-size: 72px; line-height: 1.08; font-weight: 600; }
h3 { font-size: 40px; line-height: 1.2; font-weight: 600; }
p, li { font-size: 32px; line-height: 1.45; }
ul, ol { margin: 0; padding-left: 1.1em; display: flex; flex-direction: column; gap: 16px; }
.kicker { font-size: 24px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; color: var(--accent); }
.muted { color: var(--muted); }
.lead { font-size: 40px; line-height: 1.35; }
section.cover { background: var(--ink); color: var(--paper); justify-content: flex-end; }
section.cover .muted { color: #b8bbc3; }
section.statement { background: var(--accent); color: var(--accent-ink); justify-content: center; }
section.divider { background: var(--ink); color: var(--paper); justify-content: center; }
.cols { display: flex; gap: 64px; flex: 1; }
.cols > div { flex: 1; display: flex; flex-direction: column; gap: 20px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 24px; padding: 40px; display: flex; flex-direction: column; gap: 12px; }
.big { font-family: var(--heading); font-size: 220px; line-height: 1; font-weight: 600; color: var(--accent); }
.quote { font-family: var(--heading); font-size: 72px; line-height: 1.15; font-weight: 500; }
.photo { flex: 1; border-radius: 24px; background: var(--line); }
`;

/* ---------------------------------------------------------------- layouts */

export interface SlideLayout {
  id: string;
  label: string;
  description: string;
  build: (slideId: string) => string;
}

export const SLIDE_LAYOUTS: SlideLayout[] = [
  {
    id: "title",
    label: "Title",
    description: "Cover with a big headline",
    build: (id) =>
      `<section id="${id}" class="cover"><p class="kicker">Presentation</p><h1>Presentation title</h1><p class="lead muted">A one-line subtitle for the presentation.</p></section>`,
  },
  {
    id: "title-body",
    label: "Title and points",
    description: "Heading with a short list",
    build: (id) =>
      `<section id="${id}"><h2>Slide heading</h2><ul><li>First point</li><li>Second point</li><li>Third point</li></ul></section>`,
  },
  {
    id: "two-columns",
    label: "Two columns",
    description: "Compare two ideas side by side",
    build: (id) =>
      `<section id="${id}"><h2>Two sides</h2><div class="cols"><div class="card"><h3>Before</h3><p class="muted">What things look like today.</p></div><div class="card"><h3>After</h3><p class="muted">What changes once this ships.</p></div></div></section>`,
  },
  {
    id: "big-number",
    label: "Big number",
    description: "One metric that makes the point",
    build: (id) =>
      `<section id="${id}" style="justify-content:center"><p class="big">42%</p><p class="lead">What this number means, in one sentence.</p></section>`,
  },
  {
    id: "statement",
    label: "Statement",
    description: "One bold sentence on colour",
    build: (id) =>
      `<section id="${id}" class="statement"><p class="quote">One idea, said plainly, that the audience should remember.</p></section>`,
  },
  {
    id: "section",
    label: "Section header",
    description: "Opens a new part of the deck",
    build: (id) =>
      `<section id="${id}" class="divider"><p class="kicker">Part two</p><h2>Section title</h2></section>`,
  },
  {
    id: "image-left",
    label: "Image and text",
    description: "A picture beside a short story",
    build: (id) =>
      `<section id="${id}"><div class="cols"><div class="photo"></div><div style="justify-content:center"><h2>Heading</h2><p class="muted">Caption for the image.</p></div></div></section>`,
  },
  {
    id: "blank",
    label: "Blank",
    description: "An empty slide",
    build: (id) => `<section id="${id}"></section>`,
  },
];

/* ------------------------------------------------------------------ deck */

export function createDefaultDeck(title?: string): SlideDeck {
  const heading = title && !/^untitled( deck| presentation)?$/i.test(title.trim()) ? title.trim() : "Presentation title";
  const cover = SLIDE_LAYOUTS[0]!.build("cover").replace("Presentation title", escapeText(heading));
  return {
    v: 1,
    size: "16:9",
    css: DEFAULT_DECK_CSS,
    fonts: [],
    sections: [],
    slides: [{ id: "cover", html: cover }],
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Reads `uiState.deck`, dropping anything malformed. Returns null when there is no deck. */
export function parseDeck(uiState?: Record<string, unknown> | null): SlideDeck | null {
  const raw = uiState?.deck;
  if (!isRecord(raw)) return null;
  const seen = new Set<string>();
  const slides: DeckSlide[] = [];
  if (Array.isArray(raw.slides)) {
    for (const s of raw.slides) {
      if (!isRecord(s) || typeof s.id !== "string" || typeof s.html !== "string") continue;
      if (!SLIDE_ID_RE.test(s.id) || seen.has(s.id)) continue;
      seen.add(s.id);
      slides.push({ id: s.id, html: s.html });
    }
  }
  const fonts: DeckFont[] = [];
  if (Array.isArray(raw.fonts)) {
    for (const f of raw.fonts) {
      if (!isRecord(f) || typeof f.family !== "string" || typeof f.href !== "string") continue;
      if (!isAllowedFontHref(f.href) || !/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(f.family)) continue;
      fonts.push({ family: f.family, href: f.href });
      if (fonts.length >= MAX_DECK_FONTS) break;
    }
  }
  const sections: DeckSection[] = [];
  if (Array.isArray(raw.sections)) {
    for (const s of raw.sections) {
      if (!isRecord(s) || typeof s.id !== "string" || typeof s.start !== "string") continue;
      if (!seen.has(s.start)) continue;
      sections.push({
        id: s.id,
        start: s.start,
        description: typeof s.description === "string" ? s.description.slice(0, 200) : "",
      });
    }
  }
  return {
    v: 1,
    size: raw.size === "4:3" ? "4:3" : "16:9",
    css: typeof raw.css === "string" ? raw.css : DEFAULT_DECK_CSS,
    fonts,
    sections,
    slides,
  };
}

export function isAllowedFontHref(href: string): boolean {
  return /^https:\/\/fonts\.googleapis\.com\/css2\?[A-Za-z0-9_.,:;@&=+%-]+$/.test(href);
}

/* ------------------------------------------------------------------- css */

/**
 * Makes deck CSS safe to inject into a slide's shadow root: no imports, no external
 * fetches, and `body`/`html`/`:root` rules land on the deck wrapper instead.
 */
export function sanitizeDeckCss(css: string): string {
  return css
    .slice(0, 200_000)
    .replace(/<\/?style[^>]*>/gi, "")
    // No raw "<" at all: the CSS is placed inside a <style> tag, so it must never close it.
    // (\3c is the CSS escape for "<", so content strings keep working.)
    .replace(/</g, "\\3c ")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none")
    .replace(/expression\s*\(/gi, "(")
    .replace(/(^|[\s,{}])(?:html|body|:root)(?=[\s,{.:#[])/g, "$1.karli-deck");
}

/* ------------------------------------------------------------- mutations */

export function newSlideId(deck: SlideDeck, base = "slide"): string {
  const ids = new Set(deck.slides.map((s) => s.id));
  for (let n = deck.slides.length + 1; n < 10_000; n++) {
    const id = `${base}-${n}`;
    if (!ids.has(id)) return id;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Replaces the id on the slide's root `<section>` (string-level; the renderer re-checks). */
export function withSectionId(html: string, id: string): string {
  const open = /<section\b[^>]*>/i.exec(html);
  if (!open) return `<section id="${id}">${html}</section>`;
  const tag = open[0];
  const next = /\sid\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.test(tag)
    ? tag.replace(/\sid\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ` id="${id}"`)
    : tag.replace(/^<section\b/i, `<section id="${id}"`);
  return html.slice(0, open.index) + next + html.slice(open.index + tag.length);
}

export function insertSlide(deck: SlideDeck, slide: DeckSlide, afterId?: string | null): SlideDeck {
  const slides = [...deck.slides];
  const at = afterId ? slides.findIndex((s) => s.id === afterId) + 1 : slides.length;
  slides.splice(at <= 0 ? slides.length : at, 0, slide);
  return { ...deck, slides };
}

export function removeSlide(deck: SlideDeck, id: string): SlideDeck {
  const idx = deck.slides.findIndex((s) => s.id === id);
  if (idx < 0) return deck;
  const slides = deck.slides.filter((s) => s.id !== id);
  const next = slides[idx] ?? null;
  const sections = deck.sections
    .map((sec) => (sec.start === id ? (next ? { ...sec, start: next.id } : null) : sec))
    .filter((sec): sec is DeckSection => sec !== null);
  return { ...deck, slides, sections: dedupeSections(sections) };
}

export function moveSlide(deck: SlideDeck, id: string, toIndex: number): SlideDeck {
  const from = deck.slides.findIndex((s) => s.id === id);
  if (from < 0) return deck;
  const slides = [...deck.slides];
  const [moved] = slides.splice(from, 1);
  const clamped = Math.max(0, Math.min(slides.length, toIndex));
  slides.splice(clamped, 0, moved!);
  return { ...deck, slides };
}

export function duplicateSlide(deck: SlideDeck, id: string): { deck: SlideDeck; newId: string } {
  const src = deck.slides.find((s) => s.id === id);
  if (!src) return { deck, newId: id };
  const newId = newSlideId(deck, id.replace(/-\d+$/, "") || "slide");
  return { deck: insertSlide(deck, { id: newId, html: withSectionId(src.html, newId) }, id), newId };
}

export function updateSlideHtml(deck: SlideDeck, id: string, html: string): SlideDeck {
  return { ...deck, slides: deck.slides.map((s) => (s.id === id ? { ...s, html } : s)) };
}

function dedupeSections(sections: DeckSection[]): DeckSection[] {
  const seen = new Set<string>();
  return sections.filter((s) => (seen.has(s.start) ? false : (seen.add(s.start), true)));
}

/** Section that starts at each slide id (for dividers in the thumbnail rail). */
export function sectionStarts(deck: SlideDeck): Map<string, DeckSection> {
  const map = new Map<string, DeckSection>();
  for (const s of deck.sections) if (!map.has(s.start)) map.set(s.start, s);
  return map;
}

/* ------------------------------------------------------------- text bits */

export function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Slides marked `hidden` are skipped when presenting. */
export function isSlideSkipped(html: string): boolean {
  const open = /<section\b[^>]*>/i.exec(html)?.[0] ?? "";
  return /\shidden(\s|=|>|\/)/i.test(open);
}

export function setSlideSkipped(html: string, skipped: boolean): string {
  const open = /<section\b[^>]*>/i.exec(html);
  if (!open) return html;
  const tag = open[0].replace(/\shidden(=("[^"]*"|'[^']*'|[^\s>]+))?/gi, "");
  const next = skipped ? tag.replace(/>$/, " hidden>") : tag;
  return html.slice(0, open.index) + next + html.slice(open.index + open[0].length);
}

/* ------------------------------------------------------- legacy migration */

/** Built-in HTML deck template Karli used before native Slides. */
export function isLegacySlidesTemplate(sourceCode: string): boolean {
  return /class="slide-canvas"|slide-notes-input/.test(sourceCode);
}

/**
 * Turns the old template's `uiState.slides` ({ kicker, headline, body, notes }) into a deck,
 * so decks made before native Slides keep their words.
 */
export function migrateLegacySlides(uiState: Record<string, unknown> | null | undefined, title?: string): SlideDeck | null {
  const raw = uiState?.slides;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const deck = createDefaultDeck(title);
  const slides: DeckSlide[] = [];
  raw.forEach((s, i) => {
    if (!isRecord(s)) return;
    const id = typeof s.id === "string" && SLIDE_ID_RE.test(s.id) ? s.id : `slide-${i + 1}`;
    if (slides.some((x) => x.id === id)) return;
    const kicker = typeof s.kicker === "string" ? s.kicker.trim() : "";
    const headline = typeof s.headline === "string" ? s.headline.trim() : "";
    const body = typeof s.body === "string" ? s.body : "";
    const notes = typeof s.notes === "string" ? s.notes.trim() : "";
    const lines = body.split(/\n+/).map((l) => l.replace(/^\s*[•\-*]\s*/, "").trim()).filter(Boolean);
    const bulleted = /^\s*[•\-*]/m.test(body);
    const parts: string[] = [];
    if (kicker) parts.push(`<p class="kicker">${escapeText(kicker)}</p>`);
    parts.push(i === 0 ? `<h1>${escapeText(headline || "Untitled")}</h1>` : `<h2>${escapeText(headline || "Untitled")}</h2>`);
    if (lines.length) {
      parts.push(
        bulleted
          ? `<ul>${lines.map((l) => `<li>${escapeText(l)}</li>`).join("")}</ul>`
          : lines.map((l) => `<p class="lead">${escapeText(l)}</p>`).join(""),
      );
    }
    if (notes) parts.push(`<aside>${escapeText(notes.slice(0, 4000))}</aside>`);
    slides.push({ id, html: `<section id="${id}"${i === 0 ? ' class="cover"' : ""}>${parts.join("")}</section>` });
  });
  return slides.length ? { ...deck, slides } : null;
}
