import { describe, expect, it } from "vitest";
import {
  ARTIFACT_TEMPLATE_CATALOG,
  DEMO_FOCUS_PLANNER_HTML,
  buildArtifactSrcDoc,
  createArtifactTemplateSource,
  inferArtifactCategory,
  isArtifactToHostMessage,
} from "../index.js";

describe("@karli/artifacts", () => {
  it("builds a sandboxed HTML document with injected karliArtifact bridge and XSS-safe state", () => {
    const doc = buildArtifactSrcDoc({
      id: "11111111-1111-4111-8111-111111111111",
      threadId: "22222222-2222-4222-8222-222222222222",
      title: "Focus Planner",
      kind: "html",
      version: 1,
      sourceCode: DEMO_FOCUS_PLANNER_HTML,
      uiState: { note: "</script><script>alert(1)</script>" },
      updatedAt: "2026-12-09T12:00:00.000Z",
    });

    expect(doc).toContain("window.karliArtifact");
    expect(doc).toContain("Weekly Focus");
    expect(doc).not.toContain("</script><script>alert(1)</script>");
    expect(doc).toContain("\\u003c/script\\u003e");
  });

  it("renders markdown and svg artifacts cleanly", () => {
    const md = buildArtifactSrcDoc({
      id: "11111111-1111-4111-8111-111111111111",
      threadId: "22222222-2222-4222-8222-222222222222",
      title: "Architecture Brief",
      kind: "markdown",
      version: 1,
      sourceCode: "First paragraph\n\nSecond paragraph",
      uiState: {},
      updatedAt: "2026-12-09T12:00:00.000Z",
    });
    expect(md).toContain("<article>");
    expect(md).toContain("Architecture Brief");

    const svg = buildArtifactSrcDoc({
      id: "11111111-1111-4111-8111-111111111111",
      threadId: "22222222-2222-4222-8222-222222222222",
      title: "Diagram",
      kind: "svg",
      version: 1,
      sourceCode: "<svg><circle r='10'/></svg>",
      uiState: {},
      updatedAt: "2026-12-09T12:00:00.000Z",
    });
    expect(svg).toContain("<circle r='10'/>");
  });

  it("validates ArtifactToHostMessage envelopes", () => {
    expect(
      isArtifactToHostMessage({
        type: "karli:artifact:state-change",
        artifactId: "11111111-1111-4111-8111-111111111111",
        uiState: { count: 2 },
      }),
    ).toBe(true);

    expect(isArtifactToHostMessage({ type: "other:msg" })).toBe(false);
  });

  it("generates interactive starter studios for all artifact categories with live collab bridge", () => {
    expect(ARTIFACT_TEMPLATE_CATALOG.map((t) => t.category)).toEqual([
      "docs",
      "slides",
      "sheets",
      "design",
      "data",
      "whiteboard",
      "video-editing",
      "app",
      "design-system",
    ]);

    for (const tpl of ARTIFACT_TEMPLATE_CATALOG) {
      const generated = createArtifactTemplateSource(tpl.category, `Team ${tpl.label}`);
      expect(generated.title).toBe(`Team ${tpl.label}`);
      expect(generated.sourceCode.length).toBeGreaterThan(400);
      expect(generated.sourceCode).toContain("window.karliArtifact");

      const doc = buildArtifactSrcDoc({
        id: "11111111-1111-4111-8111-111111111111",
        threadId: "22222222-2222-4222-8222-222222222222",
        title: generated.title,
        kind: generated.kind,
        category: tpl.category,
        version: 1,
        sourceCode: generated.sourceCode,
        uiState: {},
        updatedAt: "2026-12-09T12:00:00.000Z",
      });
      expect(doc).toContain("karli:host:collaborators");
      expect(doc).toContain("karli:artifact:cursor");
      expect(
        inferArtifactCategory({
          category: tpl.category,
          kind: generated.kind,
          title: generated.title,
          sourceCode: generated.sourceCode,
        }),
      ).toBe(tpl.category);
    }
  });

  it("injects runtime error/console capture and renders native studio uiState fallbacks for mobile WebView", () => {
    const appDoc = buildArtifactSrcDoc({
      id: "11111111-1111-4111-8111-111111111111",
      threadId: "22222222-2222-4222-8222-222222222222",
      title: "Counter App",
      kind: "html",
      category: "app",
      version: 1,
      sourceCode: "<div>Hello App</div>",
      uiState: {},
      updatedAt: "2026-12-10T12:00:00.000Z",
    });
    expect(appDoc).toContain("karli:artifact:runtime-error");
    expect(appDoc).toContain("karli:artifact:runtime-log");

    const mobileDesignDoc = buildArtifactSrcDoc({
      id: "11111111-1111-4111-8111-111111111112",
      threadId: "22222222-2222-4222-8222-222222222222",
      title: "Mobile Landing",
      kind: "html",
      category: "design",
      version: 1,
      sourceCode: "",
      uiState: {
        design: {
          order: ["hero"],
          boards: {
            hero: { title: "Hero Screen", w: 390, h: 844, html: "<h1>Welcome</h1>" },
          },
        },
      },
      updatedAt: "2026-12-10T12:00:00.000Z",
    });
    expect(mobileDesignDoc).toContain("Hero Screen");
    expect(mobileDesignDoc).toContain("<h1>Welcome</h1>");
  });
});
