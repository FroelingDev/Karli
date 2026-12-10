export type WhiteboardElementType =
  | "sticky"
  | "section"
  | "rect"
  | "oval"
  | "diamond"
  | "text"
  | "draw"
  | "image"
  | "link";

export type WhiteboardFontPreset = "small" | "body" | "large" | "xl" | "title" | "huge";

export type WhiteboardTool =
  | "select"
  | "hand"
  | "sticky"
  | "rect"
  | "oval"
  | "diamond"
  | "arrow"
  | "line"
  | "text"
  | "draw"
  | "section"
  | "link"
  | "comment";

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardElement {
  id: string;
  type: WhiteboardElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  /** Fill color (sticky pastel, shape fill, section tint, or pen ink color) */
  color?: string;
  strokeColor?: string;
  strokeStyle?: "solid" | "dashed";
  strokeWidth?: number;
  fontSize?: WhiteboardFontPreset;
  textAlign?: "left" | "center" | "right";
  /** For freehand drawings: points relative to (x, y) */
  points?: WhiteboardPoint[];
  /** For pictures */
  imageSrc?: string;
  /** For link cards */
  url?: string;
  description?: string;
  author?: string;
  zIndex?: number;
}

export interface WhiteboardConnector {
  id: string;
  fromId?: string;
  toId?: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  style?: "solid" | "dashed";
  heads?: "arrow" | "both" | "none";
  /** Claude routes: elbow (default), straight, or curved. */
  route?: "elbow" | "straight" | "curved";
  color?: string;
  label?: string;
}

export interface WhiteboardPage {
  id: string;
  name: string;
  elements: WhiteboardElement[];
  connectors: WhiteboardConnector[];
}

export interface WhiteboardDocument {
  version: 1;
  activePageId: string;
  pages: WhiteboardPage[];
}

export interface StickyColorSwatch {
  id: string;
  label: string;
  bg: string;
  border: string;
  text: string;
}

