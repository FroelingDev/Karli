import type PptxGenJS from "pptxgenjs";
import { SLIDE_HEIGHT, isSlideSkipped, slideWidth, type SlideDeck } from "./slidesModel";
import { buildDeckDocument, getSlideNotes } from "./slidesDom";

/**
 * PowerPoint export. Each slide is laid out off-screen exactly as the editor shows it, then:
 * - text (headings, paragraphs, lists) becomes editable text boxes with the same fonts, sizes,
 *   colours and positions;
 * - plain boxes and `<x-shape>`s become editable PowerPoint shapes;
 * - tables become editable PowerPoint tables;
 * - everything else (images, drawings, icons, connectors, live embeds, gradient boxes) is
 *   photographed by the main process and placed as a picture, in paint order.
 * Slides are 1920×1080 design px, which maps to PowerPoint's 13.333×7.5 in at 144 px per inch.
 */

const PX_PER_IN = 144;
const PT_PER_PX = 72 / PX_PER_IN;

type CaptureBridge = NonNullable<NonNullable<Window["karliDesktop"]>["captureDeck"]>;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Rgba {
  hex: string;
  alpha: number;
}

type Item =
  | { kind: "text"; box: Box; runs: PptxGenJS.TextProps[]; valign: PptxGenJS.VAlign }
  | {
      kind: "shape";
      box: Box;
      shape: string;
      fill: Rgba | null;
      line: { color: Rgba; width: number; dash: boolean } | null;
      radius: number;
      opacity: number;
    }
  | { kind: "table"; box: Box; rows: PptxGenJS.TableRow[]; colW: number[]; rowH: number[] }
  | { kind: "image"; id: string };

interface SlidePlan {
  items: Item[];
  background: Rgba | null;
  backgroundImage: boolean;
}

/* --------------------------------------------------------------- helpers */

export function parseCssColor(css: string): Rgba | null {
  const s = css.trim();
  let r: number;
  let g: number;
  let b: number;
  let a = 1;
  let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    r = Number(m[1]);
    g = Number(m[2]);
    b = Number(m[3]);
    if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : Number(m[4]);
  } else {
    m = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
    if (!m) return null;
    r = Number(m[1]) * 255;
    g = Number(m[2]) * 255;
    b = Number(m[3]) * 255;
    if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : Number(m[4]);
  }
  const hex = [r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return { hex, alpha: Math.max(0, Math.min(1, a)) };
}

