import { inferArtifactCategory } from "@karli/artifacts";
import type { Artifact } from "@karli/protocol";
import { isLegacySlidesTemplate, parseDeck } from "./slidesModel.js";

const NATIVE_STUDIOS = new Set(["whiteboard", "design", "design-system", "docs", "sheets", "data", "video-editing", "app"]);

/**
 * Whether the artifact opens in one of Karli's own studios (which draw their own title pill)
 * rather than the sandboxed frame (which gets the shell's generic one).
 */
export function opensInNativeStudio(artifact: Artifact): boolean {
  const category = inferArtifactCategory(artifact);
  if (category === "slides") {
    return parseDeck(artifact.uiState) !== null || !artifact.sourceCode.trim() || isLegacySlidesTemplate(artifact.sourceCode);
  }
  const external =
    artifact.kind === "preview-url" || artifact.kind === "svg" || artifact.kind === "code" || artifact.kind === "mermaid";
  return !external && NATIVE_STUDIOS.has(category);
}
