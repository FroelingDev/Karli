import * as React from "react";
import {
  ARTIFACT_TEMPLATE_CATALOG,
  inferArtifactCategory,
  type KarliArtifactFrameHandle,
} from "@karli/artifacts";
import type {
  Artifact,
  ArtifactAccessEntry,
  ArtifactAccessLevel,
  ArtifactCategory,
  ArtifactCollaborator,
  ArtifactComment,
  ArtifactCommentAnchor,
  AttachmentRef,
  KarliEvent,
  Team,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { ArtifactSharePopover } from "./ArtifactSharePopover.js";
import { renderCategoryIcon } from "./ArtifactsPage.js";
import { NativeArtifactRenderer, opensInNativeStudio } from "./studios/NativeArtifactRenderer.js";
import { PillMenuItem, StudioTitlePill } from "./studios/StudioTitlePill.js";
import { AskKarliOverlay, type PointedElementRef } from "./studios/AskKarliOverlay.js";
import { KarliMark } from "./KarliMark.js";
import { SpatialCommentsLayer } from "./studios/SpatialCommentsLayer.js";
import {
  ArrowRightGlassIcon,
  ArtifactGlassIcon,
  CloseGlassIcon,
  CodeGlassIcon,
  CollapseGlassIcon,
  CommentGlassIcon,
  CopyGlassIcon,
  DownloadGlassIcon,
  CheckGlassIcon,
  ExpandGlassIcon,
  FileAttachGlassIcon,
  HistoryGlassIcon,
  LinkGlassIcon,
  MoreDotsGlassIcon,
  PlusGlassIcon,
  PreviewGlassIcon,
  RenameGlassIcon,
  ShareGlassIcon,
  SaveGlassIcon,
  SendGlassIcon,
  TrashGlassIcon,
  UsersGlassIcon,
} from "./GlassIcons.js";
import {
  InlineQuoteInput,
  type ComposerQuoteRef,
  type InlineQuoteInputHandle,
} from "./InlineQuoteInput.js";
import { serializeHtmlToMarkdown } from "./studios/TiptapDocsStudio.js";
import { MarkdownMessage } from "./MarkdownMessage.js";

export interface ArtifactFullPageViewProps {
  artifact: Artifact;
  /** Every artifact the client knows, for studios that read other artifacts (Data reads Sheets). */
  artifactsById?: Record<string, Artifact>;
  openArtifacts?: Artifact[];
  layout?: "split" | "full";
  teams?: Team[];
  collaborators?: ArtifactCollaborator[];
  comments?: ArtifactComment[];
  daemonUrl?: string;
  currentUserName?: string;
  participantId?: string;
  threadEvents: KarliEvent[];
  streamingText: string;
  isKarliWorking: boolean;
  isConnected: boolean;
  fetchVersions: (artifactId: string) => Promise<Artifact[]>;
  fetchComments?: (artifactId: string) => Promise<ArtifactComment[]>;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSaveSource?: (artifactId: string, sourceCode: string, title?: string) => void;
  onRestoreVersion?: (artifactId: string, version: number) => Promise<Artifact | null>;
  onUpdateMeta?: (
    artifactId: string,
    patch: {
      title?: string;
      teamId?: string | null;
      sharedWithTeam?: boolean;
      ensureShareCode?: boolean;
      accessLevel?: ArtifactAccessLevel;
      peopleWithAccess?: ArtifactAccessEntry[];
      designSystemId?: string | null;
    },
  ) => Promise<Artifact | null>;
  onAddComment?: (
    artifactId: string,
    input: {
      authorName?: string;
      authorColor?: string;
      quote?: string;
      body: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
    },
  ) => Promise<ArtifactComment | null>;
  onUpdateComment?: (
    artifactId: string,
    commentId: string,
    patch: {
      resolved?: boolean;
      body?: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
      addReply?: { authorName: string; authorColor?: string; body: string };
      toggleReaction?: { emoji: string; authorName: string };
    },
  ) => Promise<void>;
  onToggleResolveComment?: (
    artifactId: string,
    commentId: string,
    resolved: boolean,
  ) => Promise<void>;
  onDeleteComment?: (artifactId: string, commentId: string) => Promise<void>;
  onCreateTeam?: (input: { name: string; ownerName?: string }) => Promise<Team | null>;
  onJoinRoom?: (
    artifactId: string,
    participant: { id: string; name: string; color?: string },
  ) => void;
  onLeaveRoom?: (artifactId: string, participantId: string) => void;
  onPresenceUpdate?: (
    artifactId: string,
    participantId: string,
    presence: {
      status?: "viewing" | "editing";
      cursor?: { x: number; y: number; section?: string };
    },
  ) => void;
  onSelectTab?: (artifactId: string) => void;
  onCloseTab?: (artifactId: string) => void;
  onQuickCreateArtifact?: (category: ArtifactCategory, teamId?: string | null) => void;
  onToggleLayout?: () => void;
  onSendToKarli: (text: string, attachments?: AttachmentRef[]) => void;
  onUploadAttachment: (file: File) => Promise<AttachmentRef>;
  onClose: () => void;
  onDuplicateArtifact?: (artifactId: string) => Promise<void>;
  onDeleteArtifact?: (artifactId: string) => Promise<void>;
}

interface TurnIntoTarget {
  category: ArtifactCategory;
  label: string;
  prompt: (title: string, sourceLabel: string) => string;
}

const TURN_INTO_TARGETS: Record<string, TurnIntoTarget[]> = {
  docs: [
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this doc "${t}" as it is now, then make new slides from it. Leave the doc as it is.`,
    },
    {
      category: "design",
      label: "Design",
      prompt: (t) => `Read this doc "${t}" as it is now, then make a new Design artifact from it. Leave the doc as it is.`,
    },
    {
      category: "video-editing",
      label: "Video Editing",
      prompt: (t) => `Read this doc "${t}" as it is now, then make a new video animation from what it says. Leave the doc as it is.`,
    },
    {
      category: "sheets",
      label: "Sheets",
      prompt: (t) => `Read this doc "${t}" as it is now, then extract key structured tables into a new spreadsheet. Leave the doc as it is.`,
    },
  ],
  slides: [
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this deck "${t}" as it is now, then make a new doc from what it says. Leave the deck as it is.`,
    },
    {
      category: "design",
      label: "Design",
      prompt: (t) => `Read this deck "${t}" as it is now, then make a new Design artifact from what it says. Leave the deck as it is.`,
    },
    {
      category: "video-editing",
      label: "Video Editing",
      prompt: (t) => `Read this deck "${t}" as it is now, then make a new video animation from what it says. Leave the deck as it is.`,
    },
  ],
  design: [
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this design "${t}" as it is now, then make a new doc from what it shows. Leave the design as it is.`,
    },
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this design "${t}" as it is now, then make new slides from what it shows. Leave the design as it is.`,
    },
    {
      category: "video-editing",
      label: "Video Editing",
      prompt: (t) => `Read this design "${t}" as it is now, then make a new video animation from what it shows. Leave the design as it is.`,
    },
    {
      category: "app",
      label: "Interactive App",
      prompt: (t) => `Read this design "${t}" as it is now, then turn it into a working interactive app. Leave the design as it is.`,
    },
  ],
  data: [
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this data analysis "${t}" as it is now, then make an executive slide deck from its insights. Leave the data artifact as it is.`,
    },
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this data analysis "${t}" as it is now, then write a structured narrative report doc from it. Leave the data artifact as it is.`,
    },
    {
      category: "sheets",
      label: "Sheets",
      prompt: (t) => `Read this data analysis "${t}" as it is now, then export its dataset and formulas into a spreadsheet. Leave the data artifact as it is.`,
    },
  ],
  sheets: [
    {
      category: "data",
      label: "Data Visualization",
      prompt: (t) => `Read this spreadsheet "${t}" as it is now, then turn it into an interactive data dashboard. Leave the spreadsheet as it is.`,
    },
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this spreadsheet "${t}" as it is now, then summarize its numbers into a clean doc. Leave the spreadsheet as it is.`,
    },
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this spreadsheet "${t}" as it is now, then create presentation slides highlighting key metrics. Leave the spreadsheet as it is.`,
    },
  ],
  whiteboard: [
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this whiteboard "${t}" as it is now, then synthesize its diagram and notes into a structured doc. Leave the whiteboard as it is.`,
    },
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this whiteboard "${t}" as it is now, then turn its flow into presentation slides. Leave the whiteboard as it is.`,
    },
    {
      category: "design",
      label: "Design",
      prompt: (t) => `Read this whiteboard "${t}" as it is now, then refine it into a polished design layout. Leave the whiteboard as it is.`,
    },
  ],
  "video-editing": [
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this video storyboard "${t}" as it is now, then turn its scenes into a slide deck. Leave the video as it is.`,
    },
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this video storyboard "${t}" as it is now, then turn its script and pacing into a production doc. Leave the video as it is.`,
    },
  ],
  app: [
    {
      category: "docs",
      label: "Docs",
      prompt: (t) => `Read this app "${t}" as it is now, then write product documentation for it. Leave the app as it is.`,
    },
    {
      category: "slides",
      label: "Slides",
      prompt: (t) => `Read this app "${t}" as it is now, then make a product pitch deck for it. Leave the app as it is.`,
    },
  ],
};

