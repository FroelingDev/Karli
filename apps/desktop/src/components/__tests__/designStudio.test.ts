import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN_TOKENS, type DesignBoard } from "@karli/design";
import { buildArtboardSrcDoc, buildExportArtboardHtml } from "../studios/design/designFrame";

const sampleBoard: DesignBoard = {
  id: "landing",
  title: "Landing Hero",
  pageId: "page-1",
  x: 0,
  y: 0,
  w: 1280,
  h: 820,
  html: `<section><h1>Build faster</h1><button data-nav="pricing">See pricing</button></section>`,
  css: `h1 { color: var(--ds-accent); }`,
  background: "#ffffff",
  isInteractive: true,
};

describe("DesignStudio artboard frame builder", () => {
  it("builds a sealed CSP iframe srcDoc with shared tokens, board CSS, and bridge script", () => {
    const doc = buildArtboardSrcDoc(sampleBoard, DEFAULT_DESIGN_TOKENS, ".pill { border-radius: 999px; }", "view");
    expect(doc).toContain("Content-Security-Policy");
    expect(doc).toContain("connect-src 'none'");
    expect(doc).toContain("--ds-accent: #0e9f84");
    expect(doc).toContain(".pill { border-radius: 999px; }");
    expect(doc).toContain("h1 { color: var(--ds-accent); }");
    expect(doc).toContain("Build faster");
    expect(doc).toContain("__karliDesign");
    expect(doc).toContain("data-nav");
  });

  it("builds a clean standalone export HTML without studio bridge scripts", () => {
    const html = buildExportArtboardHtml(sampleBoard, DEFAULT_DESIGN_TOKENS, ".pill { display: inline-flex; }");
    expect(html).toContain("<title>Landing Hero</title>");
    expect(html).toContain("--ds-accent: #0e9f84");
    expect(html).toContain("Build faster");
    expect(html).not.toContain("__karliDesign");
  });
});
