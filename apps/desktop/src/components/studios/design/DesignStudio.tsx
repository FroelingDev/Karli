import * as React from "react";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  ArrowsOutCardinal,
  ChatCircle,
  Check,
  Copy,
  Crosshair,
  Cursor,
  DownloadSimple,
  FlowArrow,
  FrameCorners,
  GridFour,
  HandPalm,
  LockSimple,
  Minus,
  Palette,
  PencilSimple,
  Play,
  Plus,
  SidebarSimple,
  Sparkle,
  Square,
  Sticker,
  TextH,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  ARTBOARD_PRESETS,
  DESIGN_NOTE_COLORS,
  applyDesignOps,
  blankDesignCanvas,
  extractNavLinks,
  nextBoardPlacement,
  parseDesignCanvas,
  slugifyBoardId,
  starterBoardHtml,
  type ArtboardPreset,
  type DesignBoard,
  type DesignBoardCheck,
  type DesignCanvas,
  type DesignCheck,
  type DesignNote,
  type DesignOp,
} from "@karli/design";
import { inferArtifactCategory } from "@karli/artifacts";
import type { Artifact, ArtifactCollaborator } from "@karli/protocol";
import { KarliMark } from "../../KarliMark.js";
import { PillButton, PillMenuItem, PillMenuLabel, StudioTitlePill } from "../StudioTitlePill.js";
import { DesignFocusedView } from "./DesignFocusedView.js";
import { DesignGuidesOverlay } from "./DesignGuidesOverlay.js";
import { DesignInspector } from "./DesignInspector.js";
import { buildArtboardSrcDoc, buildExportArtboardHtml } from "./designFrame.js";

export interface DesignStudioProps {
  artifact: Artifact;
  collaborators: ArtifactCollaborator[];
  artifactsById?: Record<string, Artifact>;
  readOnly?: boolean;
  commentMode?: boolean;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  onToggleCommentMode?: () => void;
  onActivePageChange?: (pageId: string) => void;
  onViewportChange?: (viewport: { x: number; y: number; zoom: number }) => void;
  onPointElementToKarli?: (elementId: string, label: string) => void;
  onCommentOnElement?: (elementId: string, label: string, xPct: number, yPct: number) => void;
  onCursorMove?: (cursor: { x: number; y: number; section?: string }) => void;
}

type DesignTool = "select" | "hand" | "artboard" | "title" | "sticky" | "rect" | "comment";
type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

interface SnapLine {
  axis: "x" | "y";
  pos: number;
  from: number;
  to: number;
}

interface PickedElement {
  boardId: string;
  boardTitle: string;
  tag: string;
  text: string;
  selector: string;
}

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 3;
const ZOOM_STOPS = [15, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300];

