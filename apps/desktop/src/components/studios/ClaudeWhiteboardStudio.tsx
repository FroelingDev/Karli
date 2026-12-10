import * as React from "react";
import type { Artifact, ArtifactCollaborator } from "@karli/protocol";
import {
  ArrowUpRight,
  Circle,
  Cursor,
  Diamond,
  FrameCorners,
  HandPalm,
  Image as ImageIcon,
  Presentation,
  LinkSimple,
  Minus,
  PencilSimpleLine,
  Plus,
  Square,
  Sticker,
  TextT,
} from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark.js";
import {
  CommentGlassIcon,
  CopyGlassIcon,
  DropdownGlassIcon,
  TrashGlassIcon,
} from "../GlassIcons.js";
import {
  FONT_SIZE_ORDER,
  FONT_SIZE_PRESETS,
  MAX_ZOOM,
  MIN_ZOOM,
  PEN_COLORS,
  PEN_WIDTHS,
  SECTION_COLORS,
  SHAPE_COLORS,
  STICKY_COLORS,
  buildConnectorPath,
  buildSmoothPath,
  nextZoomStop,
  resolveInk,
  resolveStickySwatch,
  stickyTilt,
  describeWhiteboardElement,
  parseWhiteboardDocument,
  resolveConnectorEndpoints,
  type WhiteboardConnector,
  type WhiteboardDocument,
  type WhiteboardElement,
  type WhiteboardFontPreset,
  type WhiteboardPage,
  type WhiteboardPoint,
  type WhiteboardTool,
} from "./whiteboardTypes.js";

export interface ClaudeWhiteboardStudioProps {
  artifact: Artifact;
  collaborators: ArtifactCollaborator[];
  currentUserName?: string;
  readOnly?: boolean;
  commentMode?: boolean;
  onActivePageChange?: (pageId: string) => void;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  onToggleCommentMode?: () => void;
  onPointElementToKarli?: (elementId: string, label: string) => void;
  onCommentOnElement?: (elementId: string, label: string, xPct: number, yPct: number) => void;
  onCursorMove?: (cursor: { x: number; y: number; section?: string }) => void;
  /** Reports pan/zoom so overlays (comment pins) can stay attached to canvas content. */
  onViewportChange?: (viewport: { x: number; y: number; zoom: number }) => void;
  /** Opens the Ask Karli composer (the "Ask" chip at the end of the toolbar). */
  onOpenAsk?: () => void;
  askOpen?: boolean;
}

const EMPTY_TIPS = [
  "Ask Karli to brainstorm ideas",
  "Ask Karli to map out a system",
  "Ask Karli for a project timeline",
  "Ask Karli to set up a retro",
  "Ask Karli to sketch a user flow",
  "Ask Karli to sort these notes into themes",
];

/** Grid pitch: 48 board units, doubled until it is at least 30px on screen. */
function gridPitch(zoom: number): number {
  let pitch = 48 * zoom;
  while (pitch < 30) pitch *= 2;
  return pitch;
}

interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isCenterInside(el: WhiteboardElement, container: WhiteboardElement): boolean {
  if (el.id === container.id || el.type === "section") return false;
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  return (
    cx >= container.x &&
    cx <= container.x + container.width &&
    cy >= container.y &&
    cy <= container.y + container.height
  );
}

/** Default white shapes follow the theme (white on light, near-black on dark). */
function isWhiteShape(el: WhiteboardElement): boolean {
  return !el.color || el.color.toUpperCase() === SHAPE_COLORS[0]!.bg;
}
function shapeFill(el: WhiteboardElement): string {
  return isWhiteShape(el) ? "var(--wb-shape-white)" : el.color!;
}
function shapeStroke(el: WhiteboardElement): string {
  const stroke = el.strokeColor ?? SHAPE_COLORS[0]!.stroke;
  return stroke.toUpperCase() === SHAPE_COLORS[0]!.stroke ? "var(--wb-shape-white-edge)" : stroke;
}