/** A see-through colour flattened onto a backdrop (for places PowerPoint has no transparency). */
export function flatten(c: Rgba, backdrop: Rgba | null): string {
  if (c.alpha >= 0.999) return c.hex;
  const b = backdrop?.hex ?? "FFFFFF";
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [0, 2, 4]
    .map((i) => Math.round(ch(c.hex, i) * c.alpha + ch(b, i) * (1 - c.alpha)).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** px → inches, rounded so files stay small. */
const inch = (px: number) => Math.round((px / PX_PER_IN) * 1000) / 1000;
const pt = (px: number) => Math.round(px * PT_PER_PX * 2) / 2;
const transparency = (alpha: number) => Math.round((1 - alpha) * 100);

const GENERIC_FONTS: Record<string, string> = {
  "sans-serif": "Arial",
  "system-ui": "Helvetica Neue",
  "-apple-system": "Helvetica Neue",
  blinkmacsystemfont: "Helvetica Neue",
  "ui-sans-serif": "Helvetica Neue",
  serif: "Georgia",
  "ui-serif": "Georgia",
  monospace: "Courier New",
  "ui-monospace": "Menlo",
};

/** The first font in a CSS font-family list, with generic names mapped to common fonts. */
export function firstFontFamily(css: string): string {
  const first = (css.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
  return GENERIC_FONTS[first.toLowerCase()] ?? (first || "Arial");
}

const RASTER_TAGS = new Set(["IMG", "SVG", "X-ICON", "X-CONNECTOR", "X-EMBED", "CANVAS", "VIDEO", "PICTURE"]);
const TEXT_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "P", "BLOCKQUOTE", "FIGCAPTION", "LABEL", "SPAN", "A", "STRONG", "EM", "B", "I", "SMALL", "CODE", "PRE", "CITE", "Q", "MARK"]);
const SKIP_TAGS = new Set(["ASIDE", "STYLE", "SCRIPT", "TEMPLATE"]);
const SHAPE_KINDS: Record<string, string> = {
  rect: "rect",
  rounded: "roundRect",
  ellipse: "ellipse",
  diamond: "diamond",
  "arrow-right": "rightArrow",
  "arrow-left": "leftArrow",
  "arrow-up": "upArrow",
  "arrow-down": "downArrow",
  line: "line",
};

function hasDirectText(el: Element): boolean {
  return Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
}

function isBlockDisplay(display: string): boolean {
  return /^(block|flex|grid|list-item|table|flow-root)/.test(display);
}

/* ------------------------------------------------------------- planning */

function planSlide(section: HTMLElement, nextId: () => string): SlidePlan {
  const sRect = section.getBoundingClientRect();
  const backdrop = parseCssColor(getComputedStyle(section).backgroundColor);
  const items: Item[] = [];
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: r.left - sRect.left, y: r.top - sRect.top, w: r.width, h: r.height };
  };
  const own = (el: Element) => el.setAttribute("data-karli-own", "");

  const raster = (el: Element) => {
    const id = nextId();
    el.setAttribute("data-karli-px", id);
    own(el);
    items.push({ kind: "image", id });
  };

  /** A box as an editable shape when PowerPoint can draw it the same; otherwise a picture. */
  const shapeOrRaster = (el: Element, cs: CSSStyleDeclaration, box: Box) => {
    const kindAttr = el.tagName === "X-SHAPE" ? el.getAttribute("kind") ?? "rect" : "rect";
    const plainClip = cs.clipPath === "none" || el.tagName === "X-SHAPE";
    const sides = ["Top", "Right", "Bottom", "Left"].map((s) => ({
      w: parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) || 0,
      style: cs.getPropertyValue(`border-${s.toLowerCase()}-style`),
      color: cs.getPropertyValue(`border-${s.toLowerCase()}-color`),
    }));
    const uniformBorder = sides.every((s) => s.w === sides[0]!.w && s.style === sides[0]!.style && s.color === sides[0]!.color);
    const simple =
      cs.backgroundImage === "none" &&
      plainClip &&
      cs.filter === "none" &&
      (uniformBorder || kindAttr === "line") &&
      !/^(double|groove|ridge|inset|outset)$/.test(sides[0]!.style) &&
      SHAPE_KINDS[kindAttr] !== undefined;
    if (!simple) {
      raster(el);
      return;
    }
    own(el);
    const bg = parseCssColor(cs.backgroundColor);
    const opacity = parseFloat(cs.opacity) || 1;
    if (kindAttr === "line") {
      const c = parseCssColor(cs.borderTopColor);
      items.push({
        kind: "shape",
        box: { x: box.x, y: box.y + sides[0]!.w / 2, w: box.w, h: 0 },
        shape: "line",
        fill: null,
        line: c ? { color: c, width: sides[0]!.w || 4, dash: sides[0]!.style === "dashed" || sides[0]!.style === "dotted" } : null,
        radius: 0,
        opacity,
      });
      return;
    }
    const s0 = sides[0]!;
    const border = s0.w > 0 && s0.style !== "none" && s0.style !== "hidden" ? parseCssColor(s0.color) : null;
    const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, box.w / 2, box.h / 2);
    let shape = SHAPE_KINDS[kindAttr]!;
    if (shape === "rect" && radius > 0.5) {
      shape = radius >= Math.min(box.w, box.h) / 2 - 0.5 && Math.abs(box.w - box.h) < 1 ? "ellipse" : "roundRect";
    }
    items.push({
      kind: "shape",
      box,
      shape,
      fill: bg && bg.alpha > 0 ? bg : null,
      line: border && border.alpha > 0 ? { color: border, width: s0.w, dash: s0.style === "dashed" || s0.style === "dotted" } : null,
      radius,
      opacity,
    });
  };

  const textItem = (el: Element, cs: CSSStyleDeclaration, box: Box) => {
    const runs = textRuns(el);
    if (runs.length === 0) return;
    own(el);
    const padL = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const padR = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
    const padT = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
    const padB = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
    const content = { x: box.x + padL, y: box.y + padT, w: Math.max(4, box.w - padL - padR), h: Math.max(4, box.h - padT - padB) };
    // PowerPoint measures text a little wider than Chrome: give lines room so they wrap the same.
    const extra = content.w * 0.04 + 6;
    const align = cs.textAlign;
    const x = align === "center" ? content.x - extra / 2 : align === "right" || align === "end" ? content.x - extra : content.x;
    const centred = /flex|grid/.test(cs.display) && hasDirectText(el) && cs.alignItems === "center";
    items.push({
      kind: "text",
      box: { x, y: content.y, w: content.w + extra, h: content.h * 1.05 },
      runs,
      valign: centred ? "middle" : "top",
    });
  };

  const tableItem = (table: HTMLTableElement, box: Box) => {
    own(table);
    const rows: PptxGenJS.TableRow[] = [];
    const rowH: number[] = [];
    let colW: number[] = [];
    for (const tr of Array.from(table.rows)) {
      rowH.push(inch(tr.getBoundingClientRect().height));
      const cells = Array.from(tr.cells);
      if (colW.length === 0) colW = cells.map((c) => inch(c.getBoundingClientRect().width / Math.max(1, c.colSpan)));
      rows.push(
        cells.map((cell) => {
          const cs = getComputedStyle(cell);
          const color = parseCssColor(cs.color);
          const bg = parseCssColor(cs.backgroundColor);
          const side = (s: "Top" | "Right" | "Bottom" | "Left"): PptxGenJS.BorderProps => {
            const w = parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) || 0;
            const c = parseCssColor(cs.getPropertyValue(`border-${s.toLowerCase()}-color`));
            return w > 0 && c && c.alpha > 0 ? { type: "solid", pt: pt(w), color: flatten(c, backdrop) } : { type: "none" };
          };
          const options: PptxGenJS.TableCellProps = {
            fontFace: firstFontFamily(cs.fontFamily),
            fontSize: pt(parseFloat(cs.fontSize) || 24),
            bold: Number(cs.fontWeight) >= 600,
            italic: cs.fontStyle === "italic",
            color: color?.hex,
            align: (cs.textAlign === "center" ? "center" : cs.textAlign === "right" || cs.textAlign === "end" ? "right" : "left") as PptxGenJS.HAlign,
            valign: "middle",
            margin: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map((v) => Math.min(0.9, inch(parseFloat(v) || 0))) as [number, number, number, number],
            border: [side("Top"), side("Right"), side("Bottom"), side("Left")],
          };
          if (bg && bg.alpha > 0) options.fill = { color: bg.hex, transparency: transparency(bg.alpha) };
          if (cell.colSpan > 1) options.colspan = cell.colSpan;
          if (cell.rowSpan > 1) options.rowspan = cell.rowSpan;
          return { text: collapse(cell.textContent ?? "").trim(), options };
        }),
      );
    }
    if (rows.length > 0) items.push({ kind: "table", box, rows, colW, rowH });
  };

  const visit = (el: Element) => {
    const tag = el.tagName.toUpperCase();
    if (SKIP_TAGS.has(tag)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return;
    const box = boxOf(el);
    if (RASTER_TAGS.has(tag)) {
      if (box.w >= 1 && box.h >= 1) raster(el);
      return;
    }
    if (box.w < 1 || box.h < 1) {
      for (const c of Array.from(el.children)) visit(c);
      return;
    }
    if (tag === "TABLE") {
      tableItem(el as HTMLTableElement, box);
      return;
    }
    if (tag === "HR") {
      shapeOrRaster(el, cs, box);
      return;
    }
    const bg = parseCssColor(cs.backgroundColor);
    const painted =
      tag === "X-SHAPE" ||
      (bg !== null && bg.alpha > 0) ||
      cs.backgroundImage !== "none" ||
      ["Top", "Right", "Bottom", "Left"].some((s) => (parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) || 0) > 0 && cs.getPropertyValue(`border-${s.toLowerCase()}-style`) !== "none");
    if (painted) shapeOrRaster(el, cs, box);
    const isList = tag === "UL" || tag === "OL";
    if (isList || TEXT_TAGS.has(tag) || hasDirectText(el)) {
      textItem(el, cs, box);
      // Pictures inside text (icons, inline images) still come along, on top.
      for (const pic of Array.from(el.querySelectorAll("img, svg, x-icon"))) {
        if (pic.parentElement?.closest("svg")) continue;
        const r = pic.getBoundingClientRect();
        if (r.width >= 1 && r.height >= 1) raster(pic);
      }
      return;
    }
    for (const c of Array.from(el.children)) visit(c);
  };

  for (const c of Array.from(section.children)) visit(c);

  const scs = getComputedStyle(section);
  const bg = parseCssColor(scs.backgroundColor);
  return { items, background: bg && bg.alpha > 0 ? bg : null, backgroundImage: scs.backgroundImage !== "none" };
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Text runs for one text box: paragraphs from blocks, list items and line breaks; styles per run. */
function textRuns(root: Element): PptxGenJS.TextProps[] {
  const paragraphs: PptxGenJS.TextProps[][] = [];
  let current: PptxGenJS.TextProps[] = [];
  let paraOpts: Partial<PptxGenJS.TextPropsOptions> = paragraphOptions(root, getComputedStyle(root));

  const endParagraph = () => {
    if (current.length > 0) {
      const last = current[current.length - 1]!;
      last.text = (last.text ?? "").replace(/\s+$/, "");
      paragraphs.push(current.map((r) => ({ text: r.text, options: { ...paraOpts, ...r.options } })));
    }
    current = [];
  };

  const walk = (node: Node, inLink: string | null) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement;
      if (!parent) return;
      const cs = getComputedStyle(parent);
      let text = cs.whiteSpace.startsWith("pre") ? node.textContent ?? "" : collapse(node.textContent ?? "");
      if (current.length === 0) text = text.replace(/^\s+/, "");
      if (!text) return;
      if (cs.textTransform === "uppercase") text = text.toUpperCase();
      else if (cs.textTransform === "lowercase") text = text.toLowerCase();
      else if (cs.textTransform === "capitalize") text = text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
      current.push({ text, options: runOptions(cs, inLink) });
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.tagName.toUpperCase();
    if (SKIP_TAGS.has(tag) || RASTER_TAGS.has(tag)) return;
    if (tag === "BR") {
      endParagraph();
      return;
    }
    const cs = getComputedStyle(node);
    if (cs.display === "none") return;
    const link = tag === "A" ? (node.getAttribute("href") ?? null) : inLink;
    const block = node !== root && (isBlockDisplay(cs.display) || tag === "LI");
    if (block) {
      endParagraph();
      const saved = paraOpts;
      paraOpts = paragraphOptions(node, cs);
      for (const c of Array.from(node.childNodes)) walk(c, link);
      endParagraph();
      paraOpts = saved;
      return;
    }
    for (const c of Array.from(node.childNodes)) walk(c, link);
  };

  for (const c of Array.from(root.childNodes)) walk(c, null);
  endParagraph();

  const flat: PptxGenJS.TextProps[] = [];
  paragraphs.forEach((p, i) => {
    p.forEach((run, j) => {
      const last = j === p.length - 1 && i < paragraphs.length - 1;
      flat.push({ text: run.text, options: { ...run.options, breakLine: last ? true : undefined } });
    });
  });
  return flat;
}

