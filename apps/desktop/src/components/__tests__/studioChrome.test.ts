import { describe, expect, it } from "vitest";
import type { Artifact } from "@karli/protocol";
import { opensInNativeStudio } from "../studios/studioRouting";

const artifact = (over: Partial<Artifact>): Artifact =>
  ({ id: "a", title: "Untitled", kind: "html", category: "app", sourceCode: "", uiState: {}, ...over }) as Artifact;

describe("studio chrome routing", () => {
  it("knows which artifacts draw their own title pill", () => {
    for (const category of ["docs", "sheets", "data", "whiteboard", "design", "design-system", "video-editing", "app"] as const) {
      expect(opensInNativeStudio(artifact({ category }))).toBe(true);
    }
    expect(opensInNativeStudio(artifact({ category: "slides" }))).toBe(true);
  });

  it("gives raw code/svg/preview-url artifacts the shell's pill", () => {
    expect(opensInNativeStudio(artifact({ category: "app", kind: "preview-url" }))).toBe(false);
    expect(opensInNativeStudio(artifact({ category: "sheets", kind: "code" }))).toBe(false);
    expect(opensInNativeStudio(artifact({ category: "slides", sourceCode: "<section>Hand-written deck</section>" }))).toBe(false);
  });
});