/** Claude whiteboard sticky fills (ink is always near-black on every fill). */
export const STICKY_INK = "#0B0B0B";
export const STICKY_COLORS: StickyColorSwatch[] = [
  { id: "yellow", label: "Yellow", bg: "#F9E56F", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "peach", label: "Peach", bg: "#F9BD85", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "pink", label: "Pink", bg: "#F7ABC9", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "green", label: "Green", bg: "#AEE2AB", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "blue", label: "Blue", bg: "#9DC8F7", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "purple", label: "Purple", bg: "#C6BDFA", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "red", label: "Red", bg: "#F49090", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "teal", label: "Teal", bg: "#77DDC7", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
  { id: "gray", label: "Gray", bg: "#EFEFEF", border: "rgba(11,11,11,0.10)", text: STICKY_INK },
];

/** Legacy Karli sticky fills, mapped onto the Claude palette when rendering old boards. */
const LEGACY_STICKY_FILLS: Record<string, string> = {
  "#fef08a": "#F9E56F",
  "#fecdd3": "#F7ABC9",
  "#bae6fd": "#9DC8F7",
  "#bbf7d0": "#AEE2AB",
  "#ddd6fe": "#C6BDFA",
  "#f4f4f5": "#EFEFEF",
};

export function resolveStickySwatch(color?: string): StickyColorSwatch {
  const normalized = color ? (LEGACY_STICKY_FILLS[color.toLowerCase()] ?? color) : undefined;
  return (
    STICKY_COLORS.find((s) => s.bg.toLowerCase() === normalized?.toLowerCase()) ??
    STICKY_COLORS[0]!
  );
}

/** Shapes start white with a soft gray edge; colors use Claude's light fills + strong edges. */
export const SHAPE_COLORS: Array<{ id: string; label: string; bg: string; stroke: string }> = [
  { id: "white", label: "White", bg: "#FFFFFF", stroke: "#D1D1D1" },
  { id: "gray", label: "Gray", bg: "#E0E0E0", stroke: "#A4A4A4" },
  { id: "red", label: "Red", bg: "#F9BEBE", stroke: "#F17778" },
  { id: "orange", label: "Orange", bg: "#F7D9CA", stroke: "#F18A59" },
  { id: "yellow", label: "Yellow", bg: "#F9DCA4", stroke: "#E49C06" },
  { id: "green", label: "Green", bg: "#CAECC8", stroke: "#53C556" },
  { id: "teal", label: "Teal", bg: "#BFEEE5", stroke: "#00C2C9" },
  { id: "blue", label: "Blue", bg: "#CCE3FD", stroke: "#6AABF1" },
  { id: "purple", label: "Purple", bg: "#E4DEFF", stroke: "#A89AF0" },
  { id: "pink", label: "Pink", bg: "#FBD6E5", stroke: "#EE7FAC" },
];

/** Sections: their color at 10% as fill with a 1.25px edge; plain sections are barely tinted. */
export const SECTION_COLORS: Array<{ id: string; label: string; bg: string; stroke: string }> = [
  { id: "plain", label: "Plain", bg: "rgba(135, 135, 135, 0.025)", stroke: "rgba(135, 135, 135, 0.45)" },
  { id: "gray", label: "Gray", bg: "rgba(164, 164, 164, 0.1)", stroke: "#A4A4A4" },
  { id: "red", label: "Red", bg: "rgba(241, 119, 120, 0.1)", stroke: "#F17778" },
  { id: "orange", label: "Orange", bg: "rgba(241, 138, 89, 0.1)", stroke: "#F18A59" },
  { id: "yellow", label: "Yellow", bg: "rgba(228, 156, 6, 0.1)", stroke: "#E49C06" },
  { id: "green", label: "Green", bg: "rgba(83, 197, 86, 0.1)", stroke: "#53C556" },
  { id: "blue", label: "Blue", bg: "rgba(106, 171, 241, 0.1)", stroke: "#6AABF1" },
  { id: "purple", label: "Purple", bg: "rgba(168, 154, 240, 0.1)", stroke: "#A89AF0" },
  { id: "pink", label: "Pink", bg: "rgba(238, 127, 172, 0.1)", stroke: "#EE7FAC" },
];

/** Pen inks. Light values are stored; dark mode swaps them through CSS variables. */
export const PEN_COLORS = [
  { id: "ink", label: "Ink", value: "currentColor", cssVar: "--wb-ink-ink" },
  { id: "terracotta", label: "Terracotta", value: "#D97757", cssVar: "--wb-ink-terracotta" },
  { id: "blue", label: "Blue", value: "#2F7CC4", cssVar: "--wb-ink-blue" },
  { id: "green", label: "Green", value: "#2E8B57", cssVar: "--wb-ink-green" },
  { id: "purple", label: "Purple", value: "#7C5CBF", cssVar: "--wb-ink-purple" },
];

export const PEN_WIDTHS = [
  { id: "fine", label: "Fine", value: 2.5 },
  { id: "medium", label: "Medium", value: 5 },
  { id: "bold", label: "Bold", value: 10 },
];

/** Resolve a stored ink to a theme-aware CSS color. */
export function resolveInk(color?: string): string {
  if (!color || color === "currentColor") return "var(--wb-ink-ink)";
  const pen = PEN_COLORS.find((p) => p.value.toLowerCase() === color.toLowerCase());
  return pen ? `var(${pen.cssVar}, ${pen.value})` : color;
}

export const FONT_SIZE_PRESETS: Record<
  WhiteboardFontPreset,
  { label: string; px: number; weight: number; lineHeight: number }
> = {
  small: { label: "Small", px: 14, weight: 400, lineHeight: 1.4 },
  body: { label: "Body", px: 16, weight: 400, lineHeight: 1.4 },
  large: { label: "Large", px: 28, weight: 500, lineHeight: 1.2 },
  /** Legacy alias kept so older boards still render. */
  xl: { label: "Large", px: 28, weight: 500, lineHeight: 1.2 },
  title: { label: "Title", px: 48, weight: 500, lineHeight: 1.1 },
  huge: { label: "Huge", px: 96, weight: 500, lineHeight: 1.02 },
};

export const FONT_SIZE_ORDER: WhiteboardFontPreset[] = ["small", "body", "large", "title", "huge"];

/** Zoom stops (percent) used by zoom in/out, matching Claude's whiteboard. */
export const ZOOM_STOPS = [1, 2, 5, 10, 25, 50, 75, 100, 125, 150, 200, 300, 400, 600, 800];
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

export function nextZoomStop(zoom: number, direction: 1 | -1): number {
  const pct = zoom * 100;
  const stops = ZOOM_STOPS.filter((s) => s / 100 >= MIN_ZOOM);
  if (direction > 0) {
    const next = stops.find((s) => s > pct + 0.5);
    return (next ?? stops[stops.length - 1]!) / 100;
  }
  const prev = [...stops].reverse().find((s) => s < pct - 0.5);
  return (prev ?? stops[0]!) / 100;
}

/** Deterministic ±1° tilt so each sticky keeps its own slant across reloads and clients. */
export function stickyTilt(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 201) - 100) / 100;
}