function paragraphOptions(el: Element, cs: CSSStyleDeclaration): Partial<PptxGenJS.TextPropsOptions> {
  const align = cs.textAlign;
  const opts: Partial<PptxGenJS.TextPropsOptions> = {
    align: align === "center" ? "center" : align === "right" || align === "end" ? "right" : align === "justify" ? "justify" : "left",
  };
  const lh = parseFloat(cs.lineHeight);
  if (Number.isFinite(lh) && lh > 0) opts.lineSpacing = pt(lh);
  if (el.tagName === "LI") {
    const list = el.parentElement;
    const lcs = list ? getComputedStyle(list) : null;
    const marker = getComputedStyle(el).listStyleType;
    if (marker !== "none") {
      const indent = Math.max(12, pt(parseFloat(lcs?.paddingLeft ?? "0") || 36));
      opts.bullet = list?.tagName === "OL" ? { type: "number", indent } : { indent };
    }
    const gap = parseFloat(lcs?.rowGap ?? "") || parseFloat(getComputedStyle(el).marginBottom) || 0;
    if (gap > 0) opts.paraSpaceAfter = pt(gap);
  }
  return opts;
}

function runOptions(cs: CSSStyleDeclaration, link: string | null): PptxGenJS.TextPropsOptions {
  const color = parseCssColor(cs.color);
  const opts: PptxGenJS.TextPropsOptions = {
    fontFace: firstFontFamily(cs.fontFamily),
    fontSize: pt(parseFloat(cs.fontSize) || 32),
    bold: Number(cs.fontWeight) >= 600,
    italic: cs.fontStyle === "italic",
  };
  if (color) {
    opts.color = color.hex;
    if (color.alpha < 1) opts.transparency = transparency(color.alpha);
  }
  if (cs.textDecorationLine.includes("underline")) opts.underline = { style: "sng" };
  if (cs.textDecorationLine.includes("line-through")) opts.strike = "sngStrike";
  const ls = parseFloat(cs.letterSpacing);
  if (Number.isFinite(ls) && ls !== 0) opts.charSpacing = pt(ls);
  const highlight = parseCssColor(cs.backgroundColor);
  if (highlight && highlight.alpha > 0.2) opts.highlight = highlight.hex;
  if (link && /^(https?:|mailto:)/i.test(link)) opts.hyperlink = { url: link };
  return opts;
}