const EMPTY_PROMPTS = [
  "Design a crisp SaaS landing page with hero, feature grid, and pricing",
  "Create a 3-screen mobile onboarding prototype linked with clickable buttons",
  "Explore 3 distinct visual directions for an AI workspace dashboard",
  "Design a minimal event poster and matching social square graphic",
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function gridPitch(zoom: number): number {
  let pitch = 40 * zoom;
  while (pitch < 24) pitch *= 2;
  return pitch;
}

function nextZoom(zoom: number, dir: 1 | -1): number {
  const pct = zoom * 100;
  if (dir > 0) {
    const found = ZOOM_STOPS.find((s) => s > pct + 0.5);
    return (found ?? ZOOM_STOPS[ZOOM_STOPS.length - 1]!) / 100;
  }
  const found = [...ZOOM_STOPS].reverse().find((s) => s < pct - 0.5);
  return (found ?? ZOOM_STOPS[0]!) / 100;
}

function describeKarliChanges(changed: string[]): string {
  const added = changed.filter((c) => c.startsWith("board:+")).length;
  const updated = changed.filter((c) => c.startsWith("board:~")).length;
  const deleted = changed.filter((c) => c.startsWith("board:-")).length;
  const parts: string[] = [];
  if (added) parts.push(`added ${added} artboard${added === 1 ? "" : "s"}`);
  if (updated) parts.push(`updated ${updated} artboard${updated === 1 ? "" : "s"}`);
  if (deleted) parts.push(`removed ${deleted} artboard${deleted === 1 ? "" : "s"}`);
  if (changed.some((c) => c.startsWith("meta:tokens"))) parts.push("updated theme tokens");
  if (changed.some((c) => c.startsWith("note:"))) parts.push("updated notes");
  return parts.length > 0 ? `Karli ${parts.join(", ")}` : "Karli updated the design";
}

function downloadFile(filename: string, content: string, mime = "text/html;charset=utf-8"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Native Karli Design Studio: infinite artboard canvas with live sandboxed HTML/CSS artboards,
 * in-place text editing, element inspection, smart alignment guides, layout grids, flow arrows,
 * shared theme tokens, and interactive Focused Play mode — zero Excalidraw dependency.
 */
export function DesignStudio({
  artifact,
  collaborators,
  artifactsById,
  readOnly = false,
  commentMode = false,
  onStateChange,
  onSendToKarli,
  onToggleCommentMode,
  onActivePageChange,
  onViewportChange,
  onPointElementToKarli,
  onCommentOnElement,
  onCursorMove,
}: DesignStudioProps): React.ReactElement {
  const editable = !readOnly;
  const stageRef = React.useRef<HTMLDivElement>(null);

  /* --------------------------------------------------------------- canvas state */
  const initialCanvas = React.useMemo(
    () => parseDesignCanvas(artifact.uiState) ?? blankDesignCanvas(artifact.title),
    [artifact.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [canvas, setCanvas] = React.useState<DesignCanvas>(initialCanvas);
  const canvasRef = React.useRef(canvas);
  canvasRef.current = canvas;

  const [undoStack, setUndoStack] = React.useState<DesignCanvas[]>([]);
  const [redoStack, setRedoStack] = React.useState<DesignCanvas[]>([]);

  const sentRef = React.useRef<string[]>([]);
  const lastRemoteRef = React.useRef<string>(JSON.stringify(initialCanvas));
  const persistTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKarliRevRef = React.useRef<number>(
    typeof (artifact.uiState?.karliDesign as { revision?: number } | undefined)?.revision === "number"
      ? (artifact.uiState?.karliDesign as { revision: number }).revision
      : -1,
  );

  const [karliBanner, setKarliBanner] = React.useState<{
    summary: string;
    before: DesignCanvas;
    revision: number;
  } | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  const flushPersist = React.useCallback(
    (extraUiState?: Record<string, unknown>) => {
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = null;
      const cur = canvasRef.current;
      const serialized = JSON.stringify(cur);
      sentRef.current = [...sentRef.current.slice(-9), serialized];
      lastRemoteRef.current = serialized;
      onStateChange(artifact.id, {
        ...(artifact.uiState ?? {}),
        design: cur,
        ...(extraUiState ?? {}),
      });
    },
    [artifact.id, artifact.uiState, onStateChange],
  );

  React.useEffect(
    () => () => {
      if (persistTimer.current) flushPersist();
    },
    [flushPersist],
  );

  // Sync incoming remote updates (e.g. Karli's `karli_design_update` or teammate edits)
  React.useEffect(() => {
    const incoming = parseDesignCanvas(artifact.uiState);
    if (!incoming) return;
    const serialized = JSON.stringify(incoming);
    if (serialized === lastRemoteRef.current || sentRef.current.includes(serialized)) return;
    const before = canvasRef.current;
    lastRemoteRef.current = serialized;
    canvasRef.current = incoming;
    setCanvas(incoming);

    const kd = artifact.uiState?.karliDesign as
      | { revision?: number; changed?: string[] }
      | undefined;
    if (kd && typeof kd.revision === "number" && kd.revision !== lastKarliRevRef.current) {
      lastKarliRevRef.current = kd.revision;
      setKarliBanner({
        summary: describeKarliChanges(Array.isArray(kd.changed) ? kd.changed : []),
        before,
        revision: kd.revision,
      });
    }
  }, [artifact.uiState]);

  const commitCanvas = React.useCallback(
    (next: DesignCanvas, opts?: { pushUndo?: boolean; now?: boolean }) => {
      if (opts?.pushUndo !== false) {
        setUndoStack((prev) => [...prev.slice(-29), canvasRef.current]);
        setRedoStack([]);
      }
      canvasRef.current = next;
      setCanvas(next);
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => flushPersist(), opts?.now ? 0 : 280);
    },
    [flushPersist],
  );

  const applyOps = React.useCallback(
    (ops: DesignOp[], now = false): boolean => {
      if (!editable) return false;
      const res = applyDesignOps(canvasRef.current, canvasRef.current.revision, ops);
      if (!res.ok) {
        setToast(res.detail);
        return false;
      }
      commitCanvas(res.canvas, { pushUndo: true, now });
      return true;
    },
    [commitCanvas, editable],
  );

  const handleUndo = React.useCallback(() => {
    if (!editable || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1]!;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), canvasRef.current]);
    const restored: DesignCanvas = { ...prev, revision: canvasRef.current.revision + 1 };
    commitCanvas(restored, { pushUndo: false, now: true });
  }, [commitCanvas, editable, undoStack]);

  const handleRedo = React.useCallback(() => {
    if (!editable || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), canvasRef.current]);
    const restored: DesignCanvas = { ...next, revision: canvasRef.current.revision + 1 };
    commitCanvas(restored, { pushUndo: false, now: true });
  }, [commitCanvas, editable, redoStack]);

  /* --------------------------------------------------------------- UI state */
  const [viewport, setViewport] = React.useState<Viewport>({ x: 120, y: 120, zoom: 0.72 });
  const viewportRef = React.useRef(viewport);
  viewportRef.current = viewport;

  const [tool, setTool] = React.useState<DesignTool>("select");
  const [spacePanning, setSpacePanning] = React.useState(false);
  const [selectedBoardId, setSelectedBoardId] = React.useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = React.useState<string | null>(null);
  const [editingBoardId, setEditingBoardId] = React.useState<string | null>(null);
  const [inspectingBoardId, setInspectingBoardId] = React.useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [pickedElement, setPickedElement] = React.useState<PickedElement | null>(null);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [addMenuOpen, setAddMenuOpen] = React.useState(false);
  const [showGuides, setShowGuides] = React.useState(true);
  const [showFlows, setShowFlows] = React.useState(true);
  const [snapLines, setSnapLines] = React.useState<SnapLine[]>([]);
  const [resizingDims, setResizingDims] = React.useState<{ id: string; w: number; h: number } | null>(null);

  // Focused / Play mode state
  const [focusedBoardId, setFocusedBoardId] = React.useState<string | null>(() =>
    initialCanvas.launch.view === "focused" && initialCanvas.boards[initialCanvas.launch.boardId]
      ? initialCanvas.launch.boardId
      : null,
  );
  const [playHistory, setPlayHistory] = React.useState<string[]>([]);

  // Live iframe refs & health check reports
  const iframeMapRef = React.useRef<Map<string, HTMLIFrameElement>>(new Map());
  const boardChecksRef = React.useRef<Record<string, DesignBoardCheck>>({});
  const checkSaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCheckJsonRef = React.useRef<string>("");

  React.useEffect(() => {
    onViewportChange?.(viewport);
  }, [onViewportChange, viewport]);

  React.useEffect(() => {
    onActivePageChange?.(canvas.activePageId);
  }, [canvas.activePageId, onActivePageChange]);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const activeTool: DesignTool = commentMode ? "comment" : spacePanning ? "hand" : tool;

  const pageBoards = React.useMemo(
    () =>
      canvas.order
        .map((id) => canvas.boards[id])
        .filter((b): b is DesignBoard => Boolean(b && b.pageId === canvas.activePageId)),
    [canvas.activePageId, canvas.boards, canvas.order],
  );

  const pageNotes = React.useMemo(
    () => Object.values(canvas.notes).filter((n) => n.pageId === canvas.activePageId),
    [canvas.activePageId, canvas.notes],
  );

  const navLinks = React.useMemo(
    () => extractNavLinks(canvas, canvas.activePageId),
    [canvas],
  );

  const designSystems = React.useMemo(
    () =>
      Object.values(artifactsById ?? {}).filter(
        (a) => a.id !== artifact.id && inferArtifactCategory(a) === "design-system",
      ),
    [artifact.id, artifactsById],
  );

  const selectedBoard = selectedBoardId ? canvas.boards[selectedBoardId] ?? null : null;
  const selectedNote = selectedNoteId ? canvas.notes[selectedNoteId] ?? null : null;

  /* --------------------------------------------------------------- fit & pan helpers */
  const fitAll = React.useCallback(
    (targetBoards?: DesignBoard[]) => {
      const stage = stageRef.current;
      if (!stage) return;
      const boards = targetBoards ?? pageBoards;
      if (boards.length === 0) {
        setViewport({ x: Math.round(stage.clientWidth / 2), y: Math.round(stage.clientHeight / 2), zoom: 1 });
        return;
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const b of boards) {
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y - 36);
        maxX = Math.max(maxX, b.x + b.w);
        maxY = Math.max(maxY, b.y + b.h);
      }
      const padX = 96;
      const padTop = 96;
      const padBottom = 136;
      const availW = Math.max(240, stage.clientWidth - padX * 2);
      const availH = Math.max(200, stage.clientHeight - padTop - padBottom);
      const contentW = Math.max(100, maxX - minX);
      const contentH = Math.max(100, maxY - minY);
      const zoom = clamp(Math.min(1, availW / contentW, availH / contentH), MIN_ZOOM, 1.25);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setViewport({
        zoom,
        x: Math.round(stage.clientWidth / 2 - cx * zoom),
        y: Math.round((stage.clientHeight - 36) / 2 - cy * zoom),
      });
    },
    [pageBoards],
  );

  // Auto-fit once on first mount when boards exist
  const didAutoFitRef = React.useRef(false);
  React.useEffect(() => {
    if (didAutoFitRef.current) return;
    if (pageBoards.length > 0 && stageRef.current) {
      didAutoFitRef.current = true;
      requestAnimationFrame(() => fitAll(pageBoards));
    }
  }, [fitAll, pageBoards]);

  const zoomAroundCenter = React.useCallback((nextZ: number) => {
    const stage = stageRef.current;
    const clamped = clamp(nextZ, MIN_ZOOM, MAX_ZOOM);
    if (!stage) {
      setViewport((v) => ({ ...v, zoom: clamped }));
      return;
    }
    const cx = stage.clientWidth / 2;
    const cy = stage.clientHeight / 2;
    setViewport((v) => {
      const wx = (cx - v.x) / v.zoom;
      const wy = (cy - v.y) / v.zoom;
      return { zoom: clamped, x: cx - wx * clamped, y: cy - wy * clamped };
    });
  }, []);

  /* --------------------------------------------------------------- iframe bridge messages */
  const scheduleCheckPersist = React.useCallback(() => {
    if (checkSaveTimerRef.current) clearTimeout(checkSaveTimerRef.current);
    checkSaveTimerRef.current = setTimeout(() => {
      const check: DesignCheck = {
        revision: canvasRef.current.revision,
        at: Date.now(),
        mode: focusedBoardId ? "focused" : "canvas",
        activePageId: canvasRef.current.activePageId,
        selectedBoardIds: selectedBoardId ? [selectedBoardId] : [],
        selectedElement: pickedElement
          ? {
              boardId: pickedElement.boardId,
              tag: pickedElement.tag,
              text: pickedElement.text,
              selector: pickedElement.selector,
            }
          : null,
        boards: { ...boardChecksRef.current },
      };
      const signature = JSON.stringify({ ...check, at: 0 });
      if (signature === lastCheckJsonRef.current) return;
      lastCheckJsonRef.current = signature;
      onStateChange(artifact.id, {
        ...(artifact.uiState ?? {}),
        design: canvasRef.current,
        designCheck: check,
      });
    }, 500);
  }, [artifact.id, artifact.uiState, focusedBoardId, onStateChange, pickedElement, selectedBoardId]);

  React.useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.__karliDesign !== 1 || typeof d.boardId !== "string") return;
      const board = canvasRef.current.boards[d.boardId];
      if (!board) return;

      if (d.type === "report") {
        boardChecksRef.current[d.boardId] = {
          boardId: d.boardId,
          title: board.title,
          status: d.status === "error" ? "error" : "ok",
          errors: Array.isArray(d.errors) ? d.errors.map(String) : [],
          overflowX: Boolean(d.overflowX),
          overflowY: Boolean(d.overflowY),
          navTargets: Array.isArray(d.navTargets) ? d.navTargets.map(String) : [],
          textPreview: typeof d.textPreview === "string" ? d.textPreview : undefined,
        };
        scheduleCheckPersist();
      } else if (d.type === "htmlChanged" && typeof d.html === "string" && editable) {
        if (d.html === board.html) return;
        const res = applyDesignOps(canvasRef.current, canvasRef.current.revision, [
          { op: "update_board", id: d.boardId, html: d.html },
        ]);
        if (res.ok) {
          commitCanvas(res.canvas, { pushUndo: false });
        }
      } else if (d.type === "elementPicked") {
        setPickedElement({
          boardId: d.boardId,
          boardTitle: board.title,
          tag: String(d.tag ?? "element"),
          text: String(d.text ?? ""),
          selector: String(d.selector ?? ""),
        });
        scheduleCheckPersist();
      } else if (d.type === "escape") {
        setEditingBoardId(null);
        setInspectingBoardId(null);
        setPickedElement(null);
      } else if (d.type === "nav" && typeof d.target === "string") {
        if (canvasRef.current.boards[d.target]) {
          setSelectedBoardId(d.target);
          fitAll([canvasRef.current.boards[d.target]!]);
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [commitCanvas, editable, fitAll, scheduleCheckPersist]);

  // Push edit/inspect mode transitions into live artboard iframes
  React.useEffect(() => {
    for (const [id, iframe] of iframeMapRef.current.entries()) {
      const mode =
        editingBoardId === id ? "edit" : inspectingBoardId === id ? "inspect" : "view";
      try {
        iframe.contentWindow?.postMessage({ __karliDesign: 1, type: "setMode", mode }, "*");
      } catch {
        /* ignore detached iframe */
      }
    }
  }, [editingBoardId, inspectingBoardId]);

  /* --------------------------------------------------------------- keyboard shortcuts */
  React.useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (focusedBoardId) return;
      if (e.code === "Space" && !isTypingTarget(e.target) && !editingBoardId) {
        e.preventDefault();
        setSpacePanning(true);
        return;
      }
      if (e.key === "Escape") {
        setEditingBoardId(null);
        setInspectingBoardId(null);
        setEditingNoteId(null);
        setPickedElement(null);
        setAddMenuOpen(false);
        if (commentMode) onToggleCommentMode?.();
        else setTool("select");
        return;
      }
      if (isTypingTarget(e.target) || editingBoardId || editingNoteId) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key === "0") {
        e.preventDefault();
        zoomAroundCenter(1);
        return;
      }
      if ((mod && e.key === "1") || (e.shiftKey && e.key === "!")) {
        e.preventDefault();
        fitAll();
        return;
      }
      if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomAroundCenter(nextZoom(viewportRef.current.zoom, 1));
        return;
      }
      if (mod && e.key === "-") {
        e.preventDefault();
        zoomAroundCenter(nextZoom(viewportRef.current.zoom, -1));
        return;
      }
      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "v") {
          setTool("select");
          if (commentMode) onToggleCommentMode?.();
        } else if (k === "h") {
          setTool("hand");
          if (commentMode) onToggleCommentMode?.();
        } else if (k === "a") {
          setAddMenuOpen((o) => !o);
        } else if (k === "t") {
          setTool("title");
        } else if (k === "s") {
          setTool("sticky");
        } else if (k === "r") {
          setTool("rect");
        } else if (k === "c" && onToggleCommentMode) {
          onToggleCommentMode();
        } else if ((e.key === "Backspace" || e.key === "Delete") && editable) {
          if (selectedBoardId && !canvasRef.current.boards[selectedBoardId]?.locked) {
            e.preventDefault();
            applyOps([{ op: "delete_board", id: selectedBoardId }], true);
            setSelectedBoardId(null);
          } else if (selectedNoteId && !canvasRef.current.notes[selectedNoteId]?.locked) {
            e.preventDefault();
            applyOps([{ op: "delete_note", id: selectedNoteId }], true);
            setSelectedNoteId(null);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePanning(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    applyOps,
    commentMode,
    editable,
    editingBoardId,
    editingNoteId,
    fitAll,
    focusedBoardId,
    handleRedo,
    handleUndo,
    onToggleCommentMode,
    selectedBoardId,
    selectedNoteId,
    zoomAroundCenter,
  ]);

  /* --------------------------------------------------------------- wheel pan & pinch zoom */
  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = stage.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.008);
        setViewport((v) => {
          const nextZ = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
          const wx = (mx - v.x) / v.zoom;
          const wy = (my - v.y) / v.zoom;
          return { zoom: nextZ, x: mx - wx * nextZ, y: my - wy * nextZ };
        });
      } else {
        setViewport((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  /* --------------------------------------------------------------- artboard & note creation */
  const addArtboardFromPreset = React.useCallback(
    (preset: ArtboardPreset, customPos?: { x: number; y: number }) => {
      if (!editable) return;
      const existingCount = Object.keys(canvasRef.current.boards).length;
      const title = existingCount === 0 ? preset.label : `${preset.label} ${existingCount + 1}`;
      const id = slugifyBoardId(title, Object.keys(canvasRef.current.boards));
      const pos =
        customPos ?? nextBoardPlacement(canvasRef.current, canvasRef.current.activePageId, preset.w, preset.h);
      const ok = applyOps(
        [
          {
            op: "set_board",
            id,
            title,
            pageId: canvasRef.current.activePageId,
            x: pos.x,
            y: pos.y,
            w: preset.w,
            h: preset.h,
            radius: preset.radius,
            expand: preset.expand,
            html: starterBoardHtml(preset.id, title),
          },
        ],
        true,
      );
      if (ok) {
        setSelectedBoardId(id);
        setSelectedNoteId(null);
        setAddMenuOpen(false);
        setTool("select");
        const created = canvasRef.current.boards[id];
        if (created) requestAnimationFrame(() => fitAll([created]));
      }
    },
    [applyOps, editable, fitAll],
  );

  const duplicateBoard = React.useCallback(
    (board: DesignBoard) => {
      if (!editable) return;
      const id = slugifyBoardId(`${board.title}-copy`, Object.keys(canvasRef.current.boards));
      const ok = applyOps(
        [
          {
            op: "set_board",
            id,
            title: `${board.title} copy`,
            pageId: board.pageId,
            x: board.x + board.w + 80,
            y: board.y,
            w: board.w,
            h: board.h,
            html: board.html,
            css: board.css,
            radius: board.radius,
            background: board.background,
            expand: board.expand,
            isInteractive: board.isInteractive,
            guides: board.guides,
          },
        ],
        true,
      );
      if (ok) setSelectedBoardId(id);
    },
    [applyOps, editable],
  );

  const exportBoard = React.useCallback((board: DesignBoard) => {
    const html = buildExportArtboardHtml(board, canvasRef.current.tokens, canvasRef.current.sharedCss);
    const filename = `${board.title.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || board.id}.html`;
    downloadFile(filename, html);
    setToast(`Exported ${filename}`);
  }, []);

  /* --------------------------------------------------------------- stage pointer interactions */
  const clientToWorld = React.useCallback((clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    const v = viewportRef.current;
    return {
      x: (clientX - rect.left - v.x) / v.zoom,
      y: (clientY - rect.top - v.y) / v.zoom,
    };
  }, []);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || activeTool === "hand") {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const startV = viewportRef.current;
      const onMove = (ev: PointerEvent) => {
        setViewport({
          ...startV,
          x: startV.x + (ev.clientX - startX),
          y: startV.y + (ev.clientY - startY),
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

    if (e.button !== 0) return;
    const world = clientToWorld(e.clientX, e.clientY);

    if (activeTool === "comment" && onCommentOnElement && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      onCommentOnElement(
        `canvas-${Math.round(world.x)}-${Math.round(world.y)}`,
        "Canvas point",
        ((e.clientX - rect.left) / rect.width) * 100,
        ((e.clientY - rect.top) / rect.height) * 100,
      );
      return;
    }

    if ((activeTool === "title" || activeTool === "sticky" || activeTool === "rect") && editable) {
      const id = slugifyBoardId(
        `${activeTool}-${Object.keys(canvasRef.current.notes).length + 1}`,
        Object.keys(canvasRef.current.notes),
      );
      const isTitle = activeTool === "title";
      const isSticky = activeTool === "sticky";
      const w = isTitle ? 480 : isSticky ? 210 : 280;
      const h = isTitle ? 64 : isSticky ? 190 : 180;
      applyOps(
        [
          {
            op: "set_note",
            id,
            pageId: canvasRef.current.activePageId,
            kind: activeTool,
            x: Math.round(world.x - w / 2),
            y: Math.round(world.y - h / 2),
            w,
            h,
            text: isTitle ? "Section Title" : isSticky ? "Design note…" : "",
            color: isSticky ? DESIGN_NOTE_COLORS[0].bg : undefined,
          },
        ],
        true,
      );
      setSelectedNoteId(id);
      setSelectedBoardId(null);
      if (isTitle || isSticky) setEditingNoteId(id);
      setTool("select");
      return;
    }

    // Clicked empty canvas: clear selection
    setSelectedBoardId(null);
    setSelectedNoteId(null);
    setEditingBoardId(null);
    setInspectingBoardId(null);
    setEditingNoteId(null);
    setPickedElement(null);
    setAddMenuOpen(false);
  };

  /* --------------------------------------------------------------- board drag + smart snap */
  const startBoardDrag = (e: React.PointerEvent, board: DesignBoard) => {
    if (e.button !== 0 || activeTool === "hand") return;
    e.stopPropagation();

    if (activeTool === "comment" && onCommentOnElement && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      onCommentOnElement(
        board.id,
        board.title,
        ((e.clientX - rect.left) / rect.width) * 100,
        ((e.clientY - rect.top) / rect.height) * 100,
      );
      return;
    }

    setSelectedBoardId(board.id);
    setSelectedNoteId(null);
    if (editingBoardId && editingBoardId !== board.id) setEditingBoardId(null);
    if (inspectingBoardId && inspectingBoardId !== board.id) setInspectingBoardId(null);

    if (!editable || board.locked) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = board.x;
    const origY = board.y;
    const siblings = pageBoards.filter((b) => b.id !== board.id);
    let moved = false;
    let finalX = origX;
    let finalY = origY;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / viewportRef.current.zoom;
      const dy = (ev.clientY - startClientY) / viewportRef.current.zoom;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;

      let nx = Math.round(origX + dx);
      let ny = Math.round(origY + dy);
      const thresh = 10 / viewportRef.current.zoom;
      const lines: SnapLine[] = [];

      // Snap X edges & center to sibling artboards
      for (const s of siblings) {
        const sTargetsX = [
          { val: s.x, myOffset: 0 },
          { val: s.x + s.w, myOffset: board.w },
          { val: s.x + s.w + 80, myOffset: 0 },
          { val: s.x - 80, myOffset: board.w },
          { val: s.x + s.w / 2, myOffset: board.w / 2 },
        ];
        for (const t of sTargetsX) {
          if (Math.abs(nx + t.myOffset - t.val) <= thresh) {
            nx = Math.round(t.val - t.myOffset);
            lines.push({
              axis: "x",
              pos: t.val,
              from: Math.min(ny, s.y) - 40,
              to: Math.max(ny + board.h, s.y + s.h) + 40,
            });
            break;
          }
        }
        const sTargetsY = [
          { val: s.y, myOffset: 0 },
          { val: s.y + s.h, myOffset: board.h },
          { val: s.y + s.h / 2, myOffset: board.h / 2 },
        ];
        for (const t of sTargetsY) {
          if (Math.abs(ny + t.myOffset - t.val) <= thresh) {
            ny = Math.round(t.val - t.myOffset);
            lines.push({
              axis: "y",
              pos: t.val,
              from: Math.min(nx, s.x) - 40,
              to: Math.max(nx + board.w, s.x + s.w) + 40,
            });
            break;
          }
        }
      }

      finalX = nx;
      finalY = ny;
      setSnapLines(lines);
      const cur = canvasRef.current;
      const updatedBoard = { ...cur.boards[board.id]!, x: nx, y: ny };
      const preview = { ...cur, boards: { ...cur.boards, [board.id]: updatedBoard } };
      canvasRef.current = preview;
      setCanvas(preview);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setSnapLines([]);
      if (moved && (finalX !== origX || finalY !== origY)) {
        const cur = canvasRef.current;
        const bumped: DesignCanvas = {
          ...cur,
          revision: cur.revision + 1,
          boards: { ...cur.boards, [board.id]: { ...cur.boards[board.id]!, x: finalX, y: finalY } },
        };
        commitCanvas(bumped, { pushUndo: true, now: true });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  /* --------------------------------------------------------------- board resize */
  const startBoardResize = (e: React.PointerEvent, board: DesignBoard, handle: ResizeHandle) => {
    if (!editable || board.locked || e.button !== 0) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: board.x, y: board.y, w: board.w, h: board.h };
    let nextRect = { ...orig };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / viewportRef.current.zoom;
      const dy = (ev.clientY - startY) / viewportRef.current.zoom;
      let { x, y, w, h } = orig;
      if (handle.includes("e")) w = clamp(Math.round(orig.w + dx), 160, 4000);
      if (handle.includes("s")) h = clamp(Math.round(orig.h + dy), 120, 6000);
      if (handle.includes("w")) {
        const nw = clamp(Math.round(orig.w - dx), 160, 4000);
        x = orig.x + (orig.w - nw);
        w = nw;
      }
      if (handle.includes("n")) {
        const nh = clamp(Math.round(orig.h - dy), 120, 6000);
        y = orig.y + (orig.h - nh);
        h = nh;
      }
      nextRect = { x, y, w, h };
      setResizingDims({ id: board.id, w, h });
      const cur = canvasRef.current;
      const preview = { ...cur, boards: { ...cur.boards, [board.id]: { ...cur.boards[board.id]!, ...nextRect } } };
      canvasRef.current = preview;
      setCanvas(preview);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizingDims(null);
      if (
        nextRect.x !== orig.x ||
        nextRect.y !== orig.y ||
        nextRect.w !== orig.w ||
        nextRect.h !== orig.h
      ) {
        const cur = canvasRef.current;
        commitCanvas(
          {
            ...cur,
            revision: cur.revision + 1,
            boards: { ...cur.boards, [board.id]: { ...cur.boards[board.id]!, ...nextRect } },
          },
          { pushUndo: true, now: true },
        );
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  /* --------------------------------------------------------------- note drag */
  const startNoteDrag = (e: React.PointerEvent, note: DesignNote) => {
    if (e.button !== 0 || activeTool === "hand") return;
    e.stopPropagation();
    setSelectedNoteId(note.id);
    setSelectedBoardId(null);
    if (!editable || note.locked) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = note.x;
    const origY = note.y;
    let moved = false;
    let fx = origX;
    let fy = origY;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / viewportRef.current.zoom;
      const dy = (ev.clientY - startY) / viewportRef.current.zoom;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      fx = Math.round(origX + dx);
      fy = Math.round(origY + dy);
      const cur = canvasRef.current;
      const preview = { ...cur, notes: { ...cur.notes, [note.id]: { ...cur.notes[note.id]!, x: fx, y: fy } } };
      canvasRef.current = preview;
      setCanvas(preview);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        const cur = canvasRef.current;
        commitCanvas(
          {
            ...cur,
            revision: cur.revision + 1,
            notes: { ...cur.notes, [note.id]: { ...cur.notes[note.id]!, x: fx, y: fy } },
          },
          { pushUndo: true, now: true },
        );
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  /* --------------------------------------------------------------- play mode */
  const openPlay = (boardId?: string) => {
    const target = boardId ?? selectedBoardId ?? pageBoards[0]?.id ?? null;
    if (!target) {
      setToast("Add an artboard first to play a prototype.");
      return;
    }
    setPlayHistory([]);
    setFocusedBoardId(target);
  };

  const focusedBoard = focusedBoardId ? canvas.boards[focusedBoardId] ?? null : null;

  /* --------------------------------------------------------------- grid style */
  const pitch = gridPitch(viewport.zoom);
  const stageBgStyle: React.CSSProperties = {
    backgroundSize: `${pitch}px ${pitch}px`,
    backgroundPosition: `${viewport.x}px ${viewport.y}px`,
  };

  const activePage = canvas.pages.find((p) => p.id === canvas.activePageId) ?? canvas.pages[0]!;
  const pctZoom = Math.round(viewport.zoom * 100);

  return (
    <div className="karli-native-studio kd-studio" data-tool={activeTool}>
      {/* Unified floating top-center title pill */}
      <StudioTitlePill
        icon={<Palette size={16} weight="duotone" color="#7c5cd6" />}
        title={canvas.title || artifact.title || "Design"}
        meta={
          canvas.pages.length > 1
            ? `${activePage.name} · ${pageBoards.length}`
            : pageBoards.length > 0
              ? `${pageBoards.length} artboard${pageBoards.length === 1 ? "" : "s"}`
              : undefined
        }
        menu={(close) => (
          <>
            <PillMenuLabel>Pages</PillMenuLabel>
            {canvas.pages.map((p) => (
              <PillMenuItem
                key={p.id}
                checked={p.id === canvas.activePageId}
                icon={p.id === canvas.activePageId ? <Check size={13} weight="bold" /> : undefined}
                onSelect={() => {
                  applyOps([{ op: "set_meta", activePageId: p.id }], true);
                  close();
                }}
              >
                {p.name}
              </PillMenuItem>
            ))}
            {editable ? (
              <PillMenuItem
                icon={<Plus size={13} />}
                onSelect={() => {
                  applyOps([{ op: "add_page", name: `Page ${canvas.pages.length + 1}`, activate: true }], true);
                  close();
                }}
              >
                New page
              </PillMenuItem>
            ) : null}

            <PillMenuLabel>View</PillMenuLabel>
            <PillMenuItem
              icon={<ArrowsOutCardinal size={14} />}
              onSelect={() => {
                fitAll();
                close();
              }}
            >
              Fit all artboards
            </PillMenuItem>
            <PillMenuItem
              icon={<GridFour size={14} />}
              checked={showGuides}
              onSelect={() => {
                setShowGuides((g) => !g);
                close();
              }}
            >
              {showGuides ? "Hide layout guides" : "Show layout guides"}
            </PillMenuItem>
            <PillMenuItem
              icon={<FlowArrow size={14} />}
              checked={showFlows}
              onSelect={() => {
                setShowFlows((f) => !f);
                close();
              }}
            >
              {showFlows ? "Hide prototype flows" : "Show prototype flows"}
            </PillMenuItem>

            <PillMenuLabel>Actions</PillMenuLabel>
            {selectedBoard ? (
              <PillMenuItem
                icon={<DownloadSimple size={14} />}
                onSelect={() => {
                  exportBoard(selectedBoard);
                  close();
                }}
              >
                Export “{selectedBoard.title}” HTML
              </PillMenuItem>
            ) : null}
            <PillMenuItem
              icon={<Sparkle size={14} />}
              onSelect={() => {
                onSendToKarli(
                  `Inspect the "${canvas.title}" design canvas with karli_design_read and add a fresh visual exploration artboard beside the current layout.`,
                );
                close();
              }}
            >
              Ask Karli for a new direction
            </PillMenuItem>
          </>
        )}
        trailing={
          <div className="kd-pill-actions">
            <div className="kd-add-wrap">
              <PillButton
                label="Add artboard"
                title="Add artboard (A)"
                active={addMenuOpen}
                disabled={!editable}
                onClick={() => setAddMenuOpen((o) => !o)}
              >
                <FrameCorners size={16} />
              </PillButton>
              {addMenuOpen ? (
                <>
                  <div className="karli-pill-scrim" onClick={() => setAddMenuOpen(false)} />
                  <div className="kd-preset-menu" role="menu">
                    <p className="karli-pill-menu-label">Add artboard</p>
                    {ARTBOARD_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        role="menuitem"
                        className="kd-preset-item"
                        onClick={() => addArtboardFromPreset(preset)}
                      >
                        <span className="kd-preset-label">{preset.label}</span>
                        <span className="kd-preset-hint">{preset.hint}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
            <PillButton
              label="Play prototype"
              title="Play interactive preview"
              disabled={pageBoards.length === 0}
              onClick={() => openPlay()}
            >
              <Play size={15} weight="fill" />
            </PillButton>
            <PillButton
              label="Inspector"
              title="Toggle inspector panel"
              active={inspectorOpen}
              onClick={() => setInspectorOpen((o) => !o)}
            >
              <SidebarSimple size={16} />
            </PillButton>
          </div>
        }
      />

      {/* Infinite pan/zoom canvas stage */}
      <div
        ref={stageRef}
        className="kd-stage"
        style={stageBgStyle}
        onPointerDown={handleStagePointerDown}
        onPointerMove={(e) => {
          if (!onCursorMove || !stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          onCursorMove({
            x: (e.clientX - rect.left) / Math.max(1, rect.width),
            y: (e.clientY - rect.top) / Math.max(1, rect.height),
            section: activePage.id,
          });
        }}
      >
        {/* World space */}
        <div
          className="kd-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          {/* SVG prototype flow arrows + smart alignment snap lines */}
          <svg className="kd-svg-layer" aria-hidden="true">
            <defs>
              <marker id="kd-arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--karli-brand, #0e9f84)" />
              </marker>
            </defs>

            {showFlows
              ? navLinks.map((link) => {
                  const from = canvas.boards[link.fromBoardId];
                  const to = canvas.boards[link.toBoardId];
                  if (!from || !to) return null;
                  const goingRight = to.x + to.w / 2 >= from.x + from.w / 2;
                  const x1 = goingRight ? from.x + from.w : from.x;
                  const y1 = from.y + from.h * 0.45;
                  const x2 = goingRight ? to.x : to.x + to.w;
                  const y2 = to.y + to.h * 0.45;
                  const dist = Math.max(60, Math.abs(x2 - x1) * 0.45);
                  const cx1 = goingRight ? x1 + dist : x1 - dist;
                  const cx2 = goingRight ? x2 - dist : x2 + dist;
                  return (
                    <g key={`${link.fromBoardId}->${link.toBoardId}`}>
                      <path
                        d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke="var(--karli-brand, #0e9f84)"
                        strokeWidth={2 / viewport.zoom}
                        strokeDasharray={`${6 / viewport.zoom} ${4 / viewport.zoom}`}
                        markerEnd="url(#kd-arrow-head)"
                        opacity={0.75}
                      />
                    </g>
                  );
                })
              : null}

            {snapLines.map((line, i) =>
              line.axis === "x" ? (
                <line
                  key={i}
                  x1={line.pos}
                  y1={line.from}
                  x2={line.pos}
                  y2={line.to}
                  stroke="#0e9f84"
                  strokeWidth={1.5 / viewport.zoom}
                  strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                />
              ) : (
                <line
                  key={i}
                  x1={line.from}
                  y1={line.pos}
                  x2={line.to}
                  y2={line.pos}
                  stroke="#0e9f84"
                  strokeWidth={1.5 / viewport.zoom}
                  strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                />
              ),
            )}
          </svg>

          {/* Canvas notes, section titles & annotation shapes */}
          {pageNotes.map((note) => {
            const isSelected = selectedNoteId === note.id;
            const isEditing = editingNoteId === note.id;
            return (
              <div
                key={note.id}
                className={`kd-note kd-note-${note.kind}`}
                data-selected={isSelected || undefined}
                style={{
                  left: `${note.x}px`,
                  top: `${note.y}px`,
                  width: `${note.w}px`,
                  minHeight: `${note.h}px`,
                  background:
                    note.kind === "sticky"
                      ? note.color || DESIGN_NOTE_COLORS[0].bg
                      : note.kind === "rect" || note.kind === "oval"
                        ? note.color || "transparent"
                        : "transparent",
                  borderColor: note.strokeColor || undefined,
                  borderRadius: note.kind === "oval" ? "9999px" : undefined,
                  fontSize: note.fontSize ? `${note.fontSize}px` : undefined,
                  fontWeight: note.bold ? 700 : undefined,
                  fontStyle: note.italic ? "italic" : undefined,
                }}
                onPointerDown={(e) => startNoteDrag(e, note)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (editable) setEditingNoteId(note.id);
                }}
              >
                {isEditing ? (
                  <textarea
                    autoFocus
                    className="kd-note-editor"
                    value={note.text ?? ""}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      applyOps([{ op: "update_note", id: note.id, text: e.target.value }])
                    }
                    onBlur={() => setEditingNoteId(null)}
                  />
                ) : (
                  <div className="kd-note-text">{note.text || (note.kind === "title" ? "Section Title" : "")}</div>
                )}
              </div>
            );
          })}

          {/* Live Artboards */}
          {pageBoards.map((board) => {
            const isSelected = selectedBoardId === board.id;
            const isEditing = editingBoardId === board.id;
            const isInspecting = inspectingBoardId === board.id;
            const isInteractiveActive = isEditing || isInspecting;
            const radius = board.radius ?? 12;
            const invScale = 1 / Math.max(0.25, viewport.zoom);
            const boardErr = boardChecksRef.current[board.id]?.status === "error";

            return (
              <div
                key={board.id}
                className="kd-board-wrap"
                data-selected={isSelected || undefined}
                data-editing={isEditing || undefined}
                data-inspecting={isInspecting || undefined}
                style={{
                  left: `${board.x}px`,
                  top: `${board.y}px`,
                  width: `${board.w}px`,
                  height: `${board.h}px`,
                }}
                onPointerDown={(e) => startBoardDrag(e, board)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!editable) return;
                  setSelectedBoardId(board.id);
                  setInspectingBoardId(null);
                  setEditingBoardId(board.id);
                }}
              >
                {/* Floating artboard name strip (counter-scaled so labels stay legible at any zoom) */}
                <div
                  className="kd-board-label-bar"
                  style={{
                    transform: `scale(${invScale})`,
                    transformOrigin: "bottom left",
                  }}
                  onPointerDown={(e) => startBoardDrag(e, board)}
                >
                  <span className="kd-board-title">{board.title}</span>
                  <span className="kd-board-dims">
                    {board.w}×{board.h}
                  </span>
                  {board.isInteractive ? (
                    <span className="kd-board-badge-interactive" title="Interactive prototype artboard">
                      Interactive
                    </span>
                  ) : null}
                  {board.locked ? <LockSimple size={12} className="kd-board-lock" /> : null}
                  {boardErr ? <span className="kd-board-badge-err">Error</span> : null}

                  <div className="kd-board-quick" onPointerDown={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      title="Play artboard"
                      onClick={() => openPlay(board.id)}
                    >
                      <Play size={12} weight="fill" />
                    </button>
                    {editable ? (
                      <button
                        type="button"
                        title={isEditing ? "Done editing text (Esc)" : "Edit text in place"}
                        data-on={isEditing || undefined}
                        onClick={() => {
                          setSelectedBoardId(board.id);
                          setInspectingBoardId(null);
                          setEditingBoardId(isEditing ? null : board.id);
                        }}
                      >
                        <PencilSimple size={12} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title={isInspecting ? "Stop picking element" : "Point at element for Karli"}
                      data-on={isInspecting || undefined}
                      onClick={() => {
                        setSelectedBoardId(board.id);
                        setEditingBoardId(null);
                        setInspectingBoardId(isInspecting ? null : board.id);
                      }}
                    >
                      <Crosshair size={12} />
                    </button>
                    {editable ? (
                      <button
                        type="button"
                        title="Duplicate artboard"
                        onClick={() => duplicateBoard(board)}
                      >
                        <Copy size={12} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title="Ask Karli about this artboard"
                      onClick={() => {
                        if (onPointElementToKarli) {
                          onPointElementToKarli(board.id, `Artboard "${board.title}"`);
                        } else {
                          onSendToKarli(`On artboard "${board.title}" (${board.id}): `);
                        }
                      }}
                    >
                      <Sparkle size={12} weight="fill" />
                    </button>
                  </div>
                </div>

                {/* Artboard frame surface */}
                <div
                  className="kd-board-surface"
                  style={{
                    borderRadius: `${radius}px`,
                    background: board.background || canvas.tokens.bg,
                  }}
                >
                  <ArtboardIframe
                    board={board}
                    tokens={canvas.tokens}
                    sharedCss={canvas.sharedCss}
                    interactive={isInteractiveActive}
                    mode={isEditing ? "edit" : isInspecting ? "inspect" : "view"}
                    registerIframe={(el) => {
                      if (el) iframeMapRef.current.set(board.id, el);
                      else iframeMapRef.current.delete(board.id);
                    }}
                  />

                  <DesignGuidesOverlay guides={board.guides} visible={showGuides} />

                  {/* Pointer shield so canvas drag/zoom never gets trapped inside iframes */}
                  {!isInteractiveActive ? <div className="kd-board-shield" /> : null}
                </div>

                {/* Selection ring & 8 resize handles */}
                {isSelected && editable && !board.locked && !isInteractiveActive ? (
                  <>
                    {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as ResizeHandle[]).map((h) => (
                      <div
                        key={h}
                        className={`kd-handle kd-handle-${h}`}
                        style={{ transform: `translate(-50%, -50%) scale(${invScale})` }}
                        onPointerDown={(e) => startBoardResize(e, board, h)}
                      />
                    ))}
                  </>
                ) : null}

                {resizingDims?.id === board.id ? (
                  <div
                    className="kd-size-readout"
                    style={{ transform: `translateX(-50%) scale(${invScale})` }}
                  >
                    {resizingDims.w} × {resizingDims.h}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Empty canvas starter state */}
        {pageBoards.length === 0 && pageNotes.length === 0 ? (
          <div className="kd-empty-stage" onPointerDown={(e) => e.stopPropagation()}>
            <div className="kd-empty-card">
              <div className="kd-empty-icon">
                <Palette size={24} weight="duotone" color="#7c5cd6" />
              </div>
              <h2>Design on a live artboard canvas</h2>
              <p>
                Ask Karli to create landing pages, app screens, or multi-screen clickable prototypes — or drop a starter artboard below.
              </p>
              <div className="kd-empty-presets">
                {ARTBOARD_PRESETS.slice(0, 4).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="kd-empty-preset-btn"
                    disabled={!editable}
                    onClick={() => addArtboardFromPreset(preset)}
                  >
                    <FrameCorners size={14} />
                    <span>{preset.label}</span>
                    <small>{preset.hint}</small>
                  </button>
                ))}
              </div>
              <div className="kd-empty-prompts">
                {EMPTY_PROMPTS.map((prompt, i) => (
                  <button
                    key={i}
                    type="button"
                    className="kd-empty-prompt-chip"
                    onClick={() => onSendToKarli(prompt)}
                  >
                    <Sparkle size={12} weight="fill" />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Teammate cursors */}
        {collaborators
          .filter((c) => c.cursor)
          .map((c) => (
            <div
              key={c.id}
              className="kd-remote-cursor"
              style={{
                left: `${(c.cursor!.x || 0) * 100}%`,
                top: `${(c.cursor!.y || 0) * 100}%`,
                ["--cursor-color" as string]: c.color,
              }}
            >
              <span className="kd-remote-cursor-label">{c.name}</span>
            </div>
          ))}
      </div>

      {/* Mode banner when Editing Text or Inspecting Elements */}
      {editingBoardId || inspectingBoardId ? (
        <div className="kd-mode-pill">
          {editingBoardId ? (
            <>
              <PencilSimple size={14} />
              <span>Editing text on “{canvas.boards[editingBoardId]?.title}” — click text to edit</span>
              <button type="button" onClick={() => setEditingBoardId(null)}>
                Done (Esc)
              </button>
            </>
          ) : (
            <>
              <Crosshair size={14} />
              <span>
                {pickedElement
                  ? `Selected <${pickedElement.tag}>${pickedElement.text ? ` “${pickedElement.text.slice(0, 32)}”` : ""}`
                  : `Click any element on “${canvas.boards[inspectingBoardId!]?.title}”`}
              </span>
              {pickedElement ? (
                <button
                  type="button"
                  className="kd-mode-pill-primary"
                  onClick={() => {
                    const desc = `<${pickedElement.tag}> (${pickedElement.selector})${pickedElement.text ? ` "${pickedElement.text}"` : ""} on artboard "${pickedElement.boardTitle}"`;
                    if (onPointElementToKarli) {
                      onPointElementToKarli(`${pickedElement.boardId}:${pickedElement.selector}`, desc);
                    } else {
                      onSendToKarli(`Update ${desc}: `);
                    }
                    setInspectingBoardId(null);
                    setPickedElement(null);
                  }}
                >
                  <Sparkle size={12} weight="fill" />
                  <span>Ask Karli</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setInspectingBoardId(null);
                  setPickedElement(null);
                }}
              >
                Done
              </button>
            </>
          )}
        </div>
      ) : null}

      {/* Karli Change Card + Undo */}
      {karliBanner ? (
        <div className="kd-karli-banner" role="status">
          <KarliMark size={16} />
          <span>{karliBanner.summary}</span>
          {editable ? (
            <button
              type="button"
              className="kd-banner-undo"
              onClick={() => {
                commitCanvas(
                  { ...karliBanner.before, revision: canvasRef.current.revision + 1 },
                  { pushUndo: false, now: true },
                );
                setKarliBanner(null);
              }}
            >
              Undo
            </button>
          ) : null}
          <button
            type="button"
            className="kd-banner-close"
            aria-label="Dismiss"
            onClick={() => setKarliBanner(null)}
          >
            <X size={12} weight="bold" />
          </button>
        </div>
      ) : null}

      {toast ? (
        <div className="kd-toast" role="status">
          {toast}
        </div>
      ) : null}

      {/* Floating Right Inspector Card */}
      {inspectorOpen ? (
        <DesignInspector
          canvas={canvas}
          selectedBoard={selectedBoard}
          selectedNote={selectedNote}
          editable={editable}
          designSystems={designSystems}
          onApply={applyOps}
          onSelectBoard={(boardId, shouldFocus) => {
            setSelectedBoardId(boardId);
            setSelectedNoteId(null);
            if (shouldFocus && canvas.boards[boardId]) {
              fitAll([canvas.boards[boardId]!]);
            }
          }}
          onPlayBoard={openPlay}
          onDuplicateBoard={duplicateBoard}
          onExportBoard={exportBoard}
          onSendToKarli={onSendToKarli}
          onClose={() => setInspectorOpen(false)}
        />
      ) : null}

      {/* Bottom-left floating canvas toolbar (sits cleanly clear of the centered Message Karli dock) */}
      <div className="kd-toolbar" role="toolbar" aria-label="Design tools">
        <button
          type="button"
          title="Select (V)"
          data-on={activeTool === "select" || undefined}
          onClick={() => {
            setTool("select");
            if (commentMode) onToggleCommentMode?.();
          }}
        >
          <Cursor size={16} />
        </button>
        <button
          type="button"
          title="Hand / Pan (H or Space)"
          data-on={activeTool === "hand" || undefined}
          onClick={() => {
            setTool("hand");
            if (commentMode) onToggleCommentMode?.();
          }}
        >
          <HandPalm size={16} />
        </button>
        <span className="kd-tb-sep" />
        <button
          type="button"
          title="Add artboard (A)"
          data-on={addMenuOpen || undefined}
          disabled={!editable}
          onClick={() => setAddMenuOpen((o) => !o)}
        >
          <FrameCorners size={16} />
        </button>
        <button
          type="button"
          title="Section title (T)"
          data-on={activeTool === "title" || undefined}
          disabled={!editable}
          onClick={() => setTool("title")}
        >
          <TextH size={16} />
        </button>
        <button
          type="button"
          title="Sticky note (S)"
          data-on={activeTool === "sticky" || undefined}
          disabled={!editable}
          onClick={() => setTool("sticky")}
        >
          <Sticker size={16} />
        </button>
        <button
          type="button"
          title="Annotation shape (R)"
          data-on={activeTool === "rect" || undefined}
          disabled={!editable}
          onClick={() => setTool("rect")}
        >
          <Square size={16} />
        </button>
        {onToggleCommentMode ? (
          <button
            type="button"
            title="Comment (C)"
            data-on={commentMode || undefined}
            onClick={onToggleCommentMode}
          >
            <ChatCircle size={16} />
          </button>
        ) : null}
        <span className="kd-tb-sep" />
        <button
          type="button"
          title="Undo (⌘Z)"
          disabled={!editable || undoStack.length === 0}
          onClick={handleUndo}
        >
          <ArrowCounterClockwise size={15} />
        </button>
        <button
          type="button"
          title="Redo (⌘⇧Z)"
          disabled={!editable || redoStack.length === 0}
          onClick={handleRedo}
        >
          <ArrowClockwise size={15} />
        </button>
        {selectedBoard && editable && !selectedBoard.locked ? (
          <>
            <span className="kd-tb-sep" />
            <button
              type="button"
              title="Delete selected artboard"
              onClick={() => {
                applyOps([{ op: "delete_board", id: selectedBoard.id }], true);
                setSelectedBoardId(null);
              }}
            >
              <Trash size={15} />
            </button>
          </>
        ) : null}
      </div>

      {/* Bottom-right zoom pill */}
      <div className="kd-zoom-pill" aria-label="Canvas zoom">
        <button
          type="button"
          title="Zoom out (⌘-)"
          onClick={() => zoomAroundCenter(nextZoom(viewport.zoom, -1))}
        >
          <Minus size={13} weight="bold" />
        </button>
        <button
          type="button"
          className="kd-zoom-pct"
          title="Fit all artboards (⌘1)"
          onClick={() => fitAll()}
        >
          {pctZoom}%
        </button>
        <button
          type="button"
          title="Zoom in (⌘+)"
          onClick={() => zoomAroundCenter(nextZoom(viewport.zoom, 1))}
        >
          <Plus size={13} weight="bold" />
        </button>
      </div>

      {/* Focused Interactive Play Mode */}
      {focusedBoard ? (
        <DesignFocusedView
          board={focusedBoard}
          allBoards={pageBoards.length > 0 ? pageBoards : Object.values(canvas.boards)}
          tokens={canvas.tokens}
          sharedCss={canvas.sharedCss}
          history={playHistory}
          onNavigate={(targetId, pushHistory) => {
            if (pushHistory && focusedBoardId) {
              setPlayHistory((h) => [...h.slice(-19), focusedBoardId]);
            }
            setFocusedBoardId(targetId);
          }}
          onBack={() => {
            setPlayHistory((h) => {
              if (h.length === 0) return h;
              const prev = h[h.length - 1]!;
              setFocusedBoardId(prev);
              return h.slice(0, -1);
            });
          }}
          onClose={() => {
            setFocusedBoardId(null);
            setPlayHistory([]);
          }}
        />
      ) : null}
    </div>
  );
}

/** Memoized live artboard iframe so panning/zooming/dragging never reloads iframes. */
const ArtboardIframe = React.memo(function ArtboardIframe({
  board,
  tokens,
  sharedCss,
  interactive,
  mode,
  registerIframe,
}: {
  board: DesignBoard;
  tokens: DesignCanvas["tokens"];
  sharedCss: string;
  interactive: boolean;
  mode: "view" | "edit" | "inspect";
  registerIframe: (el: HTMLIFrameElement | null) => void;
}) {
  // Keep srcDoc stable while editing in-place so the cursor inside contentEditable never resets
  const frozenHtmlRef = React.useRef(board.html);
  if (mode !== "edit") {
    frozenHtmlRef.current = board.html;
  }

  const srcDoc = React.useMemo(
    () =>
      buildArtboardSrcDoc(
        { ...board, html: mode === "edit" ? frozenHtmlRef.current : board.html },
        tokens,
        sharedCss,
        mode,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      board.id,
      mode === "edit" ? frozenHtmlRef.current : board.html,
      board.css,
      board.background,
      tokens,
      sharedCss,
    ],
  );

  return (
    <iframe
      ref={registerIframe}
      title={board.title}
      className="kd-board-iframe"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      style={{ pointerEvents: interactive ? "auto" : "none" }}
    />
  );
});