export function createEmptyWhiteboardDocument(): WhiteboardDocument {
  const firstPageId = "page-1";
  return {
    version: 1,
    activePageId: firstPageId,
    pages: [
      {
        id: firstPageId,
        name: "Page 1",
        elements: [],
        connectors: [],
      },
    ],
  };
}

export function parseWhiteboardDocument(uiState?: Record<string, unknown>): WhiteboardDocument {
  const raw = uiState?.whiteboard;
  if (typeof raw === "object" && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.pages) && obj.pages.length > 0) {
      const pages: WhiteboardPage[] = obj.pages.map((p, idx) => {
        const rec = (typeof p === "object" && p !== null ? p : {}) as Record<string, unknown>;
        const id = typeof rec.id === "string" && rec.id ? rec.id : `page-${idx + 1}`;
        const name = typeof rec.name === "string" && rec.name ? rec.name : `Page ${idx + 1}`;
        const elements = Array.isArray(rec.elements)
          ? (rec.elements as WhiteboardElement[]).filter(
              (e) => e && typeof e.id === "string" && typeof e.type === "string",
            )
          : [];
        const connectors = Array.isArray(rec.connectors)
          ? (rec.connectors as WhiteboardConnector[]).filter((c) => c && typeof c.id === "string")
          : [];
        return { id, name, elements, connectors };
      });
      const activePageId =
        typeof obj.activePageId === "string" && pages.some((p) => p.id === obj.activePageId)
          ? obj.activePageId
          : pages[0]!.id;
      return { version: 1, activePageId, pages };
    }
    // Support flat { elements, connectors } shorthand if an AI writes directly without pages[]
    if (Array.isArray(obj.elements)) {
      return {
        version: 1,
        activePageId: "page-1",
        pages: [
          {
            id: "page-1",
            name: "Page 1",
            elements: (obj.elements as WhiteboardElement[]).filter(
              (e) => e && typeof e.id === "string",
            ),
            connectors: Array.isArray(obj.connectors)
              ? (obj.connectors as WhiteboardConnector[])
              : [],
          },
        ],
      };
    }
  }
  return createEmptyWhiteboardDocument();
}

/**
 * Claude-style element label: the element's own words trimmed to 40 characters
 * (37 + "…"), else its kind ("Sticky note", "Shape", "Text", section title…).
 */
export function describeWhiteboardElement(
  el: WhiteboardElement,
  _containedCount?: number,
): string {
  const words = (el.text ?? "").replace(/\s+/g, " ").trim();
  const trimmed = words.length > 40 ? `${words.slice(0, 37)}…` : words;
  switch (el.type) {
    case "section":
      return trimmed || "Section";
    case "sticky":
      return trimmed || "Sticky note";
    case "text":
      return trimmed || "Text";
    case "rect":
    case "oval":
    case "diamond":
      return trimmed || "Shape";
    case "draw":
      return "Drawing";
    case "image":
      return trimmed || "Image";
    case "link":
      return trimmed || (el.url ? extractLinkHost(el.url) : "Link");
  }
}

function extractLinkHost(url: string): string {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 40);
  }
}

