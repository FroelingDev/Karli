import * as React from "react";
import {
  KarliArtifactFrame,
  inferArtifactCategory,
  type KarliArtifactFrameHandle,
} from "@karli/artifacts";
import type { Artifact, ArtifactCollaborator } from "@karli/protocol";
import { AppStudio } from "./AppStudio.js";
import { ClaudeWhiteboardStudio } from "./ClaudeWhiteboardStudio.js";
import { DesignStudio } from "./design/DesignStudio.js";
import { DesignSystemStudio } from "./DesignSystemStudio.js";
import { SheetsStudio } from "./sheets/SheetsStudio.js";
import { DataStudio } from "./data/DataStudio.js";
import { RemotionVideoStudio } from "./RemotionVideoStudio.js";
import { SlidesStudio } from "./SlidesStudio.js";
import { isLegacySlidesTemplate, parseDeck } from "./slidesModel.js";
export { opensInNativeStudio } from "./studioRouting.js";
import { TiptapDocsStudio, type DocsStudioShell } from "./TiptapDocsStudio.js";

export interface NativeArtifactRendererProps {
  artifact: Artifact;
  collaborators: ArtifactCollaborator[];
  frameRef: React.RefObject<KarliArtifactFrameHandle | null>;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  /** Every artifact the client knows (Data sources read Sheets live). */
  artifactsById?: Record<string, Artifact>;
  onAddComment?: (quote: string, body: string) => Promise<void>;
  onTextSelect: (selectedText: string) => void;
  onCursorMove: (cursor: { x: number; y: number; section?: string }) => void;
  fetchVersions?: (artifactId: string) => Promise<Artifact[]>;
  onRestoreVersion?: (artifactId: string, version: number) => Promise<Artifact | null>;
  /** Shell-level canvas wiring shared with comment pins and Ask Karli pointing. */
  canvas?: {
    currentUserName: string;
    readOnly: boolean;
    commentMode: boolean;
    onToggleCommentMode: () => void;
    onActivePageChange: (pageId: string) => void;
    onViewportChange: (viewport: { x: number; y: number; zoom: number }) => void;
    onPointElementToKarli: (elementId: string, label: string) => void;
    onCommentOnElement: (elementId: string, label: string, xPct: number, yPct: number) => void;
    onOpenAsk?: () => void;
    askOpen?: boolean;
  };
  /** Docs-only shell wiring: text-anchored comments and inline Ask Karli. */
  docs?: DocsStudioShell;
}

/**
 * Renders every built-in Karli artifact studio using a real, production-grade open-source
 * React engine (native Claude-style whiteboard, native Design artboard studio, Tiptap, native Sheets, the Data studio, Remotion Player) directly in React
 * with zero iframe scrollbars/clipping, falling back to the sandboxed KarliArtifactFrame for
 * custom AI-generated HTML/React/SVG/App/preview-url artifacts.
 */
export function NativeArtifactRenderer({
  artifact,
  collaborators,
  frameRef,
  onStateChange,
  onSendToKarli,
  artifactsById,
  onAddComment,
  onTextSelect,
  onCursorMove,
  fetchVersions,
  onRestoreVersion,
  canvas,
  docs,
}: NativeArtifactRendererProps): React.ReactElement {
  const category = inferArtifactCategory(artifact);

  // If the user/AI created custom full-page HTML/SVG/code for Slides, App, or a custom web page,
  // render it in the sandboxed iframe; otherwise use the dedicated native open-source studio!
  // Native Slides: decks in `uiState.deck`, brand-new decks, and the old built-in template
  // (migrated on open). Custom HTML decks Karli wrote by hand keep the sandboxed frame.
  const useSlidesStudio =
    category === "slides" &&
    (parseDeck(artifact.uiState) !== null ||
      !artifact.sourceCode.trim() ||
      isLegacySlidesTemplate(artifact.sourceCode));

  if (useSlidesStudio) {
    return (
      <SlidesStudio
        artifact={artifact}
        readOnly={canvas?.readOnly}
        onStateChange={onStateChange}
        onSendToKarli={onSendToKarli}
        onActivePageChange={canvas?.onActivePageChange}
        onPointElementToKarli={canvas?.onPointElementToKarli}
        onCommentOnElement={canvas?.onCommentOnElement}
      />
    );
  }

  const isCustomExternalHtml =
    artifact.kind === "preview-url" ||
    artifact.kind === "svg" ||
    artifact.kind === "code" ||
    artifact.kind === "mermaid" ||
    category === "slides";

  if (!isCustomExternalHtml) {
    switch (category) {
      case "app":
        return (
          <AppStudio
            artifact={artifact}
            collaborators={collaborators}
            frameRef={frameRef}
            readOnly={canvas?.readOnly}
            fetchVersions={fetchVersions}
            onRestoreVersion={onRestoreVersion}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
            onTextSelect={onTextSelect}
            onCursorMove={onCursorMove}
          />
        );
      case "whiteboard":
        return (
          <ClaudeWhiteboardStudio
            artifact={artifact}
            collaborators={collaborators}
            currentUserName={canvas?.currentUserName}
            readOnly={canvas?.readOnly}
            commentMode={canvas?.commentMode}
            onToggleCommentMode={canvas?.onToggleCommentMode}
            onActivePageChange={canvas?.onActivePageChange}
            onViewportChange={canvas?.onViewportChange}
            onPointElementToKarli={canvas?.onPointElementToKarli}
            onCommentOnElement={canvas?.onCommentOnElement}
            onOpenAsk={canvas?.onOpenAsk}
            askOpen={canvas?.askOpen}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
            onCursorMove={onCursorMove}
          />
        );
      case "design":
        return (
          <DesignStudio
            artifact={artifact}
            collaborators={collaborators}
            artifactsById={artifactsById}
            readOnly={canvas?.readOnly}
            commentMode={canvas?.commentMode}
            onToggleCommentMode={canvas?.onToggleCommentMode}
            onActivePageChange={canvas?.onActivePageChange}
            onViewportChange={canvas?.onViewportChange}
            onPointElementToKarli={canvas?.onPointElementToKarli}
            onCommentOnElement={canvas?.onCommentOnElement}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
            onCursorMove={onCursorMove}
          />
        );
      case "design-system":
        return (
          <DesignSystemStudio
            artifact={artifact}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
          />
        );
      case "docs":
        return (
          <TiptapDocsStudio
            artifact={artifact}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
            onAddComment={onAddComment}
            onTextSelect={onTextSelect}
            shell={docs}
          />
        );
      case "sheets":
        return (
          <SheetsStudio
            artifact={artifact}
            readOnly={canvas?.readOnly}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
          />
        );
      case "data":
        return (
          <DataStudio
            artifact={artifact}
            readOnly={canvas?.readOnly}
            artifactsById={artifactsById}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
          />
        );
      case "video-editing":
        return (
          <RemotionVideoStudio
            artifact={artifact}
            onStateChange={onStateChange}
            onSendToKarli={onSendToKarli}
          />
        );
    }
  }

  return (
    <KarliArtifactFrame
      ref={frameRef}
      artifact={artifact}
      collaborators={collaborators}
      onStateChange={onStateChange}
      onSendToKarli={(_id, text) => onSendToKarli(text)}
      onTextSelect={(_id, text) => onTextSelect(text)}
      onCursorMove={(_id, cursor) => onCursorMove(cursor)}
    />
  );
}
