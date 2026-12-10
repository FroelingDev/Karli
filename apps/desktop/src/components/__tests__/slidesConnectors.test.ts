import { describe, expect, it } from "vitest";
import {
  connectorGeometry,
  headLength,
  parseCoord,
  pointsAttr,
  resolveHeads,
  resolveRoute,
  routePoints,
} from "../studios/slidesConnectors";

describe("parseCoord", () => {
  it("reads px, bare numbers and percentages", () => {
    expect(parseCoord("120", 1920)).toBe(120);
    expect(parseCoord("120px", 1920)).toBe(120);
    expect(parseCoord("25%", 1920)).toBe(480);
  });

  it("treats missing or junk values as 0", () => {
    expect(parseCoord(null, 100)).toBe(0);
    expect(parseCoord("", 100)).toBe(0);
    expect(parseCoord("abc", 100)).toBe(0);
  });
});

describe("resolveHeads", () => {
  it("defaults to a filled head at the end", () => {
    expect(resolveHeads({})).toEqual({ start: "none", end: "filled" });
  });

  it("supports both and none", () => {
    expect(resolveHeads({ head: "both" })).toEqual({ start: "filled", end: "filled" });
    expect(resolveHeads({ head: "none" })).toEqual({ start: "none", end: "none" });
  });

  it("lets head-start / head-end override each side", () => {
    expect(resolveHeads({ head: "both", headStart: "open" })).toEqual({ start: "open", end: "filled" });
    expect(resolveHeads({ head: "none", headEnd: "open" })).toEqual({ start: "none", end: "open" });
    expect(resolveHeads({ headEnd: "bogus" })).toEqual({ start: "none", end: "filled" });
  });
});

describe("routes", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 40 };

  it("falls back to straight", () => {
    expect(resolveRoute("zigzag")).toBe("straight");
    expect(routePoints(a, b, "straight")).toEqual([a, b]);
  });

  it("bends hv, vh and elbow routes", () => {
    expect(routePoints(a, b, "hv")).toEqual([a, { x: 100, y: 0 }, b]);
    expect(routePoints(a, b, "vh")).toEqual([a, { x: 0, y: 40 }, b]);
    // Wider than tall: elbow splits horizontally.
    expect(routePoints(a, b, "elbow")).toEqual([a, { x: 50, y: 0 }, { x: 50, y: 40 }, b]);
    // Taller than wide: elbow splits vertically.
    expect(routePoints(a, { x: 40, y: 100 }, "elbow")).toEqual([a, { x: 0, y: 50 }, { x: 40, y: 50 }, { x: 40, y: 100 }]);
  });
});

describe("connectorGeometry", () => {
  it("shortens the line under a filled end head and keeps the route intact", () => {
    const g = connectorGeometry({ x1: "0", y1: "0", x2: "200", y2: "0" }, 1920, 1080, 2);
    expect(g.route).toEqual([{ x: 0, y: 0 }, { x: 200, y: 0 }]);
    expect(g.heads).toHaveLength(1);
    expect(g.heads[0]!.kind).toBe("filled");
    expect(g.heads[0]!.points[0]).toEqual({ x: 200, y: 0 });
    const len = headLength(2);
    expect(g.line[1]!.x).toBeCloseTo(200 - len * 0.8);
    expect(g.line[0]).toEqual({ x: 0, y: 0 });
  });

  it("does not trim under open heads", () => {
    const g = connectorGeometry({ x1: "0", y1: "0", x2: "200", y2: "0", headEnd: "open" }, 1920, 1080);
    expect(g.line[1]).toEqual({ x: 200, y: 0 });
  });

  it("resolves percentage coordinates against the container", () => {
    const g = connectorGeometry({ x1: "10%", y1: "50%", x2: "90%", y2: "50%", head: "none" }, 1000, 500);
    expect(g.route).toEqual([{ x: 100, y: 250 }, { x: 900, y: 250 }]);
    expect(g.heads).toHaveLength(0);
    expect(g.box).toEqual({ x: 99, y: 249, w: 802, h: 2 });
  });

  it("shrinks heads on very short lines", () => {
    const g = connectorGeometry({ x1: "0", y1: "0", x2: "10", y2: "0", head: "both" }, 100, 100, 2);
    const head = g.heads[0]!;
    const length = Math.hypot(head.points[0].x - (head.points[1].x + head.points[2].x) / 2, head.points[0].y - (head.points[1].y + head.points[2].y) / 2);
    expect(length).toBeLessThan(10);
  });

  it("clamps stroke width", () => {
    const g = connectorGeometry({ x1: "0", y1: "0", x2: "1000", y2: "0", head: "none" }, 1920, 1080, 500);
    expect(g.box.h).toBe(32);
  });

  it("formats points for SVG", () => {
    expect(pointsAttr([{ x: 1.234, y: 5 }, { x: 10, y: 20.5 }])).toBe("1.23,5 10,20.5");
  });
});