export type ConnectorSide = "top" | "right" | "bottom" | "left";

export function resolveConnectorEndpoints(
  conn: WhiteboardConnector,
  elements: WhiteboardElement[],
): { x1: number; y1: number; x2: number; y2: number; fromSide: ConnectorSide; toSide: ConnectorSide } {
  const fromEl = conn.fromId ? elements.find((e) => e.id === conn.fromId) : undefined;
  const toEl = conn.toId ? elements.find((e) => e.id === conn.toId) : undefined;

  let x1 = conn.fromX;
  let y1 = conn.fromY;
  let x2 = conn.toX;
  let y2 = conn.toY;

  const targetX = toEl ? toEl.x + toEl.width / 2 : x2;
  const targetY = toEl ? toEl.y + toEl.height / 2 : y2;
  const sourceX = fromEl ? fromEl.x + fromEl.width / 2 : x1;
  const sourceY = fromEl ? fromEl.y + fromEl.height / 2 : y1;

  const sideToward = (dx: number, dy: number): ConnectorSide =>
    Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "bottom" : "top";
  const anchor = (el: WhiteboardElement, side: ConnectorSide) => {
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    if (side === "left") return { x: el.x, y: cy };
    if (side === "right") return { x: el.x + el.width, y: cy };
    if (side === "top") return { x: cx, y: el.y };
    return { x: cx, y: el.y + el.height };
  };

  let fromSide = sideToward(targetX - sourceX, targetY - sourceY);
  if (fromEl) ({ x: x1, y: y1 } = anchor(fromEl, fromSide));

  let toSide = sideToward(sourceX - targetX, sourceY - targetY);
  if (toEl) ({ x: x2, y: y2 } = anchor(toEl, toSide));

  if (!fromEl) fromSide = sideToward(x2 - x1, y2 - y1);
  if (!toEl) toSide = sideToward(x1 - x2, y1 - y2);

  return { x1, y1, x2, y2, fromSide, toSide };
}

