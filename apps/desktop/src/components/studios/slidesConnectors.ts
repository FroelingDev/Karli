/**
 * Geometry for `<x-connector x1 y1 x2 y2 head route>` lines (Claude's slide format):
 * coordinates are px or % of the containing box, heads keep a constant size, and routes are
 * `straight`, `hv` (across then down), `vh` (down then across) or `elbow` (three segments).
 * Pure functions so they can be tested without a DOM.
 */

export type HeadKind = "none" | "open" | "filled";
export type ConnectorRoute = "straight" | "hv" | "vh" | "elbow";

export interface ConnectorAttrs {
  x1?: string | null;
  y1?: string | null;
  x2?: string | null;
  y2?: string | null;
  head?: string | null;
  headStart?: string | null;
  headEnd?: string | null;
  route?: string | null;
}

export interface Point {
  x: number;
  y: number;
}

export interface ConnectorHead {
  kind: Exclude<HeadKind, "none">;
  /** Tip, then the two wing points. */
  points: [Point, Point, Point];
}

export interface ConnectorGeometry {
  /** The line to stroke (already shortened under filled heads). */
  line: Point[];
  /** The untrimmed route, start to end (endpoint handles sit on its ends). */
  route: Point[];
  heads: ConnectorHead[];
  /** Bounding box of the line and heads, in container px. */
  box: { x: number; y: number; w: number; h: number };
}

export const MAX_CONNECTOR_WIDTH = 32;

/** "120", "120px" or "25%" (of `size`) → px. Anything else → 0. */
export function parseCoord(value: string | null | undefined, size: number): number {
  const v = (value ?? "").trim();
  if (!v) return 0;
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return v.endsWith("%") ? (n / 100) * size : n;
}

function headKind(v: string | null | undefined): HeadKind | null {
  return v === "none" || v === "open" || v === "filled" ? v : null;
}

/** Which heads to draw: `head="end|both|none"` (default end), overridden per side by head-start/head-end. */
export function resolveHeads(attrs: ConnectorAttrs): { start: HeadKind; end: HeadKind } {
  const head = attrs.head === "both" || attrs.head === "none" ? attrs.head : "end";
  return {
    start: headKind(attrs.headStart) ?? (head === "both" ? "filled" : "none"),
    end: headKind(attrs.headEnd) ?? (head === "none" ? "none" : "filled"),
  };
}

export function resolveRoute(v: string | null | undefined): ConnectorRoute {
  return v === "hv" || v === "vh" || v === "elbow" ? v : "straight";
}

/** Head length for a stroke width: constant-ish, growing a little with thick lines. */
export function headLength(strokeWidth: number): number {
  return 14 + strokeWidth * 2.5;
}

export function routePoints(a: Point, b: Point, route: ConnectorRoute): Point[] {
  if (route === "hv") return [a, { x: b.x, y: a.y }, b];
  if (route === "vh") return [a, { x: a.x, y: b.y }, b];
  if (route === "elbow") {
    if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
      const mx = (a.x + b.x) / 2;
      return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
    }
    const my = (a.y + b.y) / 2;
    return [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
  }
  return [a, b];
}

/** Drops zero-length segments so head directions are always defined. */
function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.01) out.push(p);
  }
  return out.length >= 2 ? out : [points[0]!, points[points.length - 1]!];
}

function makeHead(tip: Point, from: Point, kind: Exclude<HeadKind, "none">, len: number): ConnectorHead {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const half = len * 0.5;
  const bx = tip.x - ux * len;
  const by = tip.y - uy * len;
  return {
    kind,
    points: [tip, { x: bx - uy * half, y: by + ux * half }, { x: bx + uy * half, y: by - ux * half }],
  };
}

export function connectorGeometry(attrs: ConnectorAttrs, width: number, height: number, strokeWidth = 2): ConnectorGeometry {
  const sw = Math.max(1, Math.min(MAX_CONNECTOR_WIDTH, strokeWidth));
  const a = { x: parseCoord(attrs.x1, width), y: parseCoord(attrs.y1, height) };
  const b = { x: parseCoord(attrs.x2, width), y: parseCoord(attrs.y2, height) };
  const route = dedupe(routePoints(a, b, resolveRoute(attrs.route)));
  const heads = resolveHeads(attrs);
  const len = headLength(sw);
  const line = route.map((p) => ({ ...p }));
  const out: ConnectorHead[] = [];
  const total = route.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p.x - route[i - 1]!.x, p.y - route[i - 1]!.y)), 0);
  // Short lines get smaller heads so they don't swallow the line.
  const hl = Math.min(len, Math.max(4, total / ((heads.start !== "none" ? 1 : 0) + (heads.end !== "none" ? 1 : 0) || 1) * 0.6));

  const trim = (end: "start" | "end", by: number) => {
    const i = end === "end" ? line.length - 1 : 0;
    const j = end === "end" ? i - 1 : 1;
    const p = line[i]!;
    const q = line[j]!;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d <= 0) return;
    const t = Math.min(by, d * 0.9) / d;
    line[i] = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
  };

  if (heads.end !== "none") {
    out.push(makeHead(route[route.length - 1]!, route[route.length - 2]!, heads.end, hl));
    if (heads.end === "filled") trim("end", hl * 0.8);
  }
  if (heads.start !== "none") {
    out.push(makeHead(route[0]!, route[1]!, heads.start, hl));
    if (heads.start === "filled") trim("start", hl * 0.8);
  }

  const all = [...route, ...out.flatMap((h) => h.points)];
  const pad = sw / 2;
  const minX = Math.min(...all.map((p) => p.x)) - pad;
  const minY = Math.min(...all.map((p) => p.y)) - pad;
  const maxX = Math.max(...all.map((p) => p.x)) + pad;
  const maxY = Math.max(...all.map((p) => p.y)) + pad;
  return { line, route, heads: out, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

export function pointsAttr(points: Point[]): string {
  return points.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