/* --------------------------------------------------------------- export */

/** Builds the .pptx for a deck and returns it base64-encoded. */
export async function buildDeckPptx(deck: SlideDeck, title: string, capture: CaptureBridge): Promise<string> {
  const w = slideWidth(deck.size);
  let n = 0;
  const nextId = () => `p${(n += 1)}`;
  const plans = new Map<string, SlidePlan>();
  const slides = deck.slides;
  const html = buildDeckDocument(deck, title, {
    target: "print",
    capture: true,
    slideIds: slides.map((s) => s.id),
    prepare: (section, slideId) => plans.set(slideId, planSlide(section, nextId)),
  });

  const shots: Array<{ page: number; mode: "page" | "bg" | "el"; id?: string }> = [];
  const shotIndex = new Map<string, number>();
  slides.forEach((s, page) => {
    const plan = plans.get(s.id);
    if (!plan) return;
    if (plan.backgroundImage) {
      shotIndex.set(`bg:${page}`, shots.length);
      shots.push({ page, mode: "bg" });
    }
    for (const item of plan.items) {
      if (item.kind !== "image") continue;
      shotIndex.set(item.id, shots.length);
      shots.push({ page, mode: "el", id: item.id });
    }
  });
  let photos: Array<{ png: string; rect: { x: number; y: number; width: number; height: number } } | null> = [];
  if (shots.length > 0) {
    const res = await capture({ html, width: w, height: SLIDE_HEIGHT, shots });
    if (res.status !== "ok") throw new Error(res.message);
    photos = res.shots;
  }

  const { default: Pptx } = await import("pptxgenjs");
  const pptx = new Pptx();
  pptx.defineLayout({ name: "KARLI", width: w / PX_PER_IN, height: SLIDE_HEIGHT / PX_PER_IN });
  pptx.layout = "KARLI";
  pptx.title = title || "Presentation";

  slides.forEach((s, page) => {
    const plan = plans.get(s.id);
    const slide = pptx.addSlide();
    if (isSlideSkipped(s.html)) slide.hidden = true;
    if (plan) {
      const bgShot = shotIndex.has(`bg:${page}`) ? photos[shotIndex.get(`bg:${page}`)!] : null;
      if (bgShot) slide.background = { data: `image/png;base64,${bgShot.png}` };
      else if (plan.background) slide.background = { color: plan.background.hex, transparency: transparency(plan.background.alpha) };
      for (const item of plan.items) addItem(slide, item, (id) => photos[shotIndex.get(id) ?? -1] ?? null);
    }
    const notes = getSlideNotes(s.html);
    if (notes) slide.addNotes(notes);
  });

  return (await pptx.write({ outputType: "base64" })) as string;
}