/**
 * Claude Desktop-grade Multi-Artifact Collaborative Studio supporting:
 * - Split-Pane (beside Chat) AND Fullscreen modes
 * - Multi-Artifact Tabs (work on Docs, Slides, Sheets, Design, Data, Whiteboard & Apps simultaneously)
 * - Real-time Team Presence, Live Cursors, Shared Team Rooms & Browser Multiplayer Links
 * - Live Editable Source Code, Version History & Restore, and Real-Time Team Comments
 */
export function ArtifactFullPageView({
  artifact,
  artifactsById,
  openArtifacts = [artifact],
  layout = "full",
  teams = [],
  collaborators = [],
  comments = [],
  daemonUrl = "http://127.0.0.1:4821",
  currentUserName = "You",
  participantId = "desktop-local-user",
  threadEvents,
  streamingText,
  isKarliWorking,
  isConnected,
  fetchVersions,
  fetchComments,
  onStateChange,
  onSaveSource,
  onRestoreVersion,
  onUpdateMeta,
  onAddComment,
  onUpdateComment,
  onToggleResolveComment,
  onDeleteComment,
  onCreateTeam,
  onJoinRoom,
  onLeaveRoom,
  onPresenceUpdate,
  onSelectTab,
  onCloseTab,
  onQuickCreateArtifact,
  onToggleLayout,
  onSendToKarli,
  onUploadAttachment,
  onClose,
  onDuplicateArtifact,
  onDeleteArtifact,
}: ArtifactFullPageViewProps): React.ReactElement {
  const frameRef = React.useRef<KarliArtifactFrameHandle>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const chatInputRef = React.useRef<InlineQuoteInputHandle>(null);

  const [versions, setVersions] = React.useState<Artifact[]>([artifact]);
  const [selectedVersion, setSelectedVersion] = React.useState<number>(artifact.version);
  const [viewMode, setViewMode] = React.useState<"preview" | "source">("preview");
  const [sourceDraft, setSourceDraft] = React.useState(artifact.sourceCode);
  const [sourceDirty, setSourceDirty] = React.useState(false);
  const [chatExpanded, setChatExpanded] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [commentFilter, setCommentFilter] = React.useState<"open" | "resolved">("open");
  const [commentDraft, setCommentDraft] = React.useState("");
  const [selectedQuote, setSelectedQuote] = React.useState<string>("");
  const [selectionCommentDraft, setSelectionCommentDraft] = React.useState("");
  const [selectionCommenting, setSelectionCommenting] = React.useState(false);
  const [attachedQuotes, setAttachedQuotes] = React.useState<ComposerQuoteRef[]>([]);
  const [draft, setDraft] = React.useState("");
  const [pendingAttachments, setPendingAttachments] = React.useState<AttachmentRef[]>([]);
  const [quickAddMenuOpen, setQuickAddMenuOpen] = React.useState(false);
  const [isRenaming, setIsRenaming] = React.useState(false);
  const [renameDraft, setRenameDraft] = React.useState(artifact.title);
  const [showAsk, setShowAsk] = React.useState(true);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<"artifact" | ArtifactComment | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [actionStatus, setActionStatus] = React.useState("");
  const [commentPending, setCommentPending] = React.useState(false);
  const [commentError, setCommentError] = React.useState("");
  const [commentMode, setCommentMode] = React.useState(false);
  const [activeCommentId, setActiveCommentId] = React.useState<string | null>(null);
  const [pointedElement, setPointedElement] = React.useState<PointedElementRef | null>(null);
  const [activePageId, setActivePageId] = React.useState<string | undefined>(undefined);
  const [canvasViewport, setCanvasViewport] = React.useState<{ x: number; y: number; zoom: number } | null>(null);
  const [commentDraftRequest, setCommentDraftRequest] = React.useState<{ anchor: ArtifactCommentAnchor; key: number } | null>(null);
  const quickAddWrapRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!quickAddMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!quickAddWrapRef.current?.contains(event.target as Node)) setQuickAddMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQuickAddMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [quickAddMenuOpen]);

  // Sync versions and comments; App keys the studio by artifact ID so drafts cannot cross tabs.
  React.useEffect(() => {
    setSelectedVersion(artifact.version);
    setSourceDraft(artifact.sourceCode);
    setSourceDirty(false);
    let cancelled = false;
    fetchVersions(artifact.id)
      .then((list) => {
        if (!cancelled && list.length > 0) {
          setVersions(list);
        }
      })
      .catch(() => undefined);
    fetchComments?.(artifact.id).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.version, artifact.sourceCode, fetchVersions, fetchComments]);

  // Join realtime collaboration room while viewing this artifact
  React.useEffect(() => {
    if (!isConnected) return;
    onJoinRoom?.(artifact.id, {
      id: participantId,
      name: currentUserName,
      color: "#0e9f84",
    });
    return () => {
      onLeaveRoom?.(artifact.id, participantId);
    };
  }, [artifact.id, currentUserName, isConnected, onJoinRoom, onLeaveRoom, participantId]);

  const activeArtifact =
    selectedVersion === artifact.version
      ? artifact
      : versions.find((v) => v.id === artifact.id && v.version === selectedVersion) ?? artifact;
  const isHistorical = activeArtifact.version !== artifact.version;
  const artifactVersions = [artifact, ...versions.filter((v) => v.id === artifact.id && v.version !== artifact.version)];
  const activeCategory = inferArtifactCategory(activeArtifact);
  const activeTeam = teams.find((t) => t.id === activeArtifact.teamId);
  const remoteCollaborators = React.useMemo(
    () => collaborators.filter((c) => c.id !== participantId),
    [collaborators, participantId],
  );

  const chatMessages = React.useMemo(
    () =>
      threadEvents.filter(
        (e) => e.kind === "user_message" || e.kind === "karli_message",
      ),
    [threadEvents],
  );


  const handleAddCommentSubmit = async (quote?: string, bodyText?: string) => {
    const body = (bodyText ?? commentDraft).trim();
    if (!body || !onAddComment || commentPending || isHistorical) return;
    setCommentPending(true);
    setCommentError("");
    try {
      const saved = await onAddComment(artifact.id, {
        authorName: currentUserName,
        quote: quote?.trim(),
        body,
      });
      if (!saved) throw new Error("Comment was not saved");
      setCommentDraft("");
      setSelectedQuote("");
      setCommentFilter("open");
      setNotesOpen(true);
    } catch (error) {
      setCommentError("Couldn’t save the comment. Try again.");
      throw error;
    } finally {
      setCommentPending(false);
    }
  };

  const handleReferenceQuoteInChat = (quote: string) => {
    const clean = quote.replace(/\s+/g, " ").trim();
    if (!clean) return;
    setAttachedQuotes((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text: clean, kind: "selection" },
    ]);
    setSelectedQuote("");
    window.getSelection()?.removeAllRanges();
    setChatExpanded(true);
    if (chatExpanded) chatInputRef.current?.focus();
  };

  const handleRemoveAttachedQuote = React.useCallback((id: string) => {
    setAttachedQuotes((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleSyncAttachedQuotes = React.useCallback((survivingIds: string[]) => {
    setAttachedQuotes((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      const next: ComposerQuoteRef[] = [];
      for (const id of survivingIds) {
        const ref = byId.get(id);
        if (ref) next.push(ref);
      }
      return next;
    });
  }, []);

  const handleSend = () => {
    if (!isConnected || isKarliWorking || isHistorical) return;
    const trimmed = draft.trim();
    if (!trimmed && attachedQuotes.length === 0 && pendingAttachments.length === 0) return;

    const parts: string[] = [];
    if (attachedQuotes.length > 0) {
      parts.push(
        attachedQuotes
          .map((q) => `> "${q.text.replace(/"/g, "'")}"`)
          .join("\n"),
      );
    }
    if (trimmed) {
      parts.push(trimmed);
    } else if (attachedQuotes.length > 0) {
      parts.push(`Regarding these selections in "${activeArtifact.title}".`);
    }
    if (pointedElement) {
      parts.unshift(
        `[Pointing at ${pointedElement.label} (element id: ${pointedElement.id}) in "${activeArtifact.title}" (artifact id: ${activeArtifact.id})]`,
      );
    }
    const finalText = parts.join("\n\n") || `Update "${activeArtifact.title}"`;

    onSendToKarli(finalText, pendingAttachments);
    setDraft("");
    setAttachedQuotes([]);
    setPendingAttachments([]);
    setPointedElement(null);
    setChatExpanded(true);
  };

  const sendCommentToKarli = (comment: ArtifactComment, extraPrompt?: string) => {
    if (!isConnected || isHistorical) return;
    const target = comment.anchor?.elementLabel || comment.quote;
    if (activeCategory === "docs") {
      const docThread = [
        `${comment.authorName}: ${comment.body}`,
        ...(comment.replies ?? []).map((r) => `${r.authorName}: ${r.body}`),
      ].join("\n");
      onSendToKarli(
        [
          `Comment on the document "${activeArtifact.title}" (artifact id: ${activeArtifact.id}, comment id: ${comment.id})${comment.anchor?.pageId ? `, tab id: ${comment.anchor.pageId}` : ""}${comment.quote ? `, on the text:\n> "${comment.quote.replace(/"/g, "'")}"` : "."}`,
          `Thread:\n${docThread}`,
          extraPrompt ? `Latest request: ${extraPrompt}` : "",
          "Call karli_artifact_get, make the change in ui_state.docTabs (HTML; keep every <span data-comment-id> anchor and the other tabs), then call karli_artifact_update with comment_reply { comment_id, body } so your answer shows up in the comment card.",
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
      return;
    }
    const thread = [
      `${comment.authorName}: ${comment.body}`,
      ...(comment.replies ?? []).map((r) => `${r.authorName}: ${r.body}`),
    ].join("\n");
    onSendToKarli(
      [
        `Spatial comment on "${activeArtifact.title}" (artifact id: ${activeArtifact.id}, comment id: ${comment.id})${target ? ` pinned to ${target}${comment.anchor?.elementId ? ` (element id: ${comment.anchor.elementId})` : ""}` : ""}.`,
        `Thread:\n${thread}`,
        extraPrompt ? `Latest request: ${extraPrompt}` : "",
        "Call karli_artifact_get, make the change, then call karli_artifact_update with comment_reply { comment_id, body } so your answer shows up in the comment card.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  };

  const handleCreateSpatialComment = async (input: {
    body: string;
    quote?: string;
    anchor?: ArtifactCommentAnchor;
    sendToKarli?: boolean;
  }): Promise<ArtifactComment | null> => {
    if (!onAddComment || isHistorical) return null;
    setCommentError("");
    try {
      const saved = await onAddComment(artifact.id, {
        authorName: currentUserName,
        quote: input.quote,
        body: input.body,
        anchor: input.anchor,
        aiStatus: input.sendToKarli ? "working" : undefined,
      });
      if (saved && input.sendToKarli) sendCommentToKarli(saved);
      return saved;
    } catch {
      setCommentError("Couldn’t save the comment. Try again.");
      return null;
    }
  };

  const supportsSpatialComments =
    viewMode === "preview" && activeCategory !== "docs" && activeArtifact.kind !== "markdown";

  // "C" toggles comment mode on canvases that don't bind it themselves. Sheets type letters into cells.
  React.useEffect(() => {
    if (!supportsSpatialComments || activeCategory === "whiteboard" || activeCategory === "design" || activeCategory === "slides" || activeCategory === "sheets" || isHistorical) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // composedPath()[0] is the real target even inside a shadow root.
      const t = (e.composedPath()[0] ?? e.target) as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "c") setCommentMode((m) => !m);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [supportsSpatialComments, activeCategory, isHistorical]);

  const handleAttachFileList = async (files: File[]) => {
    if (files.length === 0) return;
    const uploaded: AttachmentRef[] = [];
    for (const file of files) {
      uploaded.push(await onUploadAttachment(file));
    }
    setPendingAttachments((prev) => [...prev, ...uploaded]);
  };

  // Extract live Tiptap document HTML if editing a Docs studio artifact
  const docTabs = Array.isArray(activeArtifact.uiState?.docTabs)
    ? (activeArtifact.uiState.docTabs as Array<{
        id?: string;
        title?: string;
        html?: string;
      }>)
    : [];
  const activeDocTab =
    docTabs.find((t) => t.id === activeArtifact.uiState?.activeDocTabId) ??
    docTabs[0];
  const docTitle = activeDocTab?.title || activeArtifact.title || "Untitled";
  const docHtml = activeDocTab?.html || activeArtifact.sourceCode || "";

  const isDocument = activeCategory === "docs" || activeArtifact.kind === "markdown";
  const getMarkdown = () => activeArtifact.kind === "markdown" && !activeDocTab
    ? activeArtifact.sourceCode
    : serializeHtmlToMarkdown(docTitle, docHtml);
  const handleDownloadArtifact = (
    format: "default" | "md" | "html" | "doc" | "pdf" = "default",
  ) => {
    const slug = docTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "artifact";
    const downloadText = (text: string, filename: string, mime: string) => {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    };

    if (format === "md") {
      downloadText(getMarkdown(), `${slug}.md`, "text/markdown;charset=utf-8");
      return;
    }

    if (format === "doc" || format === "pdf") {
      const printableHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${docTitle}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;max-width:720px;margin:48px auto;padding:0 24px;line-height:1.68;color:#111}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #d4d4d8;padding:8px 10px;text-align:left}blockquote{border-left:3px solid #0e9f84;margin:16px 0;padding:6px 14px;background:#f4f4f5}</style></head><body><h1>${docTitle}</h1>${docHtml}</body></html>`;
      if (format === "doc") {
        downloadText(printableHtml, `${slug}.doc`, "application/msword;charset=utf-8");
        return;
      }
      const win = window.open("", "_blank", "width=860,height=720");
      if (win) {
        win.document.write(printableHtml);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 180);
      } else {
        window.print();
      }
      return;
    }

    if (format === "html" && isDocument) {
      downloadText(docHtml, `${slug}.html`, "text/html;charset=utf-8");
      return;
    }

    const ext =
      activeArtifact.kind === "html" || activeArtifact.kind === "react-ui-sdk"
        ? "html"
        : activeArtifact.kind === "svg"
          ? "svg"
          : activeArtifact.kind === "markdown"
            ? "md"
            : "txt";
    downloadText(
      activeArtifact.kind === "html" && activeDocTab?.html ? docHtml : activeArtifact.sourceCode,
      `${slug}.${ext}`,
      "text/plain;charset=utf-8",
    );
  };

  const handleSaveSourceCode = () => {
    if (!onSaveSource || !sourceDirty) return;
    onSaveSource(activeArtifact.id, sourceDraft, activeArtifact.title);
    setSourceDirty(false);
    setViewMode("preview");
  };

  const handleSourceSelection = (event: React.SyntheticEvent<HTMLDivElement>) => {
    const target = event.target;
    const text = target instanceof HTMLTextAreaElement
      ? target.value.slice(target.selectionStart, target.selectionEnd)
      : window.getSelection()?.toString() ?? "";
    setSelectedQuote(text.trim().slice(0, 600));
  };

  const unresolvedCount = comments.filter((c) => !c.resolved).length;
  const resolvedCount = comments.length - unresolvedCount;
  const visibleComments = comments.filter((c) =>
    commentFilter === "open" ? !c.resolved : Boolean(c.resolved),
  );
  const turnIntoTargets = TURN_INTO_TARGETS[activeCategory] ?? [];
  // Every studio shares one chrome in preview: the header floats over the canvas, a title pill sits at
  // the top centre and the message box docks at the bottom. Karli's own studios draw their own pill;
  // pages the artifact draws itself (apps, code, SVG…) get a generic one and start below the header.
  const floatingChrome = viewMode === "preview";
  const nativeStudio = opensInNativeStudio(activeArtifact);

  return (
    <section
      className="karli-artifact-fullpage karli-studio-shell"
      data-layout={layout}
      data-surface={floatingChrome ? activeCategory || "app" : undefined}
      data-chrome={floatingChrome && !nativeStudio ? "inset" : undefined}
      aria-label={`Artifact Studio: ${activeArtifact.title}`}
    >
      {/* Single Clean 44px Claude Desktop Studio Bar (never overflows or clips) */}
      <header className="karli-studio-single-bar">
        <div className="karli-studio-bar-left">
          <div className="karli-studio-tabs-list" role="tablist" aria-label="Open artifacts">
            {openArtifacts.map((item) => {
              const cat = inferArtifactCategory(item);
              const isActive = item.id === artifact.id;
              return (
                <div
                  key={item.id}
                  role="tab"
                  aria-selected={isActive}
                  className="karli-studio-tab"
                  data-active={isActive ? "true" : "false"}
                >
                  <button
                    type="button"
                    className="karli-studio-tab-btn"
                    onClick={() => onSelectTab?.(item.id)}
                  >
                    {renderCategoryIcon(cat, 14)}
                    <span className="karli-studio-tab-title">{item.title}</span>
                  </button>
                  {openArtifacts.length > 1 ? (
                    <button
                      type="button"
                      aria-label={`Close ${item.title}`}
                      className="karli-studio-tab-close"
                      onClick={() => onCloseTab?.(item.id)}
                    >
                      <CloseGlassIcon size={11} />
                    </button>
                  ) : null}
                </div>
              );
            })}

            {onQuickCreateArtifact ? (
              <div ref={quickAddWrapRef} className="karli-studio-quick-add-wrap">
                <button
                  type="button"
                  className="karli-studio-tab-add"
                  title="New artifact tab"
                  aria-label="Add another artifact tab"
                  onClick={() => setQuickAddMenuOpen((prev) => !prev)}
                >
                  <PlusGlassIcon size={13} />
                </button>
                {quickAddMenuOpen ? (
                  <div className="karli-studio-quick-menu">
                    <div className="karli-studio-quick-head">
                      New tab{activeTeam ? ` in ${activeTeam.name}` : ""}
                    </div>
                    {ARTIFACT_TEMPLATE_CATALOG.map((tpl) => (
                      <button
                        key={tpl.category}
                        type="button"
                        className="karli-studio-quick-item"
                        onClick={() => {
                          setQuickAddMenuOpen(false);
                          onQuickCreateArtifact(tpl.category, activeArtifact.teamId ?? null);
                        }}
                      >
                        {renderCategoryIcon(tpl.category, 14)}
                        <span>{tpl.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {isRenaming ? (
            <form className="karli-artifact-rename-form" onSubmit={(event) => {
              event.preventDefault();
              const title = renameDraft.trim();
              if (!title || title === artifact.title) { setIsRenaming(false); return; }
              void onUpdateMeta?.(artifact.id, { title }).then((updated) => {
                if (!updated) throw new Error("Rename failed");
                setIsRenaming(false);
              }).catch(() => setActionStatus("Couldn’t rename the artifact. Try again."));
            }}>
              <input autoFocus aria-label="Artifact name" value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => { if (event.key === "Escape") setIsRenaming(false); }} />
            </form>
          ) : null}
          <Menu>
            <MenuTrigger className="karli-studio-icon-pill" aria-label={`More options for ${artifact.title}`} title="More options">
              <MoreDotsGlassIcon size={16} />
            </MenuTrigger>
            <MenuContent className="karli-artifact-action-menu" align="start" aria-label="Artifact actions">
              <MenuSub>
                <MenuSubTrigger className="karli-artifact-action-item"><DownloadGlassIcon /><span>Export</span><ArrowRightGlassIcon size={12} /></MenuSubTrigger>
                <MenuSubContent className="karli-artifact-action-menu">
                  {isDocument ? (
                    <>
                      <MenuItem className="karli-artifact-action-item" value="markdown" onSelect={() => handleDownloadArtifact("md")}>Markdown</MenuItem>
                      <MenuItem className="karli-artifact-action-item" value="word" onSelect={() => handleDownloadArtifact("doc")}>Word (.doc)</MenuItem>
                      <MenuItem className="karli-artifact-action-item" value="pdf" onSelect={() => handleDownloadArtifact("pdf")}>Print / Save as PDF</MenuItem>
                      <MenuItem className="karli-artifact-action-item" value="html" onSelect={() => handleDownloadArtifact("html")}>HTML</MenuItem>
                      <MenuSeparator className="karli-artifact-menu-separator" />
                      <MenuItem className="karli-artifact-action-item" value="copy-markdown" onSelect={async () => {
                        try {
                          await navigator.clipboard.writeText(getMarkdown());
                          setActionStatus("Markdown copied.");
                        } catch {
                          setActionStatus("Couldn’t copy Markdown. Try downloading it instead.");
                        }
                      }}><CopyGlassIcon />Copy as Markdown</MenuItem>
                    </>
                  ) : (
                    <MenuItem className="karli-artifact-action-item" value="download" onSelect={() => handleDownloadArtifact()}>Download file</MenuItem>
                  )}
                </MenuSubContent>
              </MenuSub>
              <MenuItem className="karli-artifact-action-item" value="source" onSelect={() => setViewMode((mode) => mode === "preview" ? "source" : "preview")}>
                {viewMode === "preview" ? <CodeGlassIcon /> : <PreviewGlassIcon />}
                {viewMode === "preview" ? "View source" : "Back to preview"}
              </MenuItem>
              <MenuItem className="karli-artifact-action-item" value="share" onSelect={() => setShareOpen(true)}>
                <ShareGlassIcon />Share
              </MenuItem>
              {artifact.shareCode && (artifact.accessLevel === "team" || artifact.accessLevel === "anyone-with-link") ? (
                <MenuItem className="karli-artifact-action-item" value="copy-link" onSelect={async () => {
                  try {
                    await navigator.clipboard.writeText(`${daemonUrl}/collab/${encodeURIComponent(artifact.shareCode!)}`);
                    setActionStatus("Link copied.");
                  } catch {
                    setActionStatus("Couldn’t copy the link. Try again.");
                  }
                }}><LinkGlassIcon />Copy link</MenuItem>
              ) : null}
              <MenuSeparator className="karli-artifact-menu-separator" />
              {onUpdateMeta ? (
                <MenuItem className="karli-artifact-action-item" value="rename" onSelect={() => {
                  setRenameDraft(artifact.title);
                  setIsRenaming(true);
                }}><RenameGlassIcon />Rename</MenuItem>
              ) : null}
              {onDuplicateArtifact && !isHistorical ? (
                <MenuItem className="karli-artifact-action-item" value="duplicate" onSelect={() =>
                  onDuplicateArtifact(artifact.id).catch(() => setActionStatus("Couldn’t duplicate the artifact. Try again."))
                }><CopyGlassIcon />Duplicate</MenuItem>
              ) : null}
              <MenuSub>
                <MenuSubTrigger className="karli-artifact-action-item"><HistoryGlassIcon /><span>Version history</span><ArrowRightGlassIcon size={12} /></MenuSubTrigger>
                <MenuSubContent className="karli-artifact-action-menu">
                  {artifactVersions.map((version) => (
                    <MenuItem className="karli-artifact-action-item" key={version.version} value={`version-${version.version}`} onSelect={() => {
                      setSelectedVersion(version.version);
                      setSourceDraft(version.sourceCode);
                      setSourceDirty(false);
                      setChatExpanded(false);
                    }}>
                      <span>{`Version ${version.version}${version.version === artifact.version ? " (latest)" : ""}`}</span>
                      {activeArtifact.version === version.version ? <CheckGlassIcon size={13} /> : null}
                    </MenuItem>
                  ))}
                </MenuSubContent>
              </MenuSub>
              {turnIntoTargets.length > 0 && !isHistorical ? (
                <MenuSub>
                  <MenuSubTrigger className="karli-artifact-action-item"><ArtifactGlassIcon /><span>Turn into</span><ArrowRightGlassIcon size={12} /></MenuSubTrigger>
                  <MenuSubContent className="karli-artifact-action-menu">
                    {turnIntoTargets.map((target) => (
                      <MenuItem className="karli-artifact-action-item" key={target.category} value={target.category}
                        disabled={!isConnected || isKarliWorking} onSelect={() => {
                          setDraft(target.prompt(activeArtifact.title, activeCategory));
                          setChatExpanded(true);
                        }}>
                        {renderCategoryIcon(target.category, 15)}{target.label}
                      </MenuItem>
                    ))}
                  </MenuSubContent>
                </MenuSub>
              ) : null}
              <MenuSeparator className="karli-artifact-menu-separator" />
              <MenuItem className="karli-artifact-action-item" value="comments" onSelect={() => setNotesOpen((open) => !open)}>
                <CommentGlassIcon />{notesOpen ? "Hide comments" : "Show all comments"}
              </MenuItem>
              <MenuItem className="karli-artifact-action-item" value="ask" onSelect={() => {
                setShowAsk(!showAsk);
                if (showAsk) setChatExpanded(false);
              }}><KarliMark size={15} />{showAsk ? (floatingChrome ? "Hide message box" : "Hide Ask Karli button") : (floatingChrome ? "Show message box" : "Show Ask Karli button")}</MenuItem>
              {onDeleteArtifact ? (
                <>
                  <MenuSeparator className="karli-artifact-menu-separator" />
                  <MenuItem className="karli-artifact-action-item karli-artifact-menu-danger" value="delete" onSelect={() => setDeleteTarget("artifact")}>
                    <TrashGlassIcon />Delete artifact…
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>

          {activeTeam ? (
            <span className="karli-studio-team-badge">
              <UsersGlassIcon size={11} />
              <span>{activeTeam.name}</span>
            </span>
          ) : null}

          {selectedVersion !== artifact.version && onRestoreVersion ? (
            <button
              type="button"
              className="karli-restore-ver-btn"
              onClick={() => {
                onRestoreVersion(artifact.id, selectedVersion).catch(() => undefined);
              }}
            >
              <HistoryGlassIcon size={12} />
              <span>Restore</span>
            </button>
          ) : null}
        </div>

        <div className="karli-studio-bar-right">
          {remoteCollaborators.length > 0 ? (
            <div className="karli-studio-presence-dots" title="Live collaborators">
              {remoteCollaborators.slice(0, 3).map((c) => (
                <span
                  key={c.id}
                  className="karli-presence-avatar-dot"
                  style={{ background: c.color }}
                  title={`${c.name} (${c.status})`}
                >
                  {c.name.charAt(0).toUpperCase()}
                </span>
              ))}
            </div>
          ) : null}

          {viewMode === "source" && sourceDirty && onSaveSource ? (
            <Button
              className="karli-glass-primary-btn karli-glass-pill karli-share-pill"
              onClick={handleSaveSourceCode}
            >
              <SaveGlassIcon size={13} />
              <span>Save</span>
            </Button>
          ) : null}

          {supportsSpatialComments && onAddComment && !isHistorical && !(viewMode === "preview" && (activeCategory === "whiteboard" || activeCategory === "design" || activeCategory === "slides")) ? (
            <button
              type="button"
              aria-label="Comment mode"
              aria-pressed={commentMode}
              title="Comment (C)"
              className="karli-studio-icon-pill karli-studio-comment-mode-btn"
              data-active={commentMode ? "true" : "false"}
              onClick={() => setCommentMode((m) => !m)}
            >
              <CommentGlassIcon size={14} />
              <span>Comment</span>
            </button>
          ) : null}

          <button
            type="button"
            aria-label={unresolvedCount ? `Comments, ${unresolvedCount} open` : "Comments"}
            aria-pressed={notesOpen}
            title={notesOpen ? "Hide comments" : "Show comments"}
            className="karli-studio-icon-pill"
            data-active={notesOpen ? "true" : "false"}
            onClick={() => setNotesOpen((prev) => !prev)}
          >
            <CommentGlassIcon size={14} />
            {unresolvedCount > 0 ? (
              <span className="karli-studio-badge-num">{unresolvedCount}</span>
            ) : null}
          </button>

          <ArtifactSharePopover
            artifact={artifact}
            open={shareOpen}
            onOpenChange={setShareOpen}
            teams={teams}
            daemonUrl={daemonUrl}
            currentUserName={currentUserName}
            onUpdateMeta={onUpdateMeta}
            onCreateTeam={onCreateTeam}
            onDownloadFile={handleDownloadArtifact}
          />

          {onToggleLayout ? (
            <button
              type="button"
              aria-label={layout === "split" ? "Expand full screen" : "Show chat"}
              title={layout === "split" ? "Expand full screen" : "Show chat"}
              className="karli-studio-showchat-btn"
              onClick={onToggleLayout}
            >
              {layout === "split" ? (
                <ExpandGlassIcon size={14} />
              ) : (
                <>
                  <CollapseGlassIcon size={13} />
                  <span>Show chat</span>
                </>
              )}
            </button>
          ) : null}

          <button
            type="button"
            aria-label="Close artifact studio"
            title="Close"
            className="karli-studio-icon-pill"
            onClick={onClose}
          >
            <CloseGlassIcon size={14} />
          </button>
        </div>
      </header>

      {floatingChrome && !nativeStudio ? (
        <StudioTitlePill
          icon={renderCategoryIcon(activeCategory, 16)}
          title={activeArtifact.title || "Untitled"}
          meta={isHistorical ? `Version ${activeArtifact.version}` : undefined}
          menu={(close) => (
            <>
              {onUpdateMeta ? (
                <PillMenuItem
                  icon={<RenameGlassIcon />}
                  onSelect={() => {
                    close();
                    setRenameDraft(artifact.title);
                    setIsRenaming(true);
                  }}
                >
                  Rename
                </PillMenuItem>
              ) : null}
              <PillMenuItem
                icon={<CodeGlassIcon />}
                onSelect={() => {
                  close();
                  setViewMode("source");
                }}
              >
                View source
              </PillMenuItem>
              <PillMenuItem
                icon={<DownloadGlassIcon />}
                onSelect={() => {
                  close();
                  handleDownloadArtifact();
                }}
              >
                Download file
              </PillMenuItem>
            </>
          )}
        />
      ) : null}

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
        <DialogBackdrop className="karli-dialog-backdrop" />
        <DialogContent className="karli-dialog-content karli-artifact-delete-dialog">
          <DialogTitle>{deleteTarget === "artifact" ? "Delete artifact?" : "Delete comment?"}</DialogTitle>
          <DialogDescription>
            {deleteTarget === "artifact" ? `“${artifact.title}” will be removed from your artifacts.` : "This comment will be removed from the artifact."}
          </DialogDescription>
          <div className="karli-artifact-delete-actions">
            <DialogClose className="karli-glass-btn" disabled={deleting}>Cancel</DialogClose>
            <Button className="karli-glass-btn karli-artifact-menu-danger" disabled={deleting} onClick={async () => {
              if (!deleteTarget || deleting) return;
              setDeleting(true);
              try {
                if (deleteTarget === "artifact") await onDeleteArtifact?.(artifact.id);
                else await onDeleteComment?.(artifact.id, deleteTarget.id);
              } catch {
                setActionStatus(deleteTarget === "artifact" ? "Couldn’t delete the artifact. Try again." : "Couldn’t delete the comment. Try again.");
              } finally {
                setDeleteTarget(null);
                setDeleting(false);
              }
            }}>{deleteTarget === "artifact" ? "Delete artifact" : "Delete comment"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Main Edge-to-Edge Artifact Canvas Body (zero extra top padding!) */}
      <div className="karli-artifact-canvas-body karli-studio-canvas-body">
        {viewMode === "preview" ? (
          <NativeArtifactRenderer
            artifact={activeArtifact}
            artifactsById={artifactsById}
            collaborators={remoteCollaborators}
            frameRef={frameRef}
            onStateChange={(id, nextState) => {
              if (isHistorical) return;
              onStateChange(id, nextState);
              onPresenceUpdate?.(id, participantId, { status: "editing" });
            }}
            onSendToKarli={(text) => {
              if (!isHistorical) {
                setDraft((current) => current.trim() ? `${current}\n\n${text}` : text);
                setChatExpanded(true);
                if (chatExpanded) chatInputRef.current?.focus();
              }
            }}
            onAddComment={
              onAddComment && !isHistorical
                ? async (quote, body) => {
                    await handleAddCommentSubmit(quote, body);
                  }
                : undefined
            }
            onTextSelect={(text) => setSelectedQuote(text)}
            fetchVersions={fetchVersions}
            onRestoreVersion={onRestoreVersion}
            docs={
              activeCategory === "docs"
                ? {
                    currentUserName,
                    readOnly: isHistorical,
                    comments,
                    isKarliWorking,
                    chatOpen: chatExpanded,
                    createComment: ({ quote, body, tabId, sendToKarli }) =>
                      handleCreateSpatialComment({
                        body,
                        quote,
                        anchor: { x: 0, y: 0, space: "percent", pageId: tabId, elementLabel: quote.slice(0, 60) },
                        sendToKarli,
                      }),
                    replyToComment: async (comment, body, sendToKarli) => {
                      if (!onUpdateComment || isHistorical) return;
                      await onUpdateComment(artifact.id, comment.id, {
                        addReply: { authorName: currentUserName, body },
                        ...(sendToKarli ? { aiStatus: "working" as const } : {}),
                      });
                      if (sendToKarli) sendCommentToKarli(comment, body);
                    },
                    resolveComment: async (commentId, resolved) => {
                      await onToggleResolveComment?.(artifact.id, commentId, resolved);
                    },
                    sendCommentToKarli: (comment) => {
                      onUpdateComment?.(artifact.id, comment.id, { aiStatus: "working" }).catch(() => undefined);
                      sendCommentToKarli(comment);
                    },
                    askKarli: (prompt) => {
                      if (isHistorical) return;
                      if (!isConnected || isKarliWorking) {
                        setDraft(prompt);
                        setShowAsk(true);
                        setChatExpanded(true);
                        return;
                      }
                      onSendToKarli(prompt);
                    },
                    openChat: () => {
                      setShowAsk(true);
                      setChatExpanded((open) => !open);
                    },
                  }
                : undefined
            }
            onCursorMove={(cursor) => {
              onPresenceUpdate?.(activeArtifact.id, participantId, {
                status: "editing",
                cursor,
              });
            }}
            canvas={{
              currentUserName,
              readOnly: isHistorical,
              commentMode,
              onToggleCommentMode: () => setCommentMode((m) => !m),
              onActivePageChange: setActivePageId,
              onViewportChange: setCanvasViewport,
              onPointElementToKarli: (id, label) => {
                setPointedElement({ id, label });
                setShowAsk(true);
                setChatExpanded(true);
              },
              askOpen: chatExpanded,
              onOpenAsk: () => {
                setCommentMode(false);
                setShowAsk(true);
                setChatExpanded((open) => !open);
              },
              onCommentOnElement: (id, label, xPct, yPct) => {
                setCommentDraftRequest({
                  key: Date.now(),
                  anchor: {
                    x: xPct,
                    y: yPct,
                    space: "percent",
                    elementId: id,
                    elementLabel: label,
                    pageId: activePageId,
                  },
                });
              },
            }}
          />
        ) : (
          <div
            className="karli-artifact-source-wrap"
            onMouseUp={handleSourceSelection}
            onSelect={handleSourceSelection}
          >
            {onSaveSource && !isHistorical ? (
              <textarea
                aria-label="Edit artifact source code"
                className="karli-artifact-source-editor"
                value={sourceDraft}
                spellCheck={false}
                onChange={(e) => {
                  setSourceDraft(e.target.value);
                  setSourceDirty(e.target.value !== activeArtifact.sourceCode);
                }}
              />
            ) : (
              <pre className="karli-artifact-source">
                <code>{activeArtifact.sourceCode}</code>
              </pre>
            )}
          </div>
        )}

        {supportsSpatialComments ? (
          <SpatialCommentsLayer
            artifactId={artifact.id}
            artifactTitle={activeArtifact.title}
            activePageId={activeCategory === "whiteboard" || activeCategory === "design" || activeCategory === "slides" ? activePageId : undefined}
            comments={comments}
            currentUserName={currentUserName}
            commentMode={commentMode && !isHistorical}
            showResolved={false}
            activeCommentId={activeCommentId}
            disabled={isHistorical || !onAddComment}
            viewport={activeCategory === "whiteboard" || activeCategory === "design" ? canvasViewport : null}
            draftRequest={commentDraftRequest}
            onExitCommentMode={() => setCommentMode(false)}
            onSelectComment={setActiveCommentId}
            onCreateComment={handleCreateSpatialComment}
            onUpdateComment={
              onUpdateComment
                ? (commentId, patch) => onUpdateComment(artifact.id, commentId, patch)
                : undefined
            }
            onDeleteComment={
              onDeleteComment ? (commentId) => onDeleteComment(artifact.id, commentId) : undefined
            }
            onSendCommentToKarli={sendCommentToKarli}
          />
        ) : null}

        {commentError ? <p role="alert" className="karli-studio-feedback">{commentError}</p> : null}
        {actionStatus ? <div className="karli-studio-feedback"><span role="status">{actionStatus}</span><button type="button" className="karli-studio-icon-pill" aria-label="Dismiss status" onClick={() => setActionStatus("")}><CloseGlassIcon size={13} /></button></div> : null}

        {/* Real-Time Team Comments & Highlights Drawer */}
        {notesOpen ? (
          <div className="karli-artifact-notes-drawer">
            <div className="karli-artifact-notes-head">
              <strong>All comments</strong>
              <div className="karli-comment-filter-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={commentFilter === "open"}
                  className="karli-comment-filter-tab"
                  data-active={commentFilter === "open" ? "true" : "false"}
                  onClick={() => setCommentFilter("open")}
                >
                  Open ({unresolvedCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={commentFilter === "resolved"}
                  className="karli-comment-filter-tab"
                  data-active={commentFilter === "resolved" ? "true" : "false"}
                  onClick={() => setCommentFilter("resolved")}
                >
                  Resolved ({resolvedCount})
                </button>
              </div>
              <button
                type="button"
                aria-label="Close comments"
                className="karli-studio-icon-pill"
                onClick={() => setNotesOpen(false)}
              >
                <CloseGlassIcon size={15} />
              </button>
            </div>

            {onAddComment && !isHistorical ? (
              <form
                className="karli-comment-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddCommentSubmit().catch(() => undefined);
                }}
              >
                <input
                  type="text"
                  aria-label="Add a comment"
                  placeholder="Add a comment…"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                />
                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-glass-pill"
                  disabled={!commentDraft.trim() || commentPending}
                >
                  Send
                </Button>
              </form>
            ) : null}

            {visibleComments.length === 0 ? (
              <p className="karli-artifact-notes-empty">
                {commentFilter === "open"
                  ? "Highlight any text in this artifact to add a review comment or edit with Karli."
                  : "No resolved comments yet."}
              </p>
            ) : (
              <div className="karli-artifact-notes-list">
                {visibleComments.map((c) => (
                  <div
                    key={c.id}
                    className="karli-artifact-note-card"
                    data-resolved={c.resolved ? "true" : "false"}
                    data-active={activeCommentId === c.id ? "true" : "false"}
                    data-jumpable={c.anchor && supportsSpatialComments ? "true" : "false"}
                    onClick={(event) => {
                      if (!c.anchor || !supportsSpatialComments || c.resolved) return;
                      if ((event.target as HTMLElement).closest("button, [role=menu]")) return;
                      if (c.anchor.pageId && c.anchor.pageId !== activePageId) return;
                      setActiveCommentId(c.id);
                    }}
                  >
                    <div className="karli-comment-meta">
                      <span
                        className="karli-member-dot"
                        style={{ background: c.authorColor }}
                      />
                      <strong>{c.authorName}</strong>
                      <span className="karli-comment-time">
                        {new Date(c.createdAt).toLocaleTimeString(undefined, {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    {c.aiStatus === "working" || c.aiStatus === "queued" ? (
                      <span className="karli-artifact-note-working">Karli is working…</span>
                    ) : null}
                    {c.quote ? (
                      <blockquote className="karli-artifact-note-quote">
                        &ldquo;{c.quote}&rdquo;
                      </blockquote>
                    ) : null}
                    <div className="karli-artifact-note-body">{c.body}</div>
                    {c.replies && c.replies.length > 0 ? (
                      <span className="karli-artifact-note-replies">
                        {c.replies.length} {c.replies.length === 1 ? "reply" : "replies"}
                      </span>
                    ) : null}
                    <div className="karli-artifact-note-actions">
                      {!isHistorical ? (
                        <button type="button" className="karli-inspector-link-btn" disabled={!isConnected || isKarliWorking} onClick={() => {
                          if (onUpdateComment) {
                            onUpdateComment(artifact.id, c.id, { aiStatus: "working" }).catch(() => undefined);
                          }
                          sendCommentToKarli(c);
                        }}><KarliMark size={14} /> Send to Karli</button>
                      ) : null}
                      {onToggleResolveComment || onDeleteComment ? (
                        <Menu>
                          <MenuTrigger className="karli-studio-icon-pill" aria-label={`Comment actions for ${c.authorName}`} title="Comment actions"><MoreDotsGlassIcon /></MenuTrigger>
                          <MenuContent align="end" className="karli-artifact-action-menu">
                            {onToggleResolveComment ? (
                              <MenuItem className="karli-artifact-action-item" value="resolve" onSelect={() => onToggleResolveComment(artifact.id, c.id, !c.resolved).catch(() => setCommentError("Couldn’t update the comment. Try again."))}>
                                <CheckGlassIcon />{c.resolved ? "Reopen" : "Resolve"}
                              </MenuItem>
                            ) : null}
                            {onDeleteComment ? (
                              <MenuItem className="karli-artifact-action-item karli-artifact-menu-danger" value="delete" onSelect={() => setDeleteTarget(c)}><TrashGlassIcon />Delete comment…</MenuItem>
                            ) : null}
                          </MenuContent>
                        </Menu>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Floating Selection Quote Action Bar (for source/iframe/non-Docs surfaces; Docs has its own inline selection popover) */}
      {!isHistorical && selectedQuote && (activeCategory !== "docs" || viewMode === "source") ? (
        <div className="karli-selection-bar">
          {!selectionCommenting ? (
            <>
              <span className="karli-selection-preview">
                &ldquo;{selectedQuote.slice(0, 72)}
                {selectedQuote.length > 72 ? "…" : ""}&rdquo;
              </span>
              <Button
                className="karli-glass-primary-btn karli-glass-pill"
                onClick={() => handleReferenceQuoteInChat(selectedQuote)}
              >
                Edit with Karli
              </Button>
              {onAddComment && !isHistorical ? (
                <Button
                  className="karli-glass-btn karli-glass-pill"
                  onClick={() => {
                    setSelectionCommenting(true);
                    setSelectionCommentDraft("");
                  }}
                >
                  Add review comment
                </Button>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss selection"
                className="karli-attachment-remove"
                onClick={() => {
                  setSelectedQuote("");
                  setSelectionCommenting(false);
                }}
              >
                <CloseGlassIcon size={14} />
              </button>
            </>
          ) : (
            <form
              className="karli-selection-comment-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!selectionCommentDraft.trim()) return;
                handleAddCommentSubmit(selectedQuote, selectionCommentDraft.trim())
                  .then(() => {
                    setSelectionCommenting(false);
                    setSelectionCommentDraft("");
                  })
                  .catch(() => undefined);
              }}
            >
              <input
                type="text"
                autoFocus
                className="karli-selection-comment-input"
                placeholder="Add a comment…"
                value={selectionCommentDraft}
                onChange={(e) => setSelectionCommentDraft(e.target.value)}
              />
              <Button
                type="submit"
                className="karli-glass-primary-btn karli-glass-pill"
                disabled={!selectionCommentDraft.trim() || commentPending}
              >
                Send
              </Button>
              <Button
                type="button"
                className="karli-glass-btn karli-glass-pill"
                onClick={() => {
                  setSelectionCommenting(false);
                  setSelectionCommentDraft("");
                }}
              >
                Discard
              </Button>
            </form>
          )}
        </div>
      ) : null}

      {!isHistorical ? (
        <AskKarliOverlay
          artifactTitle={activeArtifact.title}
          visible={showAsk && !commentMode}
          variant={floatingChrome ? "dock" : "corner"}
          canPoint={viewMode === "preview" && (activeCategory === "whiteboard" || activeCategory === "design" || activeCategory === "slides")}
          emptyText={
            activeCategory === "slides"
              ? "Ask Karli to write, restyle or add slides to this deck."
              : activeCategory === "whiteboard"
                ? "Ask Karli to add, arrange or explain anything on this board."
                : activeCategory === "design"
                  ? "Ask Karli to design screens, explore variants, or link a prototype."
                  : activeCategory === "app"
                    ? "Ask Karli to build features, fix errors, or refine this app."
                    : activeCategory === "data"
                      ? "Ask Karli to build, change or explain this dashboard."
                      : undefined
          }
          expanded={chatExpanded}
          onExpandedChange={setChatExpanded}
          draft={draft}
          onDraftChange={setDraft}
          attachedQuotes={attachedQuotes}
          onRemoveQuote={handleRemoveAttachedQuote}
          onSyncQuotes={handleSyncAttachedQuotes}
          pointedElement={pointedElement}
          onPointedElementChange={setPointedElement}
          pendingAttachments={pendingAttachments}
          onAddAttachments={handleAttachFileList}
          onRemoveAttachment={(id) =>
            setPendingAttachments((prev) => prev.filter((item) => item.id !== id))
          }
          chatMessages={chatMessages}
          streamingText={streamingText}
          isKarliWorking={isKarliWorking}
          isConnected={isConnected}
          canUndoVersion={artifactVersions.length > 1 && Boolean(onRestoreVersion)}
          onUndoLastEdit={() => {
            const previous = artifactVersions
              .filter((v) => v.version < artifact.version)
              .sort((a, b) => b.version - a.version)[0];
            if (previous && onRestoreVersion) {
              onRestoreVersion(artifact.id, previous.version).catch(() =>
                setActionStatus("Couldn’t undo the last edit. Try again."),
              );
            }
          }}
          onSend={handleSend}
        />
      ) : null}
    </section>
  );
}