function extractHost(rawUrl?: string): string {
  if (!rawUrl) return "link";
  try {
    return new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`).hostname.replace(
      /^www\./,
      "",
    );
  } catch {
    return rawUrl.slice(0, 28);
  }
}

export function ClaudeWhiteboardStudio({
  artifact,
  collaborators,
  currentUserName = "You",
  readOnly = false,
  commentMode = false,
  onActivePageChange,
  onStateChange,
  onSendToKarli,
  onToggleCommentMode,
  onPointElementToKarli,
  onCommentOnElement,
  onCursorMove,
  onViewportChange,
  onOpenAsk,
  askOpen = false,
}: ClaudeWhiteboardStudioProps): React.ReactElement {
  const stageRef = React.useRef<HTMLDivElement>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedJsonRef = React.useRef<string>("");
  /**
   * Normalized JSON of every state this client recently sent. The daemon echoes each save
   * back through artifact.uiState; an echo of an older save must never overwrite newer
   * local edits (e.g. text typed after the debounce fired).
   */
  const sentJsonRef = React.useRef<string[]>([]);
  const rememberSent = React.useCallback((next: WhiteboardDocument) => {
    const json = JSON.stringify(parseWhiteboardDocument({ whiteboard: next }));
    sentJsonRef.current = [...sentJsonRef.current.slice(-39), json];
    return json;
  }, []);

  const [doc, setDoc] = React.useState<WhiteboardDocument>(() => {
    const parsed = parseWhiteboardDocument(artifact.uiState);
    lastSavedJsonRef.current = JSON.stringify(parsed);
    sentJsonRef.current = [lastSavedJsonRef.current];
    return parsed;
  });

  const [historyPast, setHistoryPast] = React.useState<WhiteboardDocument[]>([]);
  const [historyFuture, setHistoryFuture] = React.useState<WhiteboardDocument[]>([]);

  const [tool, setTool] = React.useState<WhiteboardTool>("select");
  const [spaceHeld, setSpaceHeld] = React.useState(false);
  const [viewport, setViewport] = React.useState<Viewport>({ x: 120, y: 80, zoom: 1 });

  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [selectedConnectorId, setSelectedConnectorId] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingConnectorId, setEditingConnectorId] = React.useState<string | null>(null);

  // Sub-popovers on the dock & top bar
  const [shapeSubOpen, setShapeSubOpen] = React.useState(false);
  const [arrowSubOpen, setArrowSubOpen] = React.useState(false);
  const [mediaSubOpen, setMediaSubOpen] = React.useState(false);
  const [pagesMenuOpen, setPagesMenuOpen] = React.useState(false);
  const [renamingPageId, setRenamingPageId] = React.useState<string | null>(null);
  const [pageNameDraft, setPageNameDraft] = React.useState("");
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false);
  const [linkUrlDraft, setLinkUrlDraft] = React.useState("");
  const [linkTitleDraft, setLinkTitleDraft] = React.useState("");

  // Active pen preferences
  const [penColor, setPenColor] = React.useState<string>("#D97757");
  const [penWidth, setPenWidth] = React.useState<number>(5);
  const [zoomMenuOpen, setZoomMenuOpen] = React.useState(false);
  const [emptyTip] = React.useState(
    () => EMPTY_TIPS[Math.floor(Math.random() * EMPTY_TIPS.length)]!,
  );
  /** Connectors swept up by a marquee; valid only while the element selection is unchanged. */
  const [marqueeConnectors, setMarqueeConnectors] = React.useState<{
    ids: string[];
    key: string;
  } | null>(null);
  const clipboardRef = React.useRef<{
    elements: WhiteboardElement[];
    connectors: WhiteboardConnector[];
  } | null>(null);

  // Transient interactive gestures
  const [marquee, setMarquee] = React.useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [draftDraw, setDraftDraw] = React.useState<{
    points: WhiteboardPoint[];
    color: string;
    strokeWidth: number;
  } | null>(null);
  const [draftConnector, setDraftConnector] = React.useState<{
    fromId?: string;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    toId?: string;
    heads: "arrow" | "none";
  } | null>(null);

  React.useEffect(() => {
    onViewportChange?.(viewport);
  }, [viewport, onViewportChange]);

  const activePage: WhiteboardPage =
    doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0]!;

  React.useEffect(() => {
    onActivePageChange?.(activePage.id);
  }, [activePage.id, onActivePageChange]);

  // Sync incoming updates from Karli AI or remote teammates
  React.useEffect(() => {
    const incoming = parseWhiteboardDocument(artifact.uiState);
    const json = JSON.stringify(incoming);
    if (json === lastSavedJsonRef.current) return;
    if (sentJsonRef.current.includes(json)) return; // echo of our own earlier save
    lastSavedJsonRef.current = json;
    setDoc(incoming);
  }, [artifact.id, artifact.uiState]);

  const persistDoc = React.useCallback(
    (next: WhiteboardDocument, recordUndo = true) => {
      if (readOnly) return;
      setDoc((prev) => {
        if (recordUndo) {
          setHistoryPast((past) => [...past.slice(-59), prev]);
          setHistoryFuture([]);
        }
        return next;
      });
      lastSavedJsonRef.current = rememberSent(next);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        onStateChange(artifact.id, {
          ...artifact.uiState,
          whiteboard: next,
        });
      }, 220);
    },
    [artifact.id, artifact.uiState, onStateChange, readOnly, rememberSent],
  );

  React.useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const updateActivePage = React.useCallback(
    (updater: (page: WhiteboardPage) => WhiteboardPage, recordUndo = true) => {
      const next: WhiteboardDocument = {
        ...doc,
        pages: doc.pages.map((p) => (p.id === activePage.id ? updater(p) : p)),
      };
      persistDoc(next, recordUndo);
    },
    [doc, activePage.id, persistDoc],
  );

  const handleUndo = React.useCallback(() => {
    if (historyPast.length === 0 || readOnly) return;
    const prev = historyPast[historyPast.length - 1]!;
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [doc, ...f.slice(0, 59)]);
    setDoc(prev);
    lastSavedJsonRef.current = rememberSent(prev);
    onStateChange(artifact.id, { ...artifact.uiState, whiteboard: prev });
  }, [historyPast, doc, readOnly, artifact.id, artifact.uiState, onStateChange, rememberSent]);

  const handleRedo = React.useCallback(() => {
    if (historyFuture.length === 0 || readOnly) return;
    const next = historyFuture[0]!;
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-59), doc]);
    setDoc(next);
    lastSavedJsonRef.current = rememberSent(next);
    onStateChange(artifact.id, { ...artifact.uiState, whiteboard: next });
  }, [historyFuture, doc, readOnly, artifact.id, artifact.uiState, onStateChange, rememberSent]);

  const screenToCanvas = React.useCallback(
    (clientX: number, clientY: number): WhiteboardPoint => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      };
    },
    [viewport],
  );

  const fitBounds = React.useCallback((items: WhiteboardElement[], maxZoom = 1) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (items.length === 0) {
      setViewport({ x: 120, y: 80, zoom: 1 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of items) {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }
    const contentW = Math.max(120, maxX - minX);
    const contentH = Math.max(90, maxY - minY);
    const pad = 96;
    const zoom = clamp(
      Math.min((rect.width - pad * 2) / contentW, (rect.height - pad * 2) / contentH),
      MIN_ZOOM,
      maxZoom,
    );
    const cx = minX + (maxX - minX) / 2;
    const cy = minY + (maxY - minY) / 2;
    setViewport({ x: rect.width / 2 - cx * zoom, y: rect.height / 2 - cy * zoom, zoom });
  }, []);

  const fitToScreen = React.useCallback(
    () => fitBounds(activePage.elements, 1),
    [activePage.elements, fitBounds],
  );

  /** Zoom around the stage center (or a given screen point). */
  const zoomTo = React.useCallback((nextZoom: number, focus?: { x: number; y: number }) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const fx = focus?.x ?? (rect ? rect.width / 2 : 0);
    const fy = focus?.y ?? (rect ? rect.height / 2 : 0);
    setViewport((vp) => {
      const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
      const ratio = zoom / vp.zoom;
      return { zoom, x: fx - (fx - vp.x) * ratio, y: fy - (fy - vp.y) * ratio };
    });
  }, []);
  const zoomStep = React.useCallback(
    (direction: 1 | -1) => zoomTo(nextZoomStop(viewport.zoom, direction)),
    [viewport.zoom, zoomTo],
  );
  const zoomToSelection = React.useCallback(() => {
    const picked = activePage.elements.filter((e) => selectedIds.includes(e.id));
    fitBounds(picked.length > 0 ? picked : activePage.elements, MAX_ZOOM);
  }, [activePage.elements, selectedIds, fitBounds]);

  const createElementAt = React.useCallback(
    (kind: WhiteboardElement["type"], x: number, y: number, extra?: Partial<WhiteboardElement>) => {
      const id = crypto.randomUUID();
      let el: WhiteboardElement;
      if (kind === "sticky") {
        el = {
          id,
          type: "sticky",
          x: Math.round(x - 90),
          y: Math.round(y - 90),
          width: 180,
          height: 180,
          text: "",
          color: STICKY_COLORS[0]!.bg,
          author: currentUserName,
          ...extra,
        };
      } else if (kind === "section") {
        el = {
          id,
          type: "section",
          x: Math.round(x - 240),
          y: Math.round(y - 160),
          width: 480,
          height: 320,
          text: "",
          color: SECTION_COLORS[0]!.bg,
          strokeColor: SECTION_COLORS[0]!.stroke,
          ...extra,
        };
      } else if (kind === "text") {
        el = {
          id,
          type: "text",
          x: Math.round(x - 8),
          y: Math.round(y - 14),
          width: 240,
          height: 32,
          text: "",
          fontSize: "body",
          color: "currentColor",
          ...extra,
        };
      } else if (kind === "link") {
        el = {
          id,
          type: "link",
          x: Math.round(x - 130),
          y: Math.round(y - 44),
          width: 260,
          height: 88,
          text: extra?.text || "Link",
          url: extra?.url || "https://",
          ...extra,
        };
      } else {
        const [w, h] = kind === "rect" ? [200, 96] : kind === "oval" ? [160, 160] : [240, 160];
        el = {
          id,
          type: kind,
          x: Math.round(x - w / 2),
          y: Math.round(y - h / 2),
          width: w,
          height: h,
          text: "",
          color: SHAPE_COLORS[0]!.bg,
          strokeColor: SHAPE_COLORS[0]!.stroke,
          strokeStyle: "solid",
          strokeWidth: 1.5,
          ...extra,
        };
      }

      updateActivePage((page) => ({
        ...page,
        elements: [...page.elements, el],
      }));
      setSelectedIds([id]);
      setSelectedConnectorId(null);
      if (kind !== "image" && kind !== "link") {
        setEditingId(id);
      }
      setTool("select");
      return el;
    },
    [currentUserName, updateActivePage],
  );

  const deleteSelection = React.useCallback(() => {
    if (readOnly) return;
    if (selectedConnectorId) {
      updateActivePage((page) => ({
        ...page,
        connectors: page.connectors.filter((c) => c.id !== selectedConnectorId),
      }));
      setSelectedConnectorId(null);
      return;
    }
    const sweptConnectors = new Set(
      marqueeConnectors && marqueeConnectors.key === selectedIds.join(",")
        ? marqueeConnectors.ids
        : [],
    );
    if (selectedIds.length === 0 && sweptConnectors.size === 0) return;
    const removed = new Set(selectedIds);
    updateActivePage((page) => ({
      ...page,
      elements: page.elements.filter((e) => !removed.has(e.id)),
      connectors: page.connectors.filter(
        (c) =>
          !sweptConnectors.has(c.id) &&
          (!c.fromId || !removed.has(c.fromId)) &&
          (!c.toId || !removed.has(c.toId)),
      ),
    }));
    setSelectedIds([]);
    setMarqueeConnectors(null);
    setEditingId(null);
  }, [readOnly, selectedConnectorId, selectedIds, marqueeConnectors, updateActivePage]);

  const copySelection = React.useCallback(() => {
    if (selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    clipboardRef.current = {
      elements: activePage.elements.filter((e) => set.has(e.id)),
      connectors: activePage.connectors.filter(
        (c) => c.fromId && c.toId && set.has(c.fromId) && set.has(c.toId),
      ),
    };
  }, [selectedIds, activePage.elements, activePage.connectors]);

  const pasteClipboard = React.useCallback(() => {
    const clip = clipboardRef.current;
    if (readOnly || !clip || clip.elements.length === 0) return;
    const idMap = new Map<string, string>();
    const elements = clip.elements.map((el) => {
      const id = crypto.randomUUID();
      idMap.set(el.id, id);
      return { ...el, id, x: el.x + 24, y: el.y + 24 };
    });
    const connectors = clip.connectors.map((c) => ({
      ...c,
      id: crypto.randomUUID(),
      fromId: c.fromId ? idMap.get(c.fromId) : undefined,
      toId: c.toId ? idMap.get(c.toId) : undefined,
      fromX: c.fromX + 24,
      fromY: c.fromY + 24,
      toX: c.toX + 24,
      toY: c.toY + 24,
    }));
    updateActivePage((page) => ({
      ...page,
      elements: [...page.elements, ...elements],
      connectors: [...page.connectors, ...connectors],
    }));
    // Next paste cascades from the pasted copy.
    clipboardRef.current = { elements, connectors };
    setSelectedIds(elements.map((e) => e.id));
    setSelectedConnectorId(null);
  }, [readOnly, updateActivePage]);

  const reorderSelection = React.useCallback(
    (toFront: boolean) => {
      if (readOnly || selectedIds.length === 0) return;
      const set = new Set(selectedIds);
      updateActivePage((page) => {
        const picked = page.elements.filter((e) => set.has(e.id));
        const rest = page.elements.filter((e) => !set.has(e.id));
        return { ...page, elements: toFront ? [...rest, ...picked] : [...picked, ...rest] };
      });
    },
    [readOnly, selectedIds, updateActivePage],
  );

  const nudgeSelection = React.useCallback(
    (dx: number, dy: number) => {
      if (readOnly || selectedIds.length === 0) return;
      const set = new Set(selectedIds);
      updateActivePage((page) => ({
        ...page,
        elements: page.elements.map((e) =>
          set.has(e.id) ? { ...e, x: e.x + dx, y: e.y + dy } : e,
        ),
      }));
    },
    [readOnly, selectedIds, updateActivePage],
  );

  const duplicateSelection = React.useCallback(() => {
    if (readOnly || selectedIds.length === 0) return;
    const clones: WhiteboardElement[] = [];
    for (const id of selectedIds) {
      const orig = activePage.elements.find((e) => e.id === id);
      if (!orig) continue;
      clones.push({
        ...orig,
        id: crypto.randomUUID(),
        x: orig.x + 28,
        y: orig.y + 28,
      });
    }
    if (clones.length === 0) return;
    updateActivePage((page) => ({
      ...page,
      elements: [...page.elements, ...clones],
    }));
    setSelectedIds(clones.map((c) => c.id));
  }, [readOnly, selectedIds, activePage.elements, updateActivePage]);

  // Global keyboard shortcuts (disabled when typing inside inputs/textareas)
  React.useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) {
        // Escape leaves inline text editing but keeps the element selected (Claude behavior).
        const target = e.target as HTMLElement;
        if (e.key === "Escape" && target.closest(".karli-wb-studio")) {
          e.preventDefault();
          setEditingId(null);
          setEditingConnectorId(null);
          target.blur();
        }
        return;
      }
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        duplicateSelection();
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        setSelectedIds(activePage.elements.map((el) => el.id));
        setSelectedConnectorId(null);
        return;
      }
      if (mod && key === "c") {
        if (selectedIds.length > 0) {
          e.preventDefault();
          copySelection();
        }
        return;
      }
      if (mod && key === "x") {
        if (selectedIds.length > 0) {
          e.preventDefault();
          copySelection();
          deleteSelection();
        }
        return;
      }
      if (mod && key === "v") {
        if (clipboardRef.current) {
          e.preventDefault();
          pasteClipboard();
        }
        return;
      }
      if (mod && (key === "=" || key === "+")) {
        e.preventDefault();
        zoomStep(1);
        return;
      }
      if (mod && (key === "-" || key === "_")) {
        e.preventDefault();
        zoomStep(-1);
        return;
      }
      if (mod && key === "0") {
        e.preventDefault();
        fitToScreen();
        return;
      }
      if (e.shiftKey && !mod && (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit0")) {
        e.preventDefault();
        if (e.code === "Digit1") fitToScreen();
        else if (e.code === "Digit2") zoomToSelection();
        else zoomTo(1);
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        if (selectedIds.length > 0 || selectedConnectorId || marqueeConnectors) {
          e.preventDefault();
          deleteSelection();
        }
        return;
      }
      if (e.key.startsWith("Arrow") && selectedIds.length > 0 && !mod) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowLeft") nudgeSelection(-step, 0);
        else if (e.key === "ArrowRight") nudgeSelection(step, 0);
        else if (e.key === "ArrowUp") nudgeSelection(0, -step);
        else nudgeSelection(0, step);
        return;
      }
      if (e.key === "Enter" && selectedIds.length === 1) {
        const el = activePage.elements.find((item) => item.id === selectedIds[0]);
        if (el && el.type !== "draw" && el.type !== "image" && !readOnly) {
          e.preventDefault();
          setEditingId(el.id);
        }
        return;
      }
      if (e.key === "Escape") {
        setTool("select");
        setSelectedIds([]);
        setSelectedConnectorId(null);
        setEditingId(null);
        setShapeSubOpen(false);
        setArrowSubOpen(false);
        setPagesMenuOpen(false);
        setZoomMenuOpen(false);
        return;
      }
      if (e.key === "]" || e.key === "[") {
        e.preventDefault();
        reorderSelection(e.key === "]");
        return;
      }
      if (mod || e.altKey) return;
      if (e.shiftKey) {
        if (key === "s") setTool("section");
        else if (key === "l") setTool("arrow");
        else if (key === "r") setTool("rect");
        return;
      }
      switch (key) {
        case "v":
          setTool("select");
          break;
        case "h":
          setTool("hand");
          break;
        case "s":
        case "n":
          setTool("sticky");
          break;
        case "r":
          setTool("rect");
          break;
        case "o":
          setTool("oval");
          break;
        case "d":
          setTool("diamond");
          break;
        case "x":
          setTool("arrow");
          break;
        case "l":
          setTool("line");
          break;
        case "t":
          setTool("text");
          break;
        case "p":
          setTool("draw");
          break;
        case "a":
        case "f":
          setTool("section");
          break;
        case "c":
          onToggleCommentMode?.();
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    duplicateSelection,
    deleteSelection,
    copySelection,
    pasteClipboard,
    reorderSelection,
    nudgeSelection,
    zoomStep,
    zoomTo,
    zoomToSelection,
    fitToScreen,
    activePage.elements,
    selectedIds,
    selectedConnectorId,
    marqueeConnectors,
    readOnly,
    onToggleCommentMode,
  ]);

  // Non-passive wheel handler for smooth zoom & pan
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        setViewport((vp) => {
          const factor = Math.exp(-e.deltaY * 0.008);
          const nextZoom = clamp(vp.zoom * factor, MIN_ZOOM, MAX_ZOOM);
          const ratio = nextZoom / vp.zoom;
          return {
            zoom: nextZoom,
            x: cursorX - (cursorX - vp.x) * ratio,
            y: cursorY - (cursorY - vp.y) * ratio,
          };
        });
      } else {
        setViewport((vp) => ({
          ...vp,
          x: vp.x - e.deltaX,
          y: vp.y - e.deltaY,
        }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const findElementAtPoint = React.useCallback(
    (pt: WhiteboardPoint): WhiteboardElement | undefined => {
      const nonSections = activePage.elements.filter((e) => e.type !== "section");
      for (let i = nonSections.length - 1; i >= 0; i -= 1) {
        const el = nonSections[i]!;
        if (pt.x >= el.x && pt.x <= el.x + el.width && pt.y >= el.y && pt.y <= el.y + el.height) {
          return el;
        }
      }
      return undefined;
    },
    [activePage.elements],
  );

  // Canvas stage pointer down (pan, marquee, freehand draw, connector, or element placement)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setShapeSubOpen(false);
    setArrowSubOpen(false);
    setMediaSubOpen(false);
    setPagesMenuOpen(false);
    setZoomMenuOpen(false);

    if (e.button === 1 || tool === "hand" || spaceHeld) {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const initVp = { ...viewport };
      const onMove = (ev: PointerEvent) => {
        setViewport({
          ...initVp,
          x: initVp.x + (ev.clientX - startX),
          y: initVp.y + (ev.clientY - startY),
        });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    if (e.button !== 0 || readOnly) return;

    const pt = screenToCanvas(e.clientX, e.clientY);

    if (tool === "draw") {
      e.preventDefault();
      const collected: WhiteboardPoint[] = [pt];
      setDraftDraw({ points: collected, color: penColor, strokeWidth: penWidth });
      const onMove = (ev: PointerEvent) => {
        const nextPt = screenToCanvas(ev.clientX, ev.clientY);
        const last = collected[collected.length - 1]!;
        if (Math.hypot(nextPt.x - last.x, nextPt.y - last.y) >= 3) {
          collected.push(nextPt);
          setDraftDraw({ points: [...collected], color: penColor, strokeWidth: penWidth });
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        setDraftDraw(null);
        if (collected.length < 2) return;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of collected) {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        }
        const pad = 8;
        const bx = minX - pad;
        const by = minY - pad;
        const bw = Math.max(24, maxX - minX + pad * 2);
        const bh = Math.max(24, maxY - minY + pad * 2);
        const relPoints = collected.map((p) => ({ x: p.x - bx, y: p.y - by }));
        const newEl: WhiteboardElement = {
          id: crypto.randomUUID(),
          type: "draw",
          x: bx,
          y: by,
          width: bw,
          height: bh,
          points: relPoints,
          color: penColor,
          strokeWidth: penWidth,
        };
        updateActivePage((page) => ({ ...page, elements: [...page.elements, newEl] }));
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    if (tool === "arrow" || tool === "line") {
      e.preventDefault();
      const startEl = findElementAtPoint(pt);
      const heads = tool === "arrow" ? "arrow" : "none";
      const current = {
        fromId: startEl?.id,
        fromX: pt.x,
        fromY: pt.y,
        toX: pt.x,
        toY: pt.y,
        toId: undefined as string | undefined,
        heads: heads as "arrow" | "none",
      };
      setDraftConnector({ ...current });

      const onMove = (ev: PointerEvent) => {
        const curPt = screenToCanvas(ev.clientX, ev.clientY);
        const hit = findElementAtPoint(curPt);
        current.toX = curPt.x;
        current.toY = curPt.y;
        current.toId = hit && hit.id !== current.fromId ? hit.id : undefined;
        setDraftConnector({ ...current });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        setDraftConnector(null);
        if (Math.hypot(current.toX - current.fromX, current.toY - current.fromY) < 12) return;
        const conn: WhiteboardConnector = {
          id: crypto.randomUUID(),
          fromId: current.fromId,
          toId: current.toId,
          fromX: current.fromX,
          fromY: current.fromY,
          toX: current.toX,
          toY: current.toY,
          style: "solid",
          heads: current.heads,
          color: "currentColor",
        };
        updateActivePage((page) => ({
          ...page,
          connectors: [...page.connectors, conn],
        }));
        setSelectedConnectorId(conn.id);
        setSelectedIds([]);
        setTool("select");
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    if (
      tool === "sticky" ||
      tool === "rect" ||
      tool === "oval" ||
      tool === "diamond" ||
      tool === "text" ||
      tool === "section"
    ) {
      e.preventDefault();
      createElementAt(tool, pt.x, pt.y);
      return;
    }

    // Select mode: click empty space clears selection, drag draws marquee
    setSelectedIds([]);
    setMarqueeConnectors(null);
    setSelectedConnectorId(null);
    setEditingId(null);
    setEditingConnectorId(null);

    const startPt = pt;
    const onMove = (ev: PointerEvent) => {
      const curPt = screenToCanvas(ev.clientX, ev.clientY);
      setMarquee({ startX: startPt.x, startY: startPt.y, curX: curPt.x, curY: curPt.y });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const endPt = screenToCanvas(ev.clientX, ev.clientY);
      setMarquee(null);
      const x1 = Math.min(startPt.x, endPt.x);
      const y1 = Math.min(startPt.y, endPt.y);
      const x2 = Math.max(startPt.x, endPt.x);
      const y2 = Math.max(startPt.y, endPt.y);
      if (x2 - x1 < 8 && y2 - y1 < 8) return;
      const hits = activePage.elements
        .filter((el) => el.x < x2 && el.x + el.width > x1 && el.y < y2 && el.y + el.height > y1)
        .map((el) => el.id);
      const inside = (x: number, y: number) => x >= x1 && x <= x2 && y >= y1 && y <= y2;
      const sweptConnectors = activePage.connectors
        .filter((c) => {
          const pts = resolveConnectorEndpoints(c, activePage.elements);
          return inside(pts.x1, pts.y1) && inside(pts.x2, pts.y2);
        })
        .map((c) => c.id);
      if (hits.length === 0 && sweptConnectors.length === 1) {
        setSelectedConnectorId(sweptConnectors[0]!);
        return;
      }
      if (hits.length > 0) setSelectedIds(hits);
      setMarqueeConnectors(
        sweptConnectors.length > 0 ? { ids: sweptConnectors, key: hits.join(",") } : null,
      );
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Dragging an element (or multi-selection, or section + its contained items!)
  const handleElementPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: WhiteboardElement,
  ) => {
    // Placement and drawing tools act on the canvas even over existing elements
    // (e.g. dropping a sticky note inside a section), so let the stage handle them.
    if (
      tool === "hand" ||
      spaceHeld ||
      tool === "draw" ||
      tool === "arrow" ||
      tool === "line" ||
      tool === "sticky" ||
      tool === "rect" ||
      tool === "oval" ||
      tool === "diamond" ||
      tool === "text" ||
      tool === "section"
    ) {
      return;
    }
    e.stopPropagation();
    if (editingId === el.id) return;

    const alreadySelected = selectedIds.includes(el.id);
    const nextSelected = e.shiftKey
      ? alreadySelected
        ? selectedIds.filter((id) => id !== el.id)
        : [...selectedIds, el.id]
      : alreadySelected
        ? selectedIds
        : [el.id];

    setSelectedIds(nextSelected);
    setSelectedConnectorId(null);
    setEditingConnectorId(null);
    if (readOnly) return;

    const moveSet = new Set(nextSelected);
    // If dragging a section, carry all items inside it too!
    for (const id of nextSelected) {
      const target = activePage.elements.find((item) => item.id === id);
      if (target?.type === "section") {
        for (const candidate of activePage.elements) {
          if (isCenterInside(candidate, target)) {
            moveSet.add(candidate.id);
          }
        }
      }
    }

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initialPositions = new Map<string, { x: number; y: number }>();
    for (const item of activePage.elements) {
      if (moveSet.has(item.id)) {
        initialPositions.set(item.id, { x: item.x, y: item.y });
      }
    }
    const baseDoc = doc;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / viewport.zoom;
      const dy = (ev.clientY - startClientY) / viewport.zoom;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      const updatedDoc: WhiteboardDocument = {
        ...baseDoc,
        pages: baseDoc.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                elements: p.elements.map((item) => {
                  const init = initialPositions.get(item.id);
                  if (!init) return item;
                  return {
                    ...item,
                    x: Math.round(init.x + dx),
                    y: Math.round(init.y + dy),
                  };
                }),
              },
        ),
      };
      setDoc(updatedDoc);
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!moved) return;
      const dx = (ev.clientX - startClientX) / viewport.zoom;
      const dy = (ev.clientY - startClientY) / viewport.zoom;
      const finalDoc: WhiteboardDocument = {
        ...baseDoc,
        pages: baseDoc.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                elements: p.elements.map((item) => {
                  const init = initialPositions.get(item.id);
                  if (!init) return item;
                  return {
                    ...item,
                    x: Math.round(init.x + dx),
                    y: Math.round(init.y + dy),
                  };
                }),
              },
        ),
      };
      setHistoryPast((past) => [...past.slice(-59), baseDoc]);
      setHistoryFuture([]);
      persistDoc(finalDoc, false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Resizing a selected element from a corner handle
  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: WhiteboardElement,
    handle: "nw" | "ne" | "sw" | "se",
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (readOnly) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const init = { x: el.x, y: el.y, width: el.width, height: el.height };
    const baseDoc = doc;

    const computeRect = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / viewport.zoom;
      const dy = (ev.clientY - startClientY) / viewport.zoom;
      let { x, y, width, height } = init;
      const minW = el.type === "section" ? 200 : 72;
      const minH = el.type === "section" ? 140 : 40;
      if (handle.includes("e")) width = Math.max(minW, init.width + dx);
      if (handle.includes("s")) height = Math.max(minH, init.height + dy);
      if (handle.includes("w")) {
        const nextW = Math.max(minW, init.width - dx);
        x = init.x + (init.width - nextW);
        width = nextW;
      }
      if (handle.includes("n")) {
        const nextH = Math.max(minH, init.height - dy);
        y = init.y + (init.height - nextH);
        height = nextH;
      }
      return {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
      };
    };

    const onMove = (ev: PointerEvent) => {
      const box = computeRect(ev);
      setDoc({
        ...baseDoc,
        pages: baseDoc.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                elements: p.elements.map((item) =>
                  item.id === el.id ? { ...item, ...box } : item,
                ),
              },
        ),
      });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const box = computeRect(ev);
      const finalDoc: WhiteboardDocument = {
        ...baseDoc,
        pages: baseDoc.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                elements: p.elements.map((item) =>
                  item.id === el.id ? { ...item, ...box } : item,
                ),
              },
        ),
      };
      setHistoryPast((past) => [...past.slice(-59), baseDoc]);
      setHistoryFuture([]);
      persistDoc(finalDoc, false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Start connector directly from an element's edge port
  const handlePortPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    el: WhiteboardElement,
    side: "top" | "right" | "bottom" | "left",
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (readOnly) return;
    const fromX =
      side === "left" ? el.x : side === "right" ? el.x + el.width : el.x + el.width / 2;
    const fromY =
      side === "top" ? el.y : side === "bottom" ? el.y + el.height : el.y + el.height / 2;
    const current = {
      fromId: el.id,
      fromX,
      fromY,
      toX: fromX,
      toY: fromY,
      toId: undefined as string | undefined,
      heads: "arrow" as const,
    };
    setDraftConnector({ ...current });

    const onMove = (ev: PointerEvent) => {
      const pt = screenToCanvas(ev.clientX, ev.clientY);
      const hit = findElementAtPoint(pt);
      current.toX = pt.x;
      current.toY = pt.y;
      current.toId = hit && hit.id !== el.id ? hit.id : undefined;
      setDraftConnector({ ...current });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDraftConnector(null);
      if (Math.hypot(current.toX - current.fromX, current.toY - current.fromY) < 16) return;
      const conn: WhiteboardConnector = {
        id: crypto.randomUUID(),
        fromId: current.fromId,
        toId: current.toId,
        fromX: current.fromX,
        fromY: current.fromY,
        toX: current.toX,
        toY: current.toY,
        style: "solid",
        heads: "arrow",
        color: "currentColor",
      };
      updateActivePage((page) => ({
        ...page,
        connectors: [...page.connectors, conn],
      }));
      setSelectedConnectorId(conn.id);
      setSelectedIds([]);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const patchSelectedElements = (patch: Partial<WhiteboardElement>) => {
    if (selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    updateActivePage((page) => ({
      ...page,
      elements: page.elements.map((e) => (set.has(e.id) ? { ...e, ...patch } : e)),
    }));
  };

  const patchSelectedConnector = (patch: Partial<WhiteboardConnector>) => {
    if (!selectedConnectorId) return;
    updateActivePage((page) => ({
      ...page,
      connectors: page.connectors.map((c) =>
        c.id === selectedConnectorId ? { ...c, ...patch } : c,
      ),
    }));
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      const rect = stageRef.current?.getBoundingClientRect();
      const center = rect
        ? screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2)
        : { x: 300, y: 200 };
      createElementAt("image", center.x, center.y, {
        width: 280,
        height: 200,
        text: file.name,
        imageSrc: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleInsertLinkCard = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = linkUrlDraft.trim();
    if (!raw) return;
    const url = raw.startsWith("http") ? raw : `https://${raw}`;
    const rect = stageRef.current?.getBoundingClientRect();
    const center = rect
      ? screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2)
      : { x: 300, y: 200 };
    createElementAt("link", center.x, center.y, {
      url,
      text: linkTitleDraft.trim() || extractHost(url),
    });
    setLinkUrlDraft("");
    setLinkTitleDraft("");
    setLinkDialogOpen(false);
  };

  // Multi-page management
  const handleAddPage = () => {
    const newPage: WhiteboardPage = {
      id: `page-${crypto.randomUUID().slice(0, 6)}`,
      name: `Page ${doc.pages.length + 1}`,
      elements: [],
      connectors: [],
    };
    persistDoc({
      ...doc,
      activePageId: newPage.id,
      pages: [...doc.pages, newPage],
    });
    setSelectedIds([]);
    setSelectedConnectorId(null);
    setPagesMenuOpen(false);
  };

  const handleSwitchPage = (pageId: string) => {
    persistDoc({ ...doc, activePageId: pageId }, false);
    setSelectedIds([]);
    setSelectedConnectorId(null);
    setPagesMenuOpen(false);
  };

  const handleDeletePage = (pageId: string) => {
    if (doc.pages.length <= 1) return;
    const remaining = doc.pages.filter((p) => p.id !== pageId);
    persistDoc({
      ...doc,
      activePageId:
        doc.activePageId === pageId ? remaining[0]!.id : doc.activePageId,
      pages: remaining,
    });
  };

  // Split sections (back layer) vs regular elements (front layer)
  const sections = activePage.elements.filter((e) => e.type === "section");
  const foregroundElements = activePage.elements.filter((e) => e.type !== "section");

  const primarySelectedElement =
    selectedIds.length === 1
      ? activePage.elements.find((e) => e.id === selectedIds[0]) ?? null
      : null;
  const primarySelectedConnector = selectedConnectorId
    ? activePage.connectors.find((c) => c.id === selectedConnectorId) ?? null
    : null;

  const gridSize = gridPitch(viewport.zoom);
  const sweptConnectorIds = new Set(
    marqueeConnectors && marqueeConnectors.key === selectedIds.join(",")
      ? marqueeConnectors.ids
      : [],
  );
  const cursorClass =
    tool === "hand" || spaceHeld
      ? "grab"
      : tool === "select"
        ? "default"
        : "crosshair";

  return (
    <div className="karli-native-studio karli-wb-studio">
      {/* Top-center title pill: board name and the pages menu */}
      <div className="karli-wb-pages-wrap">
        <button
          type="button"
          className="karli-wb-pages-btn"
          aria-expanded={pagesMenuOpen}
          aria-haspopup="menu"
          onClick={() => setPagesMenuOpen((p) => !p)}
        >
          <Presentation size={15} className="karli-wb-pages-icon" />
          <span className="karli-wb-pages-title">{artifact.title || "Whiteboard"}</span>
          <span className="karli-wb-pages-name">{activePage.name}</span>
          {doc.pages.length > 1 ? (
            <span className="karli-wb-pages-count">{doc.pages.length}</span>
          ) : null}
          <DropdownGlassIcon size={11} />
        </button>

        {pagesMenuOpen ? (
          <div className="karli-wb-pages-menu" role="menu">
            <div className="karli-wb-pages-head">
              <span>Pages</span>
              {!readOnly ? (
                <button
                  type="button"
                  className="karli-wb-pages-add"
                  onClick={handleAddPage}
                >
                  <Plus size={12} /> New page
                </button>
              ) : null}
            </div>
            {doc.pages.map((p) => (
              <div
                key={p.id}
                className="karli-wb-page-row"
                data-active={p.id === activePage.id ? "true" : "false"}
              >
                {renamingPageId === p.id ? (
                  <form
                    className="karli-wb-page-rename"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = pageNameDraft.trim();
                      if (clean) {
                        persistDoc({
                          ...doc,
                          pages: doc.pages.map((item) =>
                            item.id === p.id ? { ...item, name: clean } : item,
                          ),
                        });
                      }
                      setRenamingPageId(null);
                    }}
                  >
                    <input
                      autoFocus
                      value={pageNameDraft}
                      onChange={(e) => setPageNameDraft(e.target.value)}
                      onBlur={() => setRenamingPageId(null)}
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    className="karli-wb-page-select"
                    onClick={() => handleSwitchPage(p.id)}
                    onDoubleClick={() => {
                      setRenamingPageId(p.id);
                      setPageNameDraft(p.name);
                    }}
                  >
                    <span>{p.name}</span>
                    <span className="karli-wb-page-meta">{p.elements.length}</span>
                  </button>
                )}
                {doc.pages.length > 1 && !readOnly ? (
                  <button
                    type="button"
                    aria-label={`Delete ${p.name}`}
                    className="karli-wb-page-del"
                    onClick={() => handleDeletePage(p.id)}
                  >
                    <TrashGlassIcon size={12} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Main Infinite Grid Stage */}
      <div
        ref={stageRef}
        className="karli-wb-stage"
        style={{
          cursor: cursorClass,
          backgroundSize: `${gridSize}px ${gridSize}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={(e) => {
          if (!onCursorMove || !stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          onCursorMove({
            x: (e.clientX - rect.left) / Math.max(1, rect.width),
            y: (e.clientY - rect.top) / Math.max(1, rect.height),
            section: activePage.name,
          });
        }}
      >
        {/* Subtle Empty Whisper State (vanishes as soon as anything is on the page) */}
        {activePage.elements.length === 0 && activePage.connectors.length === 0 ? (
          <div className="karli-wb-empty-state" aria-hidden="true">
            <p className="karli-wb-empty-kicker">Tip</p>
            <p className="karli-wb-empty-title">{emptyTip}</p>
          </div>
        ) : null}

        {/* Transformed Infinite Canvas World */}
        <div
          className="karli-wb-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          {/* Layer 1: Sections (back layer) */}
          {sections.map((el) => {
            const isSelected = selectedIds.includes(el.id);
            const count = activePage.elements.filter((item) => isCenterInside(item, el)).length;
            const label = describeWhiteboardElement(el, count);
            return (
              <div
                key={el.id}
                data-karli-element-id={el.id}
                data-karli-element-label={label}
                data-selected={isSelected ? "true" : "false"}
                className="karli-wb-el karli-wb-section"
                style={{
                  left: el.x,
                  top: el.y,
                  width: el.width,
                  height: el.height,
                  background: el.color ?? SECTION_COLORS[0]!.bg,
                  borderColor: el.strokeColor ?? SECTION_COLORS[0]!.stroke,
                }}
                onPointerDown={(e) => handleElementPointerDown(e, el)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!readOnly) setEditingId(el.id);
                }}
              >
                <div className="karli-wb-section-header">
                  {editingId === el.id ? (
                    <input
                      autoFocus
                      className="karli-wb-section-input"
                      placeholder="Section"
                      value={el.text ?? ""}
                      onChange={(e) =>
                        updateActivePage(
                          (page) => ({
                            ...page,
                            elements: page.elements.map((item) =>
                              item.id === el.id ? { ...item, text: e.target.value } : item,
                            ),
                          }),
                          false,
                        )
                      }
                      onBlur={() => setEditingId(null)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") setEditingId(null);
                      }}
                    />
                  ) : (
                    <span
                      className="karli-wb-section-title"
                      data-placeholder={el.text ? undefined : "true"}
                    >
                      {el.text || "Section"}
                    </span>
                  )}
                </div>

                {isSelected && !readOnly ? (
                  <>
                    {(["nw", "ne", "sw", "se"] as const).map((h) => (
                      <div
                        key={h}
                        className={`karli-wb-handle karli-wb-handle-${h}`}
                        onPointerDown={(e) => handleResizePointerDown(e, el, h)}
                      />
                    ))}
                  </>
                ) : null}
              </div>
            );
          })}

          {/* Layer 2: SVG Connectors & Freehand Ink Paths */}
          <svg className="karli-wb-svg-layer">
            <defs>
              <marker
                id="karli-wb-arrowhead"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="context-stroke" />
              </marker>
            </defs>

            {activePage.connectors.map((conn) => {
              const { x1, y1, x2, y2, fromSide, toSide } = resolveConnectorEndpoints(
                conn,
                activePage.elements,
              );
              const { path, midX, midY } = buildConnectorPath(
                x1,
                y1,
                x2,
                y2,
                conn.route,
                fromSide,
                toSide,
              );
              const isSelected =
                selectedConnectorId === conn.id || sweptConnectorIds.has(conn.id);
              const heads = conn.heads ?? "arrow";
              const stroke = isSelected ? "var(--wb-select)" : resolveInk(conn.color);

              return (
                <g key={conn.id} className="karli-wb-connector-group">
                  {/* Wide transparent hit area */}
                  <path
                    d={path}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedConnectorId(conn.id);
                      setSelectedIds([]);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (!readOnly) setEditingConnectorId(conn.id);
                    }}
                  />
                  <path
                    d={path}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={conn.style === "dashed" ? "6 5" : undefined}
                    markerEnd={
                      heads === "arrow" || heads === "both" ? "url(#karli-wb-arrowhead)" : undefined
                    }
                    markerStart={heads === "both" ? "url(#karli-wb-arrowhead)" : undefined}
                  />
                  {conn.label && editingConnectorId !== conn.id ? (
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect
                        x={-Math.max(20, conn.label.length * 3.7 + 10)}
                        y={-11}
                        width={Math.max(40, conn.label.length * 7.4 + 20)}
                        height={22}
                        rx={11}
                        fill="var(--wb-canvas)"
                      />
                      <text
                        y={4.5}
                        textAnchor="middle"
                        fill="var(--wb-ink-ink)"
                        fontSize={13}
                      >
                        {conn.label}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}

            {/* Live draft connector preview */}
            {draftConnector ? (
              <path
                d={(() => {
                  const pts = resolveConnectorEndpoints(
                    { id: "draft", ...draftConnector },
                    activePage.elements,
                  );
                  return buildConnectorPath(
                    pts.x1,
                    pts.y1,
                    pts.x2,
                    pts.y2,
                    "elbow",
                    pts.fromSide,
                    pts.toSide,
                  ).path;
                })()}
                fill="none"
                stroke="var(--wb-select)"
                strokeWidth={2}
                strokeLinecap="round"
                markerEnd={draftConnector.heads === "arrow" ? "url(#karli-wb-arrowhead)" : undefined}
              />
            ) : null}

            {/* Live freehand drawing preview */}
            {draftDraw ? (
              <path
                d={buildSmoothPath(draftDraw.points)}
                fill="none"
                stroke={resolveInk(draftDraw.color)}
                strokeWidth={draftDraw.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
          </svg>

          {/* Inline connector label editor */}
          {editingConnectorId
            ? (() => {
                const conn = activePage.connectors.find((c) => c.id === editingConnectorId);
                if (!conn) return null;
                const pts = resolveConnectorEndpoints(conn, activePage.elements);
                const { midX, midY } = buildConnectorPath(
                  pts.x1,
                  pts.y1,
                  pts.x2,
                  pts.y2,
                  conn.route,
                  pts.fromSide,
                  pts.toSide,
                );
                return (
                  <input
                    autoFocus
                    className="karli-wb-connector-label-input"
                    style={{ left: midX, top: midY }}
                    placeholder="Label…"
                    value={conn.label ?? ""}
                    onChange={(e) =>
                      updateActivePage(
                        (page) => ({
                          ...page,
                          connectors: page.connectors.map((c) =>
                            c.id === conn.id ? { ...c, label: e.target.value } : c,
                          ),
                        }),
                        false,
                      )
                    }
                    onBlur={() => setEditingConnectorId(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") setEditingConnectorId(null);
                    }}
                  />
                );
              })()
            : null}

          {/* Layer 3: Foreground Whiteboard Elements */}
          {foregroundElements.map((el) => {
            const isSelected = selectedIds.includes(el.id);
            const isEditing = editingId === el.id;
            const label = describeWhiteboardElement(el);

            const showPorts =
              !readOnly &&
              !isEditing &&
              el.type !== "draw" &&
              (isSelected || tool === "arrow" || tool === "line");

            return (
              <div
                key={el.id}
                data-karli-element-id={el.id}
                data-karli-element-label={label}
                data-selected={isSelected ? "true" : "false"}
                data-el-type={el.type}
                className={`karli-wb-el karli-wb-el-${el.type}`}
                style={{
                  left: el.x,
                  top: el.y,
                  width: el.width,
                  height: el.height,
                }}
                onPointerDown={(e) => handleElementPointerDown(e, el)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!readOnly && el.type !== "draw" && el.type !== "image") {
                    setEditingId(el.id);
                  }
                }}
              >
                {/* STICKY NOTE */}
                {el.type === "sticky"
                  ? (() => {
                      const sw = resolveStickySwatch(el.color);
                      return (
                        <div
                          className="karli-wb-sticky-body"
                          style={{
                            background: sw.bg,
                            color: sw.text,
                            transform: `rotate(${stickyTilt(el.id)}deg)`,
                          }}
                        >
                          {isEditing ? (
                            <textarea
                              autoFocus
                              className="karli-wb-inline-textarea"
                              style={{ color: sw.text }}
                              placeholder=""
                              value={el.text ?? ""}
                              onChange={(e) =>
                                updateActivePage(
                                  (page) => ({
                                    ...page,
                                    elements: page.elements.map((item) =>
                                      item.id === el.id ? { ...item, text: e.target.value } : item,
                                    ),
                                  }),
                                  false,
                                )
                              }
                              onBlur={() => setEditingId(null)}
                            />
                          ) : (
                            <div className="karli-wb-sticky-text">
                              {el.text}
                            </div>
                          )}
                          {el.author ? (
                            <span className="karli-wb-sticky-author">{el.author}</span>
                          ) : null}
                        </div>
                      );
                    })()
                  : null}

                {/* RECT / OVAL / DIAMOND SHAPES */}
                {el.type === "rect" || el.type === "oval" || el.type === "diamond" ? (
                  <div className="karli-wb-shape-wrap">
                    <svg
                      className="karli-wb-shape-svg"
                      viewBox={`0 0 ${Math.max(10, el.width)} ${Math.max(10, el.height)}`}
                      preserveAspectRatio="none"
                    >
                      {el.type === "rect" ? (
                        <rect
                          x={1.5}
                          y={1.5}
                          width={Math.max(4, el.width - 3)}
                          height={Math.max(4, el.height - 3)}
                          rx={8}
                          fill={shapeFill(el)}
                          stroke={shapeStroke(el)}
                          strokeWidth={el.strokeWidth ?? 1.5}
                          strokeDasharray={el.strokeStyle === "dashed" ? "6 4" : undefined}
                        />
                      ) : el.type === "oval" ? (
                        <ellipse
                          cx={el.width / 2}
                          cy={el.height / 2}
                          rx={Math.max(4, el.width / 2 - 1.5)}
                          ry={Math.max(4, el.height / 2 - 1.5)}
                          fill={shapeFill(el)}
                          stroke={shapeStroke(el)}
                          strokeWidth={el.strokeWidth ?? 1.5}
                          strokeDasharray={el.strokeStyle === "dashed" ? "6 4" : undefined}
                        />
                      ) : (
                        <polygon
                          points={`${el.width / 2},2 ${el.width - 2},${el.height / 2} ${el.width / 2},${el.height - 2} 2,${el.height / 2}`}
                          fill={shapeFill(el)}
                          stroke={shapeStroke(el)}
                          strokeWidth={el.strokeWidth ?? 1.5}
                          strokeDasharray={el.strokeStyle === "dashed" ? "6 4" : undefined}
                        />
                      )}
                    </svg>
                    <div
                      className="karli-wb-shape-label"
                      data-white={
                        isWhiteShape(el) || (el.color ?? "").startsWith("rgba") ? "true" : "false"
                      }
                    >
                      {isEditing ? (
                        <textarea
                          autoFocus
                          className="karli-wb-inline-textarea karli-wb-shape-textarea"
                          placeholder=""
                          value={el.text ?? ""}
                          onChange={(e) =>
                            updateActivePage(
                              (page) => ({
                                ...page,
                                elements: page.elements.map((item) =>
                                  item.id === el.id ? { ...item, text: e.target.value } : item,
                                ),
                              }),
                              false,
                            )
                          }
                          onBlur={() => setEditingId(null)}
                        />
                      ) : (
                        <span>{el.text}</span>
                      )}
                    </div>
                  </div>
                ) : null}

                {/* TEXT / TITLE */}
                {el.type === "text"
                  ? (() => {
                      const preset = FONT_SIZE_PRESETS[el.fontSize ?? "body"];
                      const textStyle: React.CSSProperties = {
                        fontSize: `${preset.px}px`,
                        fontWeight: preset.weight,
                        lineHeight: preset.lineHeight,
                        color: resolveInk(el.color),
                        textAlign: el.textAlign ?? "left",
                      };
                      return isEditing ? (
                        <textarea
                          autoFocus
                          className="karli-wb-inline-textarea karli-wb-text-textarea"
                          placeholder="Type something"
                          style={textStyle}
                          value={el.text ?? ""}
                          onChange={(e) =>
                            updateActivePage(
                              (page) => ({
                                ...page,
                                elements: page.elements.map((item) =>
                                  item.id === el.id ? { ...item, text: e.target.value } : item,
                                ),
                              }),
                              false,
                            )
                          }
                          onBlur={() => setEditingId(null)}
                        />
                      ) : (
                        <div className="karli-wb-text-display" style={textStyle}>
                          {el.text || <span className="karli-wb-placeholder">Text</span>}
                        </div>
                      );
                    })()
                  : null}

                {/* FREEHAND DRAWING */}
                {el.type === "draw" && el.points ? (
                  <svg
                    className="karli-wb-draw-svg"
                    viewBox={`0 0 ${Math.max(10, el.width)} ${Math.max(10, el.height)}`}
                  >
                    <path
                      d={buildSmoothPath(el.points)}
                      fill="none"
                      stroke={resolveInk(el.color)}
                      strokeWidth={el.strokeWidth ?? 5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : null}

                {/* PICTURE */}
                {el.type === "image" && el.imageSrc ? (
                  <div className="karli-wb-image-card">
                    <img src={el.imageSrc} alt={el.text || "Whiteboard image"} draggable={false} />
                  </div>
                ) : null}

                {/* LINK CARD */}
                {el.type === "link" ? (
                  <div className="karli-wb-link-card">
                    <div className="karli-wb-link-head">
                      <LinkSimple size={14} />
                      <span>{extractHost(el.url)}</span>
                    </div>
                    <div className="karli-wb-link-title">{el.text || el.url}</div>
                    {el.url ? (
                      <a
                        href={el.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="karli-wb-link-open"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        Open link ↗
                      </a>
                    ) : null}
                  </div>
                ) : null}

                {/* Connector Snap Ports */}
                {showPorts ? (
                  <>
                    {(["top", "right", "bottom", "left"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        aria-label={`Connect from ${side}`}
                        className={`karli-wb-port karli-wb-port-${side}`}
                        onPointerDown={(e) => handlePortPointerDown(e, el, side)}
                      />
                    ))}
                  </>
                ) : null}

                {/* Resize Handles */}
                {isSelected && !readOnly && el.type !== "draw" ? (
                  <>
                    {(["nw", "ne", "sw", "se"] as const).map((h) => (
                      <div
                        key={h}
                        className={`karli-wb-handle karli-wb-handle-${h}`}
                        onPointerDown={(e) => handleResizePointerDown(e, el, h)}
                      />
                    ))}
                  </>
                ) : null}
              </div>
            );
          })}

          {/* Multi-select Marquee Box */}
          {marquee ? (
            <div
              className="karli-wb-marquee"
              style={{
                left: Math.min(marquee.startX, marquee.curX),
                top: Math.min(marquee.startY, marquee.curY),
                width: Math.abs(marquee.curX - marquee.startX),
                height: Math.abs(marquee.curY - marquee.startY),
              }}
            />
          ) : null}
        </div>

        {/* Live Remote Collaborator Cursors */}
        {collaborators.map((c) =>
          c.cursor ? (
            <div
              key={c.id}
              className="karli-wb-remote-cursor"
              style={{
                left: `${c.cursor.x * 100}%`,
                top: `${c.cursor.y * 100}%`,
                ["--cursor-color" as string]: c.color,
              }}
            >
              <Cursor size={15} weight="fill" />
              <span>{c.status === "ai" ? `${c.name} (AI)` : c.name}</span>
            </div>
          ) : null,
        )}
      </div>

      {/* Floating Contextual Property Bar (for selected element or connector) */}
      {(primarySelectedElement || primarySelectedConnector) && !readOnly ? (
        <div
          className="karli-wb-context-bar"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {primarySelectedElement?.type === "sticky" ? (
            <div className="karli-wb-swatch-row">
              {STICKY_COLORS.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  title={sw.label}
                  className="karli-wb-swatch"
                  data-active={
                    resolveStickySwatch(primarySelectedElement.color).id === sw.id ? "true" : "false"
                  }
                  style={{ background: sw.bg }}
                  onClick={() => patchSelectedElements({ color: sw.bg })}
                />
              ))}
            </div>
          ) : null}

          {primarySelectedElement &&
          (primarySelectedElement.type === "rect" ||
            primarySelectedElement.type === "oval" ||
            primarySelectedElement.type === "diamond") ? (
            <>
              <div className="karli-wb-swatch-row">
                {SHAPE_COLORS.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    title={sw.label}
                    className="karli-wb-swatch"
                    data-active={primarySelectedElement.strokeColor === sw.stroke ? "true" : "false"}
                    style={{ background: sw.bg, borderColor: sw.stroke }}
                    onClick={() =>
                      patchSelectedElements({ color: sw.bg, strokeColor: sw.stroke })
                    }
                  />
                ))}
              </div>
              <span className="karli-wb-ctx-sep" />
              <button
                type="button"
                className="karli-wb-ctx-btn"
                data-active={primarySelectedElement.strokeStyle === "dashed" ? "true" : "false"}
                onClick={() =>
                  patchSelectedElements({
                    strokeStyle:
                      primarySelectedElement.strokeStyle === "dashed" ? "solid" : "dashed",
                  })
                }
              >
                {primarySelectedElement.strokeStyle === "dashed" ? "Dashed" : "Solid"}
              </button>
            </>
          ) : null}

          {primarySelectedElement?.type === "section" ? (
            <div className="karli-wb-swatch-row">
              {SECTION_COLORS.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  title={sw.label}
                  className="karli-wb-swatch"
                  data-active={primarySelectedElement.strokeColor === sw.stroke ? "true" : "false"}
                  style={{ background: sw.bg, borderColor: sw.stroke }}
                  onClick={() => patchSelectedElements({ color: sw.bg, strokeColor: sw.stroke })}
                />
              ))}
            </div>
          ) : null}

          {primarySelectedElement?.type === "text" ? (
            <div className="karli-wb-size-row">
              {FONT_SIZE_ORDER.map((sz: WhiteboardFontPreset) => (
                <button
                  key={sz}
                  type="button"
                  className="karli-wb-ctx-btn"
                  data-active={
                    ((primarySelectedElement.fontSize === "xl"
                      ? "large"
                      : primarySelectedElement.fontSize) ?? "body") === sz
                      ? "true"
                      : "false"
                  }
                  onClick={() => patchSelectedElements({ fontSize: sz })}
                >
                  {FONT_SIZE_PRESETS[sz].label}
                </button>
              ))}
            </div>
          ) : null}

          {primarySelectedConnector ? (
            <>
              <div className="karli-wb-size-row">
                {(["elbow", "straight", "curved"] as const).map((route) => (
                  <button
                    key={route}
                    type="button"
                    className="karli-wb-ctx-btn"
                    data-active={(primarySelectedConnector.route ?? "elbow") === route ? "true" : "false"}
                    onClick={() => patchSelectedConnector({ route })}
                  >
                    {route === "elbow" ? "Elbow" : route === "straight" ? "Straight" : "Curved"}
                  </button>
                ))}
              </div>
              <span className="karli-wb-ctx-sep" />
              <button
                type="button"
                className="karli-wb-ctx-btn"
                data-active={primarySelectedConnector.style === "dashed" ? "true" : "false"}
                onClick={() =>
                  patchSelectedConnector({
                    style: primarySelectedConnector.style === "dashed" ? "solid" : "dashed",
                  })
                }
              >
                {primarySelectedConnector.style === "dashed" ? "Dashed" : "Solid"}
              </button>
              <button
                type="button"
                className="karli-wb-ctx-btn"
                onClick={() =>
                  patchSelectedConnector({
                    heads:
                      primarySelectedConnector.heads === "arrow"
                        ? "both"
                        : primarySelectedConnector.heads === "both"
                          ? "none"
                          : "arrow",
                  })
                }
              >
                {primarySelectedConnector.heads === "both"
                  ? "↔ Two-way"
                  : primarySelectedConnector.heads === "none"
                    ? "— Line"
                    : "→ Arrow"}
              </button>
              <button
                type="button"
                className="karli-wb-ctx-btn"
                onClick={() => setEditingConnectorId(primarySelectedConnector.id)}
              >
                Label
              </button>
            </>
          ) : null}

          {primarySelectedElement ? (
            <>
              <span className="karli-wb-ctx-sep" />
              {onCommentOnElement ? (
                <button
                  type="button"
                  className="karli-wb-ctx-btn"
                  title="Comment on this element"
                  onClick={() => {
                    const rect = stageRef.current?.getBoundingClientRect();
                    const elLabel = describeWhiteboardElement(primarySelectedElement);
                    if (rect) {
                      const sx =
                        (primarySelectedElement.x + primarySelectedElement.width) * viewport.zoom +
                        viewport.x;
                      const sy = primarySelectedElement.y * viewport.zoom + viewport.y;
                      onCommentOnElement(
                        primarySelectedElement.id,
                        elLabel,
                        clamp(sx / Math.max(1, rect.width), 0.06, 0.92),
                        clamp(sy / Math.max(1, rect.height), 0.08, 0.88),
                      );
                    }
                  }}
                >
                  <CommentGlassIcon size={13} />
                </button>
              ) : null}
              {onPointElementToKarli ? (
                <button
                  type="button"
                  className="karli-wb-ctx-btn karli-wb-ctx-brand"
                  title="Ask Karli about this element"
                  onClick={() =>
                    onPointElementToKarli(
                      primarySelectedElement.id,
                      describeWhiteboardElement(primarySelectedElement),
                    )
                  }
                >
                  <KarliMark size={16} />
                  <span>Ask Karli</span>
                </button>
              ) : null}
              <button
                type="button"
                className="karli-wb-ctx-btn"
                title="Duplicate (⌘D)"
                onClick={duplicateSelection}
              >
                <CopyGlassIcon size={13} />
              </button>
            </>
          ) : null}

          <button
            type="button"
            className="karli-wb-ctx-btn danger"
            title="Delete (⌫)"
            onClick={deleteSelection}
          >
            <TrashGlassIcon size={13} />
          </button>
        </div>
      ) : null}

      {/* Pen options bar when Draw tool is active */}
      {tool === "draw" && !readOnly ? (
        <div className="karli-wb-context-bar" onPointerDown={(e) => e.stopPropagation()}>
          <div className="karli-wb-swatch-row">
            {PEN_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                className="karli-wb-swatch"
                data-active={penColor === c.value ? "true" : "false"}
                style={{ background: resolveInk(c.value) }}
                onClick={() => setPenColor(c.value)}
              />
            ))}
          </div>
          <span className="karli-wb-ctx-sep" />
          {PEN_WIDTHS.map((w) => (
            <button
              key={w.id}
              type="button"
              className="karli-wb-ctx-btn karli-wb-pen-width"
              title={w.label}
              aria-label={w.label}
              data-active={penWidth === w.value ? "true" : "false"}
              onClick={() => setPenWidth(w.value)}
            >
              <span style={{ height: Math.max(2, w.value / 2), background: resolveInk(penColor) }} />
            </button>
          ))}
        </div>
      ) : null}

      {/* Quick Link Card Dialog */}
      {linkDialogOpen ? (
        <form
          className="karli-wb-link-popover"
          onSubmit={handleInsertLinkCard}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <strong>Insert link card</strong>
          <input
            autoFocus
            type="text"
            placeholder="https://example.com"
            value={linkUrlDraft}
            onChange={(e) => setLinkUrlDraft(e.target.value)}
          />
          <input
            type="text"
            placeholder="Title (optional)"
            value={linkTitleDraft}
            onChange={(e) => setLinkTitleDraft(e.target.value)}
          />
          <div className="karli-wb-link-popover-btns">
            <button
              type="button"
              className="karli-studio-inline-btn"
              onClick={() => setLinkDialogOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="karli-studio-inline-brand-btn"
              disabled={!linkUrlDraft.trim()}
            >
              Add card
            </button>
          </div>
        </form>
      ) : null}

      {/* Bottom-Left Zoom Controls Pill */}
      <div className="karli-wb-zoom-pill" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Zoom out" title="Zoom out (⌘−)" onClick={() => zoomStep(-1)}>
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="karli-wb-zoom-pct"
          aria-haspopup="menu"
          aria-expanded={zoomMenuOpen}
          onClick={() => setZoomMenuOpen((o) => !o)}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button type="button" aria-label="Zoom in" title="Zoom in (⌘+)" onClick={() => zoomStep(1)}>
          <Plus size={13} />
        </button>
        {zoomMenuOpen ? (
          <div className="karli-wb-zoom-menu" role="menu">
            {(
              [
                ["Zoom in", "⌘ +", () => zoomStep(1)],
                ["Zoom out", "⌘ −", () => zoomStep(-1)],
                ["Fit the board", "⇧ 1", fitToScreen],
                ["Zoom to selection", "⇧ 2", zoomToSelection],
                ["Zoom to 100%", "⇧ 0", () => zoomTo(1)],
              ] as Array<[string, string, () => void]>
            ).map(([label, keys, run]) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                disabled={label === "Zoom to selection" && selectedIds.length === 0}
                onClick={() => {
                  run();
                  setZoomMenuOpen(false);
                }}
              >
                <span>{label}</span>
                <kbd>{keys}</kbd>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Centered Floating Bottom Claude Whiteboard Tool Dock */}
      {!readOnly ? (
        <div className="karli-studio-bottom-dock karli-wb-dock" onPointerDown={(e) => e.stopPropagation()}>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="karli-hidden-file-input"
            onChange={handleImageUpload}
          />

          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "select" && !commentMode ? "true" : "false"}
            title="Select (V)"
            onClick={() => setTool("select")}
          >
            <Cursor size={17} />
          </button>
          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "hand" || spaceHeld ? "true" : "false"}
            title="Hand (H)"
            onClick={() => setTool("hand")}
          >
            <HandPalm size={17} />
          </button>

          <span className="karli-wb-dock-sep" />

          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "text" ? "true" : "false"}
            title="Text (T)"
            onClick={() => setTool("text")}
          >
            <TextT size={17} />
          </button>
          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "section" ? "true" : "false"}
            title="Section (A)"
            onClick={() => setTool("section")}
          >
            <FrameCorners size={17} />
          </button>
          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "sticky" ? "true" : "false"}
            title="Sticky note (S)"
            onClick={() => setTool("sticky")}
          >
            <Sticker size={17} />
          </button>
          <button
            type="button"
            className="karli-wb-tool-btn"
            data-active={tool === "draw" ? "true" : "false"}
            title="Draw (P)"
            onClick={() => setTool("draw")}
          >
            <PencilSimpleLine size={17} />
          </button>

          {/* Arrow / Line with sub-picker */}
          <div className="karli-wb-tool-group">
            <button
              type="button"
              className="karli-wb-tool-btn"
              data-active={tool === "arrow" || tool === "line" ? "true" : "false"}
              title="Arrow (X) · Line (L)"
              onClick={() => {
                if (tool === "arrow" || tool === "line") {
                  setArrowSubOpen((p) => !p);
                } else {
                  setTool("arrow");
                  setArrowSubOpen(true);
                  setShapeSubOpen(false);
                }
              }}
            >
              {tool === "line" ? <Minus size={16} /> : <ArrowUpRight size={16} />}
            </button>
            {arrowSubOpen ? (
              <div className="karli-wb-subdock">
                <button
                  type="button"
                  data-active={tool === "arrow" ? "true" : "false"}
                  onClick={() => {
                    setTool("arrow");
                    setArrowSubOpen(false);
                  }}
                >
                  <ArrowUpRight size={15} />
                  <span>Arrow</span>
                </button>
                <button
                  type="button"
                  data-active={tool === "line" ? "true" : "false"}
                  onClick={() => {
                    setTool("line");
                    setArrowSubOpen(false);
                  }}
                >
                  <Minus size={15} />
                  <span>Line</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Shapes with sub-picker */}
          <div className="karli-wb-tool-group">
            <button
              type="button"
              className="karli-wb-tool-btn"
              data-active={
                tool === "rect" || tool === "oval" || tool === "diamond" ? "true" : "false"
              }
              title="Shapes (R · O · D)"
              onClick={() => {
                if (tool === "rect" || tool === "oval" || tool === "diamond") {
                  setShapeSubOpen((p) => !p);
                } else {
                  setTool("rect");
                  setShapeSubOpen(true);
                  setArrowSubOpen(false);
                }
              }}
            >
              {tool === "oval" ? (
                <Circle size={16} />
              ) : tool === "diamond" ? (
                <Diamond size={16} />
              ) : (
                <Square size={16} />
              )}
            </button>
            {shapeSubOpen ? (
              <div className="karli-wb-subdock">
                <button
                  type="button"
                  data-active={tool === "rect" ? "true" : "false"}
                  onClick={() => {
                    setTool("rect");
                    setShapeSubOpen(false);
                  }}
                >
                  <Square size={15} />
                  <span>Rectangle</span>
                </button>
                <button
                  type="button"
                  data-active={tool === "oval" ? "true" : "false"}
                  onClick={() => {
                    setTool("oval");
                    setShapeSubOpen(false);
                  }}
                >
                  <Circle size={15} />
                  <span>Oval</span>
                </button>
                <button
                  type="button"
                  data-active={tool === "diamond" ? "true" : "false"}
                  onClick={() => {
                    setTool("diamond");
                    setShapeSubOpen(false);
                  }}
                >
                  <Diamond size={15} />
                  <span>Diamond</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="karli-wb-tool-group">
            <button
              type="button"
              className="karli-wb-tool-btn"
              title="Media"
              data-active={mediaSubOpen ? "true" : "false"}
              onClick={() => {
                setMediaSubOpen((o) => !o);
                setShapeSubOpen(false);
                setArrowSubOpen(false);
              }}
            >
              <ImageIcon size={17} />
            </button>
            {mediaSubOpen ? (
              <div className="karli-wb-subdock">
                <button
                  type="button"
                  onClick={() => {
                    setMediaSubOpen(false);
                    imageInputRef.current?.click();
                  }}
                >
                  <ImageIcon size={15} />
                  <span>Image</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMediaSubOpen(false);
                    setLinkDialogOpen(true);
                  }}
                >
                  <LinkSimple size={15} />
                  <span>Link</span>
                </button>
              </div>
            ) : null}
          </div>

          {onToggleCommentMode ? <span className="karli-wb-dock-sep" /> : null}
          {onToggleCommentMode ? (
            <button
              type="button"
              className="karli-wb-tool-btn"
              data-active={commentMode ? "true" : "false"}
              title="Comment (C)"
              onClick={onToggleCommentMode}
            >
              <CommentGlassIcon size={16} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