function addItem(
  slide: PptxGenJS.Slide,
  item: Item,
  photo: (id: string) => { png: string; rect: { x: number; y: number; width: number; height: number } } | null,
): void {
  if (item.kind === "image") {
    const shot = photo(item.id);
    if (!shot) return;
    slide.addImage({
      data: `image/png;base64,${shot.png}`,
      x: inch(shot.rect.x),
      y: inch(shot.rect.y),
      w: inch(shot.rect.width),
      h: inch(shot.rect.height),
    });
    return;
  }
  const pos = { x: inch(item.box.x), y: inch(item.box.y), w: inch(item.box.w), h: inch(item.box.h) };
  if (item.kind === "text") {
    slide.addText(item.runs, { ...pos, margin: 0, valign: item.valign, fit: "none", wrap: true });
    return;
  }
  if (item.kind === "table") {
    slide.addTable(item.rows, { x: pos.x, y: pos.y, w: pos.w, colW: item.colW, rowH: item.rowH });
    return;
  }
  const fill: PptxGenJS.ShapeFillProps = item.fill
    ? { type: "solid", color: item.fill.hex, transparency: transparency(item.fill.alpha * item.opacity) }
    : { type: "none" };
  const line: PptxGenJS.ShapeLineProps = item.line
    ? {
        type: "solid",
        dashType: item.line.dash ? "dash" : "solid",
        color: item.line.color.hex,
        width: pt(item.line.width),
        transparency: transparency(item.line.color.alpha * item.opacity),
      }
    : { type: "none" };
  slide.addShape(item.shape as PptxGenJS.ShapeType, {
    ...pos,
    fill,
    line,
    ...(item.shape === "roundRect" ? { rectRadius: inch(item.radius) } : {}),
  });
}