export function buildSmoothPath(points: WhiteboardPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i]!.x + points[i + 1]!.x) / 2;
    const midY = (points[i]!.y + points[i + 1]!.y) / 2;
    d += ` Q ${points[i]!.x.toFixed(1)} ${points[i]!.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function buildConnectorCurve(x1: number, y1: number, x2: number, y2: number): {
  path: string;
  midX: number;
  midY: number;
} {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const offset = Math.min(80, Math.max(24, dist * 0.28));
  let c1x = x1;
  let c1y = y1;
  let c2x = x2;
  let c2y = y2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    c1x = x1 + Math.sign(dx || 1) * offset;
    c2x = x2 - Math.sign(dx || 1) * offset;
  } else {
    c1y = y1 + Math.sign(dy || 1) * offset;
    c2y = y2 - Math.sign(dy || 1) * offset;
  }
  const path = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const midX = (x1 + 3 * c1x + 3 * c2x + x2) / 8;
  const midY = (y1 + 3 * c1y + 3 * c2y + y2) / 8;
  return { path, midX, midY };
}

function roundedPolyline(points: WhiteboardPoint[], radius = 10): string {
  const pts = points.filter(
    (p, i) => i === 0 || Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y) > 0.5,
  );
  if (pts.length === 0) return "";
  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const next = pts[i + 1]!;
    const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const ax = cur.x - ((cur.x - prev.x) / (inLen || 1)) * r;
    const ay = cur.y - ((cur.y - prev.y) / (inLen || 1)) * r;
    const bx = cur.x + ((next.x - cur.x) / (outLen || 1)) * r;
    const by = cur.y + ((next.y - cur.y) / (outLen || 1)) * r;
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/**
 * Connector geometry for Claude's three routes. Elbow (default) leaves and enters
 * elements square to their edge with rounded corners.
 */
export function buildConnectorPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  route: WhiteboardConnector["route"] = "elbow",
  fromSide?: ConnectorSide,
  toSide?: ConnectorSide,
): { path: string; midX: number; midY: number } {
  if (route === "curved") return buildConnectorCurve(x1, y1, x2, y2);
  if (route === "straight") {
    return {
      path: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      midX: (x1 + x2) / 2,
      midY: (y1 + y2) / 2,
    };
  }
  const horizontal = (s?: ConnectorSide) => s === "left" || s === "right";
  const fs = fromSide ?? (Math.abs(x2 - x1) >= Math.abs(y2 - y1) ? "right" : "bottom");
  const ts = toSide ?? fs;
  let pts: WhiteboardPoint[];
  if (horizontal(fs) && horizontal(ts)) {
    const mx = (x1 + x2) / 2;
    pts = [{ x: x1, y: y1 }, { x: mx, y: y1 }, { x: mx, y: y2 }, { x: x2, y: y2 }];
  } else if (!horizontal(fs) && !horizontal(ts)) {
    const my = (y1 + y2) / 2;
    pts = [{ x: x1, y: y1 }, { x: x1, y: my }, { x: x2, y: my }, { x: x2, y: y2 }];
  } else if (horizontal(fs)) {
    pts = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }];
  } else {
    pts = [{ x: x1, y: y1 }, { x: x1, y: y2 }, { x: x2, y: y2 }];
  }
  // Label sits at the middle of the longest leg.
  let best = { len: -1, x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  for (let i = 1; i < pts.length; i += 1) {
    const len = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    if (len > best.len) {
      best = { len, x: (pts[i]!.x + pts[i - 1]!.x) / 2, y: (pts[i]!.y + pts[i - 1]!.y) / 2 };
    }
  }
  return { path: roundedPolyline(pts), midX: best.x, midY: best.y };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a standalone clean SVG snapshot of the active whiteboard page
 * (used for SVG export, PNG rasterization, and crisp previews).
 */
export function serializeWhiteboardPageToSvg(
  page: WhiteboardPage,
  darkMode = false,
): string {
  const bg = darkMode ? "#191919" : "#FFFFFF";
  const ink = darkMode ? "#EFEFEF" : "#0B0B0B";
  const gridColor = darkMode ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.02)";

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of page.elements) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + el.width);
    maxY = Math.max(maxY, el.y + el.height);
  }
  for (const conn of page.connectors) {
    const pts = resolveConnectorEndpoints(conn, page.elements);
    minX = Math.min(minX, pts.x1, pts.x2);
    minY = Math.min(minY, pts.y1, pts.y2);
    maxX = Math.max(maxX, pts.x1, pts.x2);
    maxY = Math.max(maxY, pts.y1, pts.y2);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 800;
    maxY = 500;
  }

  const pad = 48;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const vbW = Math.max(320, Math.ceil(maxX - minX + pad * 2));
  const vbH = Math.max(220, Math.ceil(maxY - minY + pad * 2));

  const sections = page.elements.filter((e) => e.type === "section");
  const others = page.elements.filter((e) => e.type !== "section");
  const ordered = [...sections, ...others];

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}">`,
    `<defs>`,
    `<pattern id="wb-grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="${gridColor}" stroke-width="1"/></pattern>`,
    `<marker id="wb-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="context-stroke"/></marker>`,
    `</defs>`,
    `<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${bg}"/>`,
    `<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="url(#wb-grid)"/>`,
  ];

  for (const el of ordered) {
    if (el.type === "section") {
      const fill = el.color ?? SECTION_COLORS[0]!.bg;
      const stroke = el.strokeColor ?? SECTION_COLORS[0]!.stroke;
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="1.25"/>`,
      );
      if (el.text) {
        parts.push(
          `<text x="${el.x + 4}" y="${el.y - 8}" fill="#6B6B6B" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="16">${escapeXml(el.text)}</text>`,
        );
      }
    } else if (el.type === "sticky") {
      const sw = resolveStickySwatch(el.color);
      const tilt = stickyTilt(el.id);
      parts.push(
        `<g transform="rotate(${tilt} ${el.x + el.width / 2} ${el.y + el.height / 2})"><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="2" fill="${sw.bg}"/>`,
      );
      if (el.text) {
        parts.push(
          `<text x="${el.x + 16}" y="${el.y + 32}" fill="${sw.text}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="15">${escapeXml(el.text.slice(0, 60))}</text>`,
        );
      }
      parts.push(`</g>`);
    } else if (el.type === "rect") {
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${escapeXml(el.color ?? "#FFFFFF")}" stroke="${escapeXml(el.strokeColor ?? "#D1D1D1")}" stroke-width="${el.strokeWidth ?? 1.75}"${el.strokeStyle === "dashed" ? ' stroke-dasharray="6 4"' : ""}/>`,
      );
      if (el.text) {
        parts.push(
          `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + 5}" text-anchor="middle" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="13.5" font-weight="550">${escapeXml(el.text.slice(0, 48))}</text>`,
        );
      }
    } else if (el.type === "oval") {
      parts.push(
        `<ellipse cx="${el.x + el.width / 2}" cy="${el.y + el.height / 2}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${escapeXml(el.color ?? "#FFFFFF")}" stroke="${escapeXml(el.strokeColor ?? "#D1D1D1")}" stroke-width="${el.strokeWidth ?? 1.75}"${el.strokeStyle === "dashed" ? ' stroke-dasharray="6 4"' : ""}/>`,
      );
      if (el.text) {
        parts.push(
          `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + 5}" text-anchor="middle" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="13.5" font-weight="550">${escapeXml(el.text.slice(0, 48))}</text>`,
        );
      }
    } else if (el.type === "diamond") {
      const cx = el.x + el.width / 2;
      const cy = el.y + el.height / 2;
      const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(el.color ?? "#FFFFFF")}" stroke="${escapeXml(el.strokeColor ?? "#D1D1D1")}" stroke-width="${el.strokeWidth ?? 1.75}"${el.strokeStyle === "dashed" ? ' stroke-dasharray="6 4"' : ""}/>`,
      );
      if (el.text) {
        parts.push(
          `<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="13" font-weight="550">${escapeXml(el.text.slice(0, 36))}</text>`,
        );
      }
    } else if (el.type === "text") {
      const preset = FONT_SIZE_PRESETS[el.fontSize ?? "large"];
      parts.push(
        `<text x="${el.x + 4}" y="${el.y + preset.px}" fill="${escapeXml(el.color && el.color !== "currentColor" ? el.color : ink)}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="${preset.px}" font-weight="${preset.weight}">${escapeXml((el.text ?? "").slice(0, 80))}</text>`,
      );
    } else if (el.type === "draw" && el.points && el.points.length > 1) {
      const absPts = el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
      const stroke = el.color && el.color !== "currentColor" ? el.color : ink;
      parts.push(
        `<path d="${buildSmoothPath(absPts)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${el.strokeWidth ?? 5}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    } else if (el.type === "link") {
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${darkMode ? "#1a1a1a" : "#ffffff"}" stroke="${darkMode ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)"}" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${el.x + 14}" y="${el.y + 28}" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="13" font-weight="600">${escapeXml((el.text || el.url || "Link").slice(0, 42))}</text>`,
      );
    }
  }

  for (const conn of page.connectors) {
    const { x1, y1, x2, y2, fromSide, toSide } = resolveConnectorEndpoints(conn, page.elements);
    const { path, midX, midY } = buildConnectorPath(x1, y1, x2, y2, conn.route, fromSide, toSide);
    const stroke = conn.color && conn.color !== "currentColor" ? conn.color : ink;
    const heads = conn.heads ?? "arrow";
    parts.push(
      `<path d="${path}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="2"${conn.style === "dashed" ? ' stroke-dasharray="6 4"' : ""}${heads === "arrow" || heads === "both" ? ' marker-end="url(#wb-arrow)"' : ""}${heads === "both" ? ' marker-start="url(#wb-arrow)"' : ""}/>`,
    );
    if (conn.label) {
      parts.push(
        `<text x="${midX}" y="${midY - 6}" text-anchor="middle" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="11.5" font-weight="550">${escapeXml(conn.label)}</text>`,
      );
    }
  }

  parts.push(`</svg>`);
  return parts.join("");
}
