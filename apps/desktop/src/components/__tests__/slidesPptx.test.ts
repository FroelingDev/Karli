import { describe, expect, it } from "vitest";
import { firstFontFamily, flatten, parseCssColor } from "../studios/slidesPptx";

describe("parseCssColor", () => {
  it("reads rgb and rgba", () => {
    expect(parseCssColor("rgb(255, 0, 16)")).toEqual({ hex: "FF0010", alpha: 1 });
    expect(parseCssColor("rgba(0, 0, 0, 0.5)")).toEqual({ hex: "000000", alpha: 0.5 });
    expect(parseCssColor("rgb(10 20 30 / 25%)")).toEqual({ hex: "0A141E", alpha: 0.25 });
  });

  it("reads color(srgb …)", () => {
    expect(parseCssColor("color(srgb 1 0.5 0)")).toEqual({ hex: "FF8000", alpha: 1 });
    expect(parseCssColor("color(srgb 0 0 1 / 0.4)")).toEqual({ hex: "0000FF", alpha: 0.4 });
  });

  it("rejects anything else", () => {
    expect(parseCssColor("red")).toBeNull();
    expect(parseCssColor("linear-gradient(red, blue)")).toBeNull();
  });
});

describe("flatten", () => {
  it("returns opaque colours unchanged", () => {
    expect(flatten({ hex: "123456", alpha: 1 }, { hex: "000000", alpha: 1 })).toBe("123456");
  });

  it("blends see-through colours onto the backdrop (white by default)", () => {
    expect(flatten({ hex: "000000", alpha: 0.5 }, null)).toBe("808080");
    expect(flatten({ hex: "FFFFFF", alpha: 0.25 }, { hex: "000000", alpha: 1 })).toBe("404040");
  });
});

describe("firstFontFamily", () => {
  it("takes the first family without quotes", () => {
    expect(firstFontFamily('"Space Grotesk", Inter, sans-serif')).toBe("Space Grotesk");
  });

  it("maps generic families to installed fonts", () => {
    expect(firstFontFamily("sans-serif")).toBe("Arial");
    expect(firstFontFamily("ui-monospace, monospace")).toBe("Menlo");
    expect(firstFontFamily("")).toBe("Arial");
  });
});
