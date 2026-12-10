import * as React from "react";
import { createPortal } from "react-dom";
import type { Artifact } from "@karli/protocol";
import {
  AlignBottom,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignTop,
  ArrowCounterClockwise,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowsHorizontal,
  ArrowsVertical,
  ArrowUp,
  CaretDown,
  ChatCircle,
  Copy,
  DotsThree,
  DownloadSimple,
  Eye,
  EyeSlash,
  FileImage,
  FilePdf,
  FilePpt,
  Images,
  Monitor,
  Note,
  PaintBucket,
  Pause,
  Play,
  Plus,
  Presentation,
  Rows,
  SquaresFour,
  TextAlignCenter,
  TextAlignLeft,
  TextAlignRight,
  TextB,
  TextItalic,
  TextUnderline,
  Trash,
  X,
} from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark";
import {
  SLIDE_HEIGHT,
  SLIDE_LAYOUTS,
  createDefaultDeck,
  duplicateSlide,
  insertSlide,
  isSlideSkipped,
  migrateLegacySlides,
  moveSlide,
  newSlideId,
  parseDeck,
  removeSlide,
  sectionStarts,
  setSlideSkipped,
  slideWidth,
  updateSlideHtml,
  type DeckSize,
  type SlideDeck,
} from "./slidesModel";
import {
  SlideView,
  bakeConnectorOffset,
  buildDeckDocument,
  connectorEnds,
  countFragmentSteps,
  elementLabel,
  elementPath,
  getSlideNotes,
  getSlideTitle,
  isTextEditable,
  paintConnector,
  resolveSelectable,
  sanitizeSlideHtml,
  serializeLiveSection,
  setSlideNotes,
  toStoredSlideHtml,
  useDeckFonts,
  visualRect,
} from "./slidesDom";

export interface SlidesStudioProps {
  artifact: Artifact;
  readOnly?: boolean;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  onActivePageChange?: (pageId: string) => void;
  onPointElementToKarli?: (elementId: string, label: string) => void;
  onCommentOnElement?: (elementId: string, label: string, xPct: number, yPct: number) => void;
  onOpenAsk?: () => void;
}

interface Selected {
  path: string;
  label: string;
  editing: boolean;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type OpenMenu = "deck" | "layouts" | "command" | { slideMenu: string } | null;

const RAIL_WIDTH = 204;
const THUMB_WIDTH = 156;
const TEXT_SWATCHES = ["#17181c", "#ffffff", "#5f6470", "#d97757", "#2f6fdf", "#1f9d6b", "#c2410c", "#7c3aed"];
const FILL_SWATCHES = ["#fffdf8", "#f6f4ef", "#e2ded5", "#17181c", "#d97757", "#2f6fdf", "#1f9d6b", "#f4c95d"];

interface CommandItem {
  id: string;
  group: "Karli" | "New slide";
  label: string;
  description: string;
}

const KARLI_COMMANDS: CommandItem[] = [
  { id: "k-rewrite", group: "Karli", label: "Rewrite this slide", description: "Clearer words, same point" },
  { id: "k-shorter", group: "Karli", label: "Make it shorter", description: "Cut it to the essentials" },
  { id: "k-notes", group: "Karli", label: "Write speaker notes", description: "What to say on this slide" },
  { id: "k-split", group: "Karli", label: "Split into slides", description: "One idea per slide" },
  { id: "k-visual", group: "Karli", label: "Make it visual", description: "Turn text into a chart, cards or a diagram" },
  { id: "k-next", group: "Karli", label: "Draft the next slide", description: "Continue the story" },
];

function layoutCommands(): CommandItem[] {
  return SLIDE_LAYOUTS.map((l) => ({ id: `l-${l.id}`, group: "New slide" as const, label: l.label, description: l.description }));
}

/* --------------------------------------------------------------- helpers */

/** Makes a text box editable and puts the caret at the clicked point (inside the slide's shadow root). */
function startTypingAt(el: HTMLElement, x: number, y: number): void {
  el.setAttribute("contenteditable", "true");
  el.setAttribute("spellcheck", "true");
  el.focus({ preventScroll: true });
  const root = el.getRootNode();
  const doc = el.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number, opts?: { shadowRoots?: ShadowRoot[] }) => CaretPosition | null;
  };
  const pos = root instanceof ShadowRoot ? doc.caretPositionFromPoint?.(x, y, { shadowRoots: [root] }) : null;
  const selection = doc.getSelection();
  if (!selection) return;
  const range = doc.createRange();
  if (pos && el.contains(pos.offsetNode)) {
    range.setStart(pos.offsetNode, pos.offset);
    range.collapse(true);
  } else {
    range.selectNodeContents(el);
    range.collapse(false);
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

function findByPath(root: ShadowRoot | null, path: string): HTMLElement | null {
  const section = root?.querySelector("section");
  if (!section) return null;
  const [, ...parts] = path.split("/");
  let cur: Element | null = section;
  for (const p of parts) {
    cur = cur?.children[Number(p)] ?? null;
    if (!cur) return null;
  }
  return cur as HTMLElement;
}

function readTranslate(el: HTMLElement): { x: number; y: number } {
  const m = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(el.style.transform || "");
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

function writeTranslate(el: HTMLElement, x: number, y: number): void {
  const rest = (el.style.transform || "").replace(/translate\([^)]*\)\s*/g, "").trim();
  const t = x === 0 && y === 0 ? "" : `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  el.style.transform = [t, rest].filter(Boolean).join(" ");
}

function downloadBlob(name: string, type: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Browser fallback (no Electron bridge): open the print dialog on the deck document. */
function printInFrame(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.srcdoc = html;
  frame.onload = () => {
    setTimeout(() => {
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 300);
  };
  document.body.appendChild(frame);
}

function safeFileName(title: string): string {
  return (title || "Presentation").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "Presentation";
}

/* ------------------------------------------------- geometry & snapping */

/** A box in slide design px (1920×1080 space), relative to the slide's top-left. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Handle = "tl" | "t" | "tr" | "r" | "br" | "b" | "bl" | "l";
const ALL_HANDLES: Handle[] = ["tl", "t", "tr", "r", "br", "b", "bl", "l"];
const TEXT_HANDLES: Handle[] = ["tl", "tr", "r", "br", "bl", "l"];
const MIN_SIZE = 16;
/** Snap distance in screen px (converted to design px with the stage scale). */
const SNAP_SCREEN_PX = 6;
const SAFE_MARGIN = 128;

interface Guide {
  axis: "x" | "y";
  pos: number;
}

interface SnapTargets {
  xs: number[];
  ys: number[];
}

function designBox(el: Element, section: Element, scale: number): Box {
  const s = section.getBoundingClientRect();
  const r = visualRect(el);
  return { x: (r.left - s.left) / scale, y: (r.top - s.top) / scale, w: r.width / scale, h: r.height / scale };
}

/**
 * Lines a moving box can snap to, in priority order: slide centre, slide edges, the 128px
 * safe margin, then the edges and centres of the slide's other objects.
 */
function snapTargets(section: HTMLElement, selves: HTMLElement[], scale: number, nativeW: number): SnapTargets {
  const xs = [nativeW / 2, 0, nativeW, SAFE_MARGIN, nativeW - SAFE_MARGIN];
  const ys = [SLIDE_HEIGHT / 2, 0, SLIDE_HEIGHT, SAFE_MARGIN, SLIDE_HEIGHT - SAFE_MARGIN];
  for (const el of Array.from(section.querySelectorAll("[data-karli-element-id]"))) {
    if (el === section || el.closest("aside")) continue;
    if (selves.some((self) => el === self || el.contains(self) || self.contains(el))) continue;
    const b = designBox(el, section, scale);
    if (b.w <= 0 || b.h <= 0) continue;
    xs.push(b.x, b.x + b.w / 2, b.x + b.w);
    ys.push(b.y, b.y + b.h / 2, b.y + b.h);
  }
  return { xs, ys };
}

/** Union of boxes. */
function unionBox(boxes: Box[]): Box {
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Selected paths without duplicates, and without objects whose container is also selected. */
function normalizePaths(paths: string[]): string[] {
  const uniq = Array.from(new Set(paths));
  return uniq.filter((p) => !uniq.some((q) => q !== p && p.startsWith(`${q}/`)));
}

/** The nearest target to any of `edges` within `threshold`: how far to shift, and the guide line. */
function snapAxis(edges: number[], targets: number[], threshold: number): { delta: number; line: number } | null {
  let best: { delta: number; line: number; score: number } | null = null;
  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i]!;
    for (const e of edges) {
      const d = t - e;
      if (Math.abs(d) > threshold) continue;
      const score = Math.abs(d) + i * 1e-3; // ties go to the higher-priority line
      if (!best || score < best.score) best = { delta: d, line: t, score };
    }
  }
  return best ? { delta: best.delta, line: best.line } : null;
}

/* ================================================================= studio */

export function SlidesStudio({
  artifact,
  readOnly = false,
  onStateChange,
  onSendToKarli,
  onActivePageChange,
  onPointElementToKarli,
  onCommentOnElement,
}: SlidesStudioProps): React.ReactElement {
  const initialDeck = React.useMemo(
    () =>
      parseDeck(artifact.uiState) ??
      migrateLegacySlides(artifact.uiState, artifact.title) ??
      createDefaultDeck(artifact.title),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [deck, setDeck] = React.useState<SlideDeck>(initialDeck);
  const deckRef = React.useRef(deck);
  deckRef.current = deck;
  const [activeId, setActiveId] = React.useState<string>(initialDeck.slides[0]?.id ?? "");
  const [selected, setSelectedState] = React.useState<Selected | null>(null);
  /** Two or more selected objects (paths); `selected` is null while this is in use. */
  const [multi, setMulti] = React.useState<string[]>([]);
  const multiRef = React.useRef(multi);
  multiRef.current = multi;
  /** Selects one object (or nothing), dropping any multi-selection. */
  const setSelected = React.useCallback((next: Selected | null) => {
    setSelectedState(next);
    setMulti([]);
  }, []);
  const [multiRects, setMultiRects] = React.useState<Rect[]>([]);
  const [marquee, setMarquee] = React.useState<Rect | null>(null);
  const marqueeRef = React.useRef<{ startX: number; startY: number; base: string[]; moved: boolean } | null>(null);
  const endRef = React.useRef<{ el: HTMLElement; end: 1 | 2; targets: SnapTargets | null } | null>(null);
  const [colorOpen, setColorOpen] = React.useState(false);
  React.useEffect(() => setColorOpen(false), [selected?.path]);
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;
  const [selRect, setSelRect] = React.useState<Rect | null>(null);
  const [hoverRect, setHoverRect] = React.useState<Rect | null>(null);
  const [openMenu, setOpenMenu] = React.useState<OpenMenu>(null);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [presenting, setPresenting] = React.useState(false);
  const [presenterWin, setPresenterWin] = React.useState<Window | null>(null);
  const [saveStatus, setSaveStatus] = React.useState<"saved" | "saving">("saved");
  const [stageBox, setStageBox] = React.useState({ width: 960, height: 540 });
  const [commandQuery, setCommandQuery] = React.useState("");
  const [commandIndex, setCommandIndex] = React.useState(0);
  const [dragOverIndex, setDragOverIndex] = React.useState<number | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  const stageRef = React.useRef<HTMLDivElement>(null);
  const studioRef = React.useRef<HTMLDivElement>(null);
  const rootRef = React.useRef<ShadowRoot | null>(null);
  const uiStateRef = React.useRef(artifact.uiState);
  uiStateRef.current = artifact.uiState;
  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentJsonRef = React.useRef<string[]>([]);
  const lastRemoteJsonRef = React.useRef<string>("");
  const pendingRemoteRef = React.useRef<SlideDeck | null>(null);
  const historyRef = React.useRef<SlideDeck[]>([]);
  const futureRef = React.useRef<SlideDeck[]>([]);
  const dragRef = React.useRef<{
    el: HTMLElement;
    startX: number;
    startY: number;
    base: { x: number; y: number };
    moved: boolean;
    start?: Box;
    targets?: SnapTargets;
    /** Set when pressing an already-selected text box: a click without a drag starts typing. */
    editOnClick?: { path: string; label: string };
    /** Moving several objects together. */
    group?: Array<{ el: HTMLElement; base: { x: number; y: number } }>;
  } | null>(null);
  const resizeRef = React.useRef<{
    el: HTMLElement;
    section: HTMLElement;
    handle: Handle;
    startX: number;
    startY: number;
    start: Box;
    targets: SnapTargets;
    textOnly: boolean;
    lockAspect: boolean;
  } | null>(null);
  const [guides, setGuides] = React.useState<Guide[]>([]);
  const [sizeTip, setSizeTip] = React.useState<string | null>(null);

  const editable = !readOnly;
  const size: DeckSize = deck.size;
  const nativeW = slideWidth(size);
  const activeIndex = Math.max(0, deck.slides.findIndex((s) => s.id === activeId));
  const activeSlide = deck.slides[activeIndex] ?? deck.slides[0];

  useDeckFonts(deck.fonts);

  /* ---------------------------------------------------------- persistence */

  const flushSave = React.useCallback(() => {
    saveTimerRef.current = null;
    onStateChange(artifact.id, { ...uiStateRef.current, deck: deckRef.current });
    setSaveStatus("saved");
  }, [artifact.id, onStateChange]);

  /** Applies a local change: records undo, shows it, and saves (debounced). */
  const commitDeck = React.useCallback(
    (next: SlideDeck, opts: { history?: boolean } = {}) => {
      if (opts.history !== false) {
        historyRef.current = [...historyRef.current.slice(-49), deckRef.current];
        futureRef.current = [];
      }
      const json = JSON.stringify(next);
      lastRemoteJsonRef.current = json;
      sentJsonRef.current = [...sentJsonRef.current.slice(-39), json];
      deckRef.current = next;
      setDeck(next);
      setSaveStatus("saving");
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSave, 300);
    },
    [flushSave],
  );

  React.useEffect(
    () => () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        flushSave();
      }
    },
    [flushSave],
  );

  // A brand-new slides artifact (no deck yet) gets its starter deck saved once.
  React.useEffect(() => {
    if (editable && !parseDeck(artifact.uiState)) commitDeck(initialDeck, { history: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------- remote updates (Karli/team) */

  const applyRemote = React.useCallback((incoming: SlideDeck) => {
    deckRef.current = incoming;
    setDeck(incoming);
    setActiveId((id) => (incoming.slides.some((s) => s.id === id) ? id : incoming.slides[0]?.id ?? ""));
    setSelected(null);
  }, []);

  React.useEffect(() => {
    const incoming = parseDeck(artifact.uiState);
    if (!incoming) return;
    const json = JSON.stringify(incoming);
    if (json === lastRemoteJsonRef.current) return;
    if (sentJsonRef.current.includes(json)) return; // echo of our own save
    lastRemoteJsonRef.current = json;
    if (selectedRef.current?.editing) {
      pendingRemoteRef.current = incoming; // don't yank the caret mid-word
      return;
    }
    applyRemote(incoming);
  }, [artifact.uiState?.deck, applyRemote]);

  /* -------------------------------------------------------------- layout */

  React.useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStageBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stageSlideWidth = Math.max(
    240,
    Math.floor(Math.min(stageBox.width - 48, ((stageBox.height - 32) * nativeW) / SLIDE_HEIGHT)),
  );
  const scale = stageSlideWidth / nativeW;

  React.useEffect(() => {
    if (activeSlide) onActivePageChange?.(activeSlide.id);
  }, [activeSlide?.id, onActivePageChange]);

  /* ----------------------------------------------------------- selection */

  const rectOf = React.useCallback((el: Element | null): Rect | null => {
    const stage = stageRef.current;
    if (!el || !stage) return null;
    const s = stage.getBoundingClientRect();
    const r = visualRect(el);
    return { left: r.left - s.left, top: r.top - s.top, width: r.width, height: r.height };
  }, []);

  const refreshSelRect = React.useCallback(() => {
    const sel = selectedRef.current;
    setSelRect(sel ? rectOf(findByPath(rootRef.current, sel.path)) : null);
    setMultiRects(
      multiRef.current.map((p) => rectOf(findByPath(rootRef.current, p))).filter((r): r is Rect => r !== null),
    );
  }, [rectOf]);

  React.useLayoutEffect(() => {
    refreshSelRect();
  }, [selected, multi, stageSlideWidth, deck, refreshSelRect]);

  /** Selects these objects: none, one, or several. */
  const selectPaths = React.useCallback(
    (paths: string[]) => {
      const clean = normalizePaths(paths);
      if (clean.length <= 1) {
        const el = clean[0] ? findByPath(rootRef.current, clean[0]) : null;
        setSelected(el && clean[0] ? { path: clean[0], label: elementLabel(el), editing: false } : null);
        return;
      }
      setSelectedState(null);
      setMulti(clean);
    },
    [setSelected],
  );

  const currentPaths = (): string[] =>
    multiRef.current.length > 0 ? multiRef.current : selectedRef.current ? [selectedRef.current.path] : [];

  /** Objects fully inside a screen rectangle (outermost ones only), as paths. */
  const objectsInside = (x1: number, y1: number, x2: number, y2: number): string[] => {
    const section = rootRef.current?.querySelector("section");
    if (!section) return [];
    const [l, r, t, b] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)];
    const found: Element[] = [];
    for (const el of Array.from(section.querySelectorAll("[data-karli-element-id]"))) {
      if (el === section || el.closest("aside")) continue;
      const rect = visualRect(el);
      if (rect.width <= 0 && rect.height <= 0) continue;
      if (rect.left >= l && rect.right <= r && rect.top >= t && rect.bottom <= b) found.push(el);
    }
    return found.filter((el) => !found.some((o) => o !== el && o.contains(el))).map((el) => elementPath(section.id, el));
  };

  const beginMarquee = (ev: PointerEvent) => {
    marqueeRef.current = { startX: ev.clientX, startY: ev.clientY, base: ev.shiftKey ? currentPaths() : [], moved: false };
    if (!ev.shiftKey) setSelected(null);
    setHoverRect(null);
  };

  /** Writes the live (edited) slide DOM back into the deck. */
  const commitLiveSlide = React.useCallback(() => {
    const slide = deckRef.current.slides.find((s) => s.id === activeId);
    if (!slide) return;
    for (const c of Array.from(rootRef.current?.querySelectorAll("x-connector") ?? [])) bakeConnectorOffset(c as HTMLElement);
    const html = serializeLiveSection(rootRef.current, slide.id);
    if (!html || html === toStoredSlideHtml(sanitizeSlideHtml(slide.html, slide.id))) return;
    commitDeck(updateSlideHtml(deckRef.current, slide.id, html));
  }, [activeId, commitDeck]);

  const stopEditing = React.useCallback(() => {
    const sel = selectedRef.current;
    if (!sel?.editing) return;
    const el = findByPath(rootRef.current, sel.path);
    if (el) el.removeAttribute("contenteditable");
    setSelected({ ...sel, editing: false });
    commitLiveSlide();
    if (pendingRemoteRef.current) {
      const remote = pendingRemoteRef.current;
      pendingRemoteRef.current = null;
      applyRemote(remote);
    }
  }, [applyRemote, commitLiveSlide]);

  const selectSlide = React.useCallback(
    (id: string) => {
      stopEditing();
      setSelected(null);
      setActiveId(id);
    },
    [stopEditing],
  );

  // Pointer handling inside the slide's shadow root.
  const handleRender = React.useCallback(
    (root: ShadowRoot, section: HTMLElement | null) => {
      rootRef.current = root;
      if (!section) return;
      section.setAttribute("data-karli-element-id", section.id);
      section.setAttribute("data-karli-element-label", `Slide ${deckRef.current.slides.findIndex((s) => s.id === section.id) + 1}`);
      // Mark selectable boxes so Ask Karli's pointer can find them.
      for (const el of Array.from(section.querySelectorAll("h1,h2,h3,p,ul,ol,img,table,svg,x-shape,x-icon,x-connector,x-embed,div"))) {
        if (el.closest("aside")) continue;
        if (resolveSelectable(el) !== el) continue;
        el.setAttribute("data-karli-element-id", elementPath(section.id, el));
        el.setAttribute("data-karli-element-label", elementLabel(el));
      }
      requestAnimationFrame(refreshSelRect);
    },
    [refreshSelRect],
  );

  React.useEffect(() => {
    const root = rootRef.current;
    const host = root?.host;
    if (!root || !host) return;

    const onPointerDown = (e: Event) => {
      const ev = e as PointerEvent;
      if (ev.button !== 0) return;
      const target = resolveSelectable(ev.target as Element);
      const sel = selectedRef.current;
      if (!target) {
        if (sel?.editing) stopEditing();
        setOpenMenu(null);
        if (editable) {
          // Empty canvas: drag a box to select several objects.
          ev.preventDefault();
          beginMarquee(ev);
        } else {
          setSelected(null);
        }
        return;
      }
      const slideId = deckRef.current.slides[activeIndex]?.id ?? "";
      const path = elementPath(slideId, target);
      if (sel?.editing && sel.path === path) return; // let the caret move
      if (sel?.editing) stopEditing();
      if (!editable) {
        setSelected({ path, label: elementLabel(target), editing: false });
        return;
      }
      ev.preventDefault();
      if (ev.shiftKey) {
        // Shift-click adds or removes an object from the selection.
        const cur = currentPaths();
        selectPaths(cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path]);
        setOpenMenu(null);
        return;
      }
      if (multiRef.current.length > 1 && multiRef.current.includes(path)) {
        const els = normalizePaths(multiRef.current)
          .map((p) => findByPath(rootRef.current, p))
          .filter((el): el is HTMLElement => el !== null);
        dragRef.current = {
          el: target,
          startX: ev.clientX,
          startY: ev.clientY,
          base: readTranslate(target),
          moved: false,
          group: els.map((el) => ({ el, base: readTranslate(el) })),
        };
        return;
      }
      if (sel && sel.path === path && isTextEditable(target)) {
        // Pressing a selected text box: dragging still moves it; a plain click starts typing there.
        dragRef.current = {
          el: target,
          startX: ev.clientX,
          startY: ev.clientY,
          base: readTranslate(target),
          moved: false,
          editOnClick: { path, label: elementLabel(target) },
        };
        return;
      }
      setSelected({ path, label: elementLabel(target), editing: false });
      setOpenMenu(null);
      dragRef.current = { el: target, startX: ev.clientX, startY: ev.clientY, base: readTranslate(target), moved: false };
    };

    const onDblClick = (e: Event) => {
      if (!editable) return;
      const target = resolveSelectable(e.target as Element);
      if (!target || !isTextEditable(target)) return;
      const slideId = deckRef.current.slides[activeIndex]?.id ?? "";
      target.setAttribute("contenteditable", "true");
      target.setAttribute("spellcheck", "true");
      target.focus();
      setSelected({ path: elementPath(slideId, target), label: elementLabel(target), editing: true });
    };

    const onMove = (e: Event) => {
      const ev = e as PointerEvent;
      if (dragRef.current || marqueeRef.current || endRef.current) return;
      const target = resolveSelectable(ev.target as Element);
      setHoverRect(target ? rectOf(target) : null);
    };
    const onLeave = () => setHoverRect(null);

    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("dblclick", onDblClick);
    root.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("dblclick", onDblClick);
      root.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [activeIndex, editable, rectOf, stopEditing, activeSlide?.html, deck.css, selectPaths, setSelected]);

  // Dragging a selected box moves it with transform:translate (as Claude's editor does);
  // dragging a handle resizes it. Both snap to the slide and its other objects (hold ⌘ to stop).
  React.useEffect(() => {
    const threshold = SNAP_SCREEN_PX / scale;

    const onResizeMove = (e: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return false;
      const dx = (e.clientX - r.startX) / scale;
      const dy = (e.clientY - r.startY) / scale;
      const left = r.handle.includes("l");
      const right = r.handle.includes("r");
      const top = r.handle[0] === "t";
      const bottom = r.handle[0] === "b";
      let x1 = r.start.x;
      let x2 = r.start.x + r.start.w;
      let y1 = r.start.y;
      let y2 = r.start.y + r.start.h;
      if (left) x1 += dx;
      if (right) x2 += dx;
      if (!r.textOnly) {
        if (top) y1 += dy;
        if (bottom) y2 += dy;
      }
      const next: Guide[] = [];
      if (!(e.metaKey || e.ctrlKey)) {
        if (left || right) {
          const sx = snapAxis([left ? x1 : x2], r.targets.xs, threshold);
          if (sx) {
            if (left) x1 += sx.delta;
            else x2 += sx.delta;
            next.push({ axis: "x", pos: sx.line });
          }
        }
        if (!r.textOnly && (top || bottom)) {
          const sy = snapAxis([top ? y1 : y2], r.targets.ys, threshold);
          if (sy) {
            if (top) y1 += sy.delta;
            else y2 += sy.delta;
            next.push({ axis: "y", pos: sy.line });
          }
        }
      }
      // Corners keep the proportions of images (Shift flips this for any box).
      const corner = (left || right) && (top || bottom);
      if (!r.textOnly && corner && e.shiftKey !== r.lockAspect && r.start.w > 0 && r.start.h > 0) {
        const aspect = r.start.w / r.start.h;
        if (Math.abs((x2 - x1) / r.start.w) >= Math.abs((y2 - y1) / r.start.h)) {
          const fh = (x2 - x1) / aspect;
          if (top) y1 = y2 - fh;
          else y2 = y1 + fh;
        } else {
          const fw = (y2 - y1) * aspect;
          if (left) x1 = x2 - fw;
          else x2 = x1 + fw;
        }
      }
      if (x2 - x1 < MIN_SIZE) {
        if (left) x1 = x2 - MIN_SIZE;
        else x2 = x1 + MIN_SIZE;
      }
      if (!r.textOnly && y2 - y1 < MIN_SIZE) {
        if (top) y1 = y2 - MIN_SIZE;
        else y2 = y1 + MIN_SIZE;
      }
      const el = r.el;
      el.style.boxSizing = "border-box";
      el.style.maxWidth = "none";
      el.style.width = `${Math.round(x2 - x1)}px`;
      if (!r.textOnly) {
        el.style.height = `${Math.round(y2 - y1)}px`;
        el.style.maxHeight = "none";
        el.style.flexShrink = "0";
      }
      // Pin the edge that isn't being dragged: layout may have moved the box, so measure and correct.
      const now = designBox(el, r.section, scale);
      const t = readTranslate(el);
      writeTranslate(el, t.x + (x1 - now.x), t.y + (y1 - now.y));
      setGuides(next);
      setSelRect(rectOf(el));
      setSizeTip(`${Math.round(x2 - x1)} × ${Math.round(r.textOnly ? now.h : y2 - y1)}`);
      return true;
    };

    const onMarqueeMove = (e: PointerEvent) => {
      const m = marqueeRef.current;
      const stage = stageRef.current;
      if (!m || !stage) return false;
      if (!m.moved && Math.hypot(e.clientX - m.startX, e.clientY - m.startY) < 3) return true;
      m.moved = true;
      const s = stage.getBoundingClientRect();
      setMarquee({
        left: Math.min(e.clientX, m.startX) - s.left,
        top: Math.min(e.clientY, m.startY) - s.top,
        width: Math.abs(e.clientX - m.startX),
        height: Math.abs(e.clientY - m.startY),
      });
      selectPaths([...m.base, ...objectsInside(m.startX, m.startY, e.clientX, e.clientY)]);
      return true;
    };

    // Dragging one end of a selected connector (snaps like everything else; Shift keeps it straight).
    const onEndMove = (e: PointerEvent) => {
      const c = endRef.current;
      if (!c) return false;
      const info = connectorEnds(c.el);
      if (!info) return true;
      let x = (e.clientX - info.origin.x) / info.k;
      let y = (e.clientY - info.origin.y) / info.k;
      const other = c.end === 1 ? info.b : info.a;
      const ox = (other.x - info.origin.x) / info.k;
      const oy = (other.y - info.origin.y) / info.k;
      if (e.shiftKey) {
        if (Math.abs(x - ox) >= Math.abs(y - oy)) y = oy;
        else x = ox;
      }
      const next: Guide[] = [];
      if (c.targets && !(e.metaKey || e.ctrlKey)) {
        const sx = snapAxis([x], c.targets.xs, threshold);
        if (sx && !(e.shiftKey && x === ox)) {
          x += sx.delta;
          next.push({ axis: "x", pos: sx.line });
        }
        const sy = snapAxis([y], c.targets.ys, threshold);
        if (sy && !(e.shiftKey && y === oy)) {
          y += sy.delta;
          next.push({ axis: "y", pos: sy.line });
        }
      }
      c.el.setAttribute(`x${c.end}`, String(Math.round(x)));
      c.el.setAttribute(`y${c.end}`, String(Math.round(y)));
      paintConnector(c.el);
      setGuides(next);
      refreshSelRect();
      return true;
    };

    const onMove = (e: PointerEvent) => {
      if (onResizeMove(e) || onMarqueeMove(e) || onEndMove(e)) return;
      const d = dragRef.current;
      if (!d) return;
      let dx = (e.clientX - d.startX) / scale;
      let dy = (e.clientY - d.startY) / scale;
      if (!d.moved && Math.hypot(dx * scale, dy * scale) < 3) return;
      if (!d.moved) {
        d.moved = true;
        setHoverRect(null);
        const section = rootRef.current?.querySelector("section");
        if (section) {
          const els = d.group ? d.group.map((g) => g.el) : [d.el];
          d.start = unionBox(els.map((el) => designBox(el, section, scale)));
          d.targets = snapTargets(section, els, scale, nativeW);
        }
      }
      if (e.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const next: Guide[] = [];
      if (d.start && d.targets && !(e.metaKey || e.ctrlKey)) {
        const b = d.start;
        const sx = snapAxis([b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], d.targets.xs, threshold);
        if (sx && !(e.shiftKey && dx === 0)) {
          dx += sx.delta;
          next.push({ axis: "x", pos: sx.line });
        }
        const sy = snapAxis([b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h], d.targets.ys, threshold);
        if (sy && !(e.shiftKey && dy === 0)) {
          dy += sy.delta;
          next.push({ axis: "y", pos: sy.line });
        }
      }
      if (d.group) {
        for (const g of d.group) writeTranslate(g.el, g.base.x + dx, g.base.y + dy);
        refreshSelRect();
      } else {
        writeTranslate(d.el, d.base.x + dx, d.base.y + dy);
        setSelRect(rectOf(d.el));
      }
      setGuides(next);
    };
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      const r = resizeRef.current;
      const m = marqueeRef.current;
      const c = endRef.current;
      dragRef.current = null;
      resizeRef.current = null;
      marqueeRef.current = null;
      endRef.current = null;
      if (m) {
        setMarquee(null);
        return;
      }
      if (c) {
        setGuides([]);
        commitLiveSlide();
        return;
      }
      if (d && !d.moved && d.editOnClick) {
        startTypingAt(d.el, e.clientX, e.clientY);
        setSelected({ path: d.editOnClick.path, label: d.editOnClick.label, editing: true });
        return;
      }
      if (d?.moved || r) {
        setGuides([]);
        setSizeTip(null);
        commitLiveSlide();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [scale, nativeW, rectOf, commitLiveSlide, refreshSelRect, selectPaths]);

  const startResize = (handle: Handle, e: React.PointerEvent) => {
    if (e.button !== 0 || !editable || !selected || selected.editing) return;
    const el = findByPath(rootRef.current, selected.path);
    const section = rootRef.current?.querySelector("section");
    if (!el || !section) return;
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = {
      el,
      section,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      start: designBox(el, section, scale),
      targets: snapTargets(section, [el], scale, nativeW),
      textOnly: isTextEditable(el),
      lockAspect: el.tagName === "IMG",
    };
    setHoverRect(null);
  };

  const startEndDrag = (end: 1 | 2, e: React.PointerEvent) => {
    if (e.button !== 0 || !editable || !selected) return;
    const el = findByPath(rootRef.current, selected.path);
    const section = rootRef.current?.querySelector("section");
    if (!el || !section || el.tagName !== "X-CONNECTOR") return;
    e.preventDefault();
    e.stopPropagation();
    bakeConnectorOffset(el);
    // Snapping works in slide coordinates, so only for connectors drawn on the slide itself.
    endRef.current = { el, end, targets: el.parentElement === section ? snapTargets(section, [el], scale, nativeW) : null };
    setHoverRect(null);
  };

  // Commit text as it is typed (debounced) so teammates and Karli see it.
  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || !selected?.editing) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onInput = () => {
      requestAnimationFrame(refreshSelRect);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const slide = deckRef.current.slides.find((s) => s.id === activeId);
        const html = slide ? serializeLiveSection(root, slide.id) : null;
        if (slide && html) commitDeck(updateSlideHtml(deckRef.current, slide.id, html));
      }, 700);
    };
    root.addEventListener("input", onInput);
    return () => {
      root.removeEventListener("input", onInput);
      if (timer) clearTimeout(timer);
    };
  }, [selected?.editing, activeId, commitDeck, refreshSelRect]);

  /* -------------------------------------------------------- slide actions */

  const addSlide = (layoutId: string, afterId: string | null = activeSlide?.id ?? null) => {
    const layout = SLIDE_LAYOUTS.find((l) => l.id === layoutId) ?? SLIDE_LAYOUTS[1]!;
    const id = newSlideId(deckRef.current);
    commitDeck(insertSlide(deckRef.current, { id, html: layout.build(id) }, afterId));
    setOpenMenu(null);
    setSelected(null);
    setActiveId(id);
  };

  const deleteSlide = (id: string) => {
    if (deckRef.current.slides.length <= 1) {
      setToast("A deck needs at least one slide.");
      return;
    }
    const idx = deckRef.current.slides.findIndex((s) => s.id === id);
    const next = removeSlide(deckRef.current, id);
    commitDeck(next);
    if (id === activeId) setActiveId(next.slides[Math.min(idx, next.slides.length - 1)]?.id ?? "");
    setSelected(null);
    setOpenMenu(null);
  };

  const dupSlide = (id: string) => {
    const r = duplicateSlide(deckRef.current, id);
    commitDeck(r.deck);
    setActiveId(r.newId);
    setOpenMenu(null);
  };

  const toggleSkip = (id: string) => {
    const slide = deckRef.current.slides.find((s) => s.id === id);
    if (!slide) return;
    commitDeck(updateSlideHtml(deckRef.current, id, setSlideSkipped(slide.html, !isSlideSkipped(slide.html))));
    setOpenMenu(null);
  };

  const shiftSlide = (id: string, delta: number) => {
    const idx = deckRef.current.slides.findIndex((s) => s.id === id);
    commitDeck(moveSlide(deckRef.current, id, idx + delta));
    setOpenMenu(null);
  };

  const startSectionAt = (id: string) => {
    const d = deckRef.current;
    if (d.sections.some((s) => s.start === id)) return;
    const key = `s${Date.now().toString(36)}`;
    commitDeck({ ...d, sections: [...d.sections, { id: key, description: "New section", start: id }] });
    setOpenMenu(null);
  };

  const removeSectionAt = (id: string) => {
    const d = deckRef.current;
    commitDeck({ ...d, sections: d.sections.filter((s) => s.start !== id) });
    setOpenMenu(null);
  };

  const renameSection = (sectionId: string, description: string) => {
    const d = deckRef.current;
    commitDeck({ ...d, sections: d.sections.map((s) => (s.id === sectionId ? { ...s, description } : s)) });
  };

  const setDeckSize = (next: DeckSize) => {
    if (next === deckRef.current.size) return;
    commitDeck({ ...deckRef.current, size: next });
    setToast(next === "4:3" ? "Slides are 4:3 for everyone." : "Slides are 16:9 for everyone.");
  };

  const undo = () => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push(deckRef.current);
    commitDeck(prev, { history: false });
    if (!prev.slides.some((s) => s.id === activeId)) setActiveId(prev.slides[0]?.id ?? "");
    setSelected(null);
  };

  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(deckRef.current);
    commitDeck(next, { history: false });
    setSelected(null);
  };

  /* ------------------------------------------------------ element actions */

  const selectedEl = () => (selected ? findByPath(rootRef.current, selected.path) : null);

  const mutateSelected = (fn: (el: HTMLElement) => void) => {
    const el = selectedEl();
    if (!el) return;
    fn(el);
    if (!selected?.editing) commitLiveSlide();
    requestAnimationFrame(refreshSelRect);
  };

  const deleteSelected = () => {
    const el = selectedEl();
    if (!el) return;
    el.remove();
    setSelected(null);
    commitLiveSlide();
  };

  const duplicateSelected = () => {
    const el = selectedEl();
    if (!el) return;
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute("id");
    const t = readTranslate(copy);
    writeTranslate(copy, t.x + 32, t.y + 32);
    el.after(copy);
    commitLiveSlide();
    const slideId = activeSlide?.id ?? "";
    setSelected({ path: elementPath(slideId, copy), label: elementLabel(copy), editing: false });
  };

  /* ---------------------------------------------------- several objects */

  const groupEls = (): HTMLElement[] =>
    normalizePaths(multiRef.current)
      .map((p) => findByPath(rootRef.current, p))
      .filter((el): el is HTMLElement => el !== null);

  const deleteGroup = () => {
    const els = groupEls();
    if (els.length === 0) return;
    for (const el of els) el.remove();
    setSelected(null);
    commitLiveSlide();
  };

  const duplicateGroup = () => {
    const els = groupEls();
    const slideId = activeSlide?.id ?? "";
    if (els.length === 0 || !slideId) return;
    const copies = els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.removeAttribute("id");
      const t = readTranslate(copy);
      writeTranslate(copy, t.x + 32, t.y + 32);
      el.after(copy);
      return copy;
    });
    const paths = copies.map((c) => elementPath(slideId, c));
    commitLiveSlide();
    selectPaths(paths);
  };

  const nudgeGroup = (dx: number, dy: number) => {
    for (const el of groupEls()) {
      const t = readTranslate(el);
      writeTranslate(el, t.x + dx, t.y + dy);
    }
    commitLiveSlide();
    requestAnimationFrame(refreshSelRect);
  };

  /** Lines objects up on the selection's own edges or centre, like Keynote and Figma. */
  const alignGroup = (mode: "left" | "center" | "right" | "top" | "middle" | "bottom") => {
    const section = rootRef.current?.querySelector("section");
    const els = groupEls();
    if (!section || els.length < 2) return;
    const boxes = els.map((el) => designBox(el, section, scale));
    const u = unionBox(boxes);
    els.forEach((el, i) => {
      const b = boxes[i]!;
      let dx = 0;
      let dy = 0;
      if (mode === "left") dx = u.x - b.x;
      if (mode === "right") dx = u.x + u.w - (b.x + b.w);
      if (mode === "center") dx = u.x + u.w / 2 - (b.x + b.w / 2);
      if (mode === "top") dy = u.y - b.y;
      if (mode === "bottom") dy = u.y + u.h - (b.y + b.h);
      if (mode === "middle") dy = u.y + u.h / 2 - (b.y + b.h / 2);
      const t = readTranslate(el);
      writeTranslate(el, t.x + dx, t.y + dy);
    });
    commitLiveSlide();
    requestAnimationFrame(refreshSelRect);
  };

  /** Spreads three or more objects so the gaps between them are equal. */
  const distributeGroup = (axis: "x" | "y") => {
    const section = rootRef.current?.querySelector("section");
    const els = groupEls();
    if (!section || els.length < 3) return;
    const items = els
      .map((el) => ({ el, b: designBox(el, section, scale) }))
      .sort((p, q) => (axis === "x" ? p.b.x - q.b.x : p.b.y - q.b.y));
    const pos = (b: Box) => (axis === "x" ? b.x : b.y);
    const len = (b: Box) => (axis === "x" ? b.w : b.h);
    const first = items[0]!.b;
    const last = items[items.length - 1]!.b;
    const span = pos(last) + len(last) - pos(first);
    const gap = (span - items.reduce((sum, it) => sum + len(it.b), 0)) / (items.length - 1);
    let cursor = pos(first) + len(first) + gap;
    for (const it of items.slice(1, -1)) {
      const d = cursor - pos(it.b);
      const t = readTranslate(it.el);
      writeTranslate(it.el, t.x + (axis === "x" ? d : 0), t.y + (axis === "y" ? d : 0));
      cursor += len(it.b) + gap;
    }
    commitLiveSlide();
    requestAnimationFrame(refreshSelRect);
  };

  const selectAll = () => {
    const section = rootRef.current?.querySelector("section");
    if (!section) return;
    const r = visualRect(section);
    selectPaths(objectsInside(r.left - 1, r.top - 1, r.right + 1, r.bottom + 1));
  };

  /** Bold/italic/underline: the highlighted words while typing, else the whole box. */
  const toggleInline = (cmd: "bold" | "italic" | "underline") => {
    if (selected?.editing) {
      document.execCommand(cmd);
      return;
    }
    mutateSelected((el) => {
      const cs = getComputedStyle(el);
      if (cmd === "bold") el.style.fontWeight = Number(cs.fontWeight) >= 600 ? "400" : "700";
      if (cmd === "italic") el.style.fontStyle = cs.fontStyle === "italic" ? "normal" : "italic";
      if (cmd === "underline") el.style.textDecoration = cs.textDecorationLine.includes("underline") ? "none" : "underline";
    });
  };

  const setTextColor = (color: string) => {
    if (selected?.editing) {
      const sel = (rootRef.current as unknown as { getSelection?: () => Selection | null })?.getSelection?.() ?? document.getSelection();
      if (sel && !sel.isCollapsed) {
        document.execCommand("styleWithCSS", false, "true");
        document.execCommand("foreColor", false, color);
        return;
      }
    }
    mutateSelected((el) => {
      el.style.color = color;
    });
  };

  const bumpFontSize = (delta: number) => {
    mutateSelected((el) => {
      const px = parseFloat(getComputedStyle(el).fontSize) || 32;
      el.style.fontSize = `${Math.max(24, Math.min(400, Math.round(px + delta)))}px`;
    });
  };

  const setAlign = (align: "left" | "center" | "right") => mutateSelected((el) => {
    el.style.textAlign = align;
  });

  const setFill = (color: string) => mutateSelected((el) => {
    el.style.background = color;
  });

  /* ------------------------------------------------------------- Karli */

  const slideContext = (slideId: string) =>
    `(slides artifact "${artifact.title}", artifact id: ${artifact.id}, slide id: ${slideId}, slide ${deckRef.current.slides.findIndex((s) => s.id === slideId) + 1} of ${deckRef.current.slides.length})`;

  const runCommand = (item: CommandItem) => {
    setOpenMenu(null);
    setCommandQuery("");
    const slide = activeSlide;
    if (!slide) return;
    if (item.group === "New slide") {
      addSlide(item.id.slice(2));
      return;
    }
    const ctx = slideContext(slide.id);
    const prompts: Record<string, string> = {
      "k-rewrite": `Rewrite the words on this slide so the point is clearer. Keep its layout and look. ${ctx}`,
      "k-shorter": `Make this slide shorter: keep only the essentials, one idea. Keep its layout and look. ${ctx}`,
      "k-notes": `Write speaker notes for this slide (what to say, 3–5 sentences) in its <aside>. Don't change anything else. ${ctx}`,
      "k-split": `Split this slide into separate slides, one idea each, in the deck's style, right after it. ${ctx}`,
      "k-visual": `Make this slide more visual: turn its text into a chart, cards, a big number or a diagram in the deck's style. ${ctx}`,
      "k-next": `Draft the slide that should come after this one, in the deck's style, and add it after it. ${ctx}`,
    };
    onSendToKarli(prompts[item.id] ?? ctx);
    setToast("Karli is working on it…");
  };

  const askAboutSelection = () => {
    if (!selected) return;
    onPointElementToKarli?.(selected.path, selected.label);
  };

  const commentOnSelection = () => {
    if (!selected || !selRect || !stageRef.current || !studioRef.current) return;
    const studio = studioRef.current.getBoundingClientRect();
    const stage = stageRef.current.getBoundingClientRect();
    const x = stage.left - studio.left + selRect.left + selRect.width;
    const y = stage.top - studio.top + selRect.top;
    onCommentOnElement?.(selected.path, selected.label, (x / studio.width) * 100, (y / studio.height) * 100);
  };

  /* ------------------------------------------------------------- export */

  const exportHtml = () => {
    const doc = buildDeckDocument(deckRef.current, artifact.title, { target: "web" });
    downloadBlob(`${safeFileName(artifact.title)}.html`, "text/html", doc);
    setOpenMenu(null);
  };

  const [exporting, setExporting] = React.useState(false);

  const exportPdf = async (includeNotes: boolean) => {
    setOpenMenu(null);
    if (exporting) return;
    const html = buildDeckDocument(deckRef.current, artifact.title, { target: "print", includeNotes });
    const fileName = `${safeFileName(artifact.title)}${includeNotes ? " (with notes)" : ""}`;
    const bridge = window.karliDesktop?.exportPdf;
    if (!bridge) {
      printInFrame(html);
      return;
    }
    setExporting(true);
    setToast("Making the PDF…");
    try {
      const res = await bridge({ html, fileName });
      if (res.status === "saved") setToast("PDF saved.");
      else if (res.status === "error") setToast(`Couldn't make the PDF: ${res.message}`);
      else setToast(null);
    } catch {
      setToast("Couldn't make the PDF.");
    } finally {
      setExporting(false);
    }
  };

  /** Slide pictures, photographed by the desktop app at the slide's full size (1920×1080). */
  const exportPng = async (scope: "slide" | "all") => {
    setOpenMenu(null);
    if (exporting) return;
    const capture = window.karliDesktop?.captureDeck;
    const save = window.karliDesktop?.saveExport;
    if (!capture || !save) {
      setToast("Image downloads work in the Karli desktop app.");
      return;
    }
    const d = deckRef.current;
    const slides = scope === "slide" ? d.slides.filter((s) => s.id === activeSlide?.id) : d.slides.filter((s) => !isSlideSkipped(s.html));
    if (slides.length === 0) return;
    setExporting(true);
    setToast(scope === "slide" ? "Making the image…" : `Making ${slides.length} images…`);
    try {
      const html = buildDeckDocument(d, artifact.title, { target: "print", capture: true, slideIds: slides.map((s) => s.id) });
      const res = await capture({
        html,
        width: slideWidth(d.size),
        height: SLIDE_HEIGHT,
        shots: slides.map((_, page) => ({ page, mode: "page" as const })),
      });
      if (res.status !== "ok") throw new Error(res.message);
      const base = safeFileName(artifact.title);
      const files = res.shots.flatMap((shot, i) => {
        if (!shot) return [];
        const num = d.slides.findIndex((s) => s.id === slides[i]!.id) + 1;
        return [{ name: scope === "slide" ? `${base} - slide ${num}` : `${String(num).padStart(2, "0")}`, base64: shot.png }];
      });
      const saved = await save({ kind: "png", baseName: base, files });
      if (saved.status === "saved") setToast(files.length === 1 ? "Image saved." : `${files.length} images saved.`);
      else if (saved.status === "error") setToast(`Couldn't save: ${saved.message}`);
      else setToast(null);
    } catch (err) {
      setToast(`Couldn't make the images${err instanceof Error ? `: ${err.message}` : "."}`);
    } finally {
      setExporting(false);
    }
  };

  const exportPptx = async () => {
    setOpenMenu(null);
    if (exporting) return;
    const capture = window.karliDesktop?.captureDeck;
    const save = window.karliDesktop?.saveExport;
    if (!capture || !save) {
      setToast("PowerPoint downloads work in the Karli desktop app.");
      return;
    }
    setExporting(true);
    setToast("Making the PowerPoint…");
    try {
      const { buildDeckPptx } = await import("./slidesPptx");
      const base64 = await buildDeckPptx(deckRef.current, artifact.title, capture);
      const base = safeFileName(artifact.title);
      const saved = await save({ kind: "pptx", baseName: base, files: [{ name: base, base64 }] });
      if (saved.status === "saved") setToast("PowerPoint saved.");
      else if (saved.status === "error") setToast(`Couldn't save: ${saved.message}`);
      else setToast(null);
    } catch (err) {
      setToast(`Couldn't make the PowerPoint${err instanceof Error ? `: ${err.message}` : "."}`);
    } finally {
      setExporting(false);
    }
  };

  /* ------------------------------------------------------------ present */

  const startPresenting = () => {
    setOpenMenu(null);
    stopEditing();
    setPresenterWin(null);
    setPresenting(true);
  };

  /** Presenter view: the console opens in its own window; the audience sees the slides here. */
  const startPresenterView = () => {
    setOpenMenu(null);
    stopEditing();
    const w = openPresenterWindow();
    if (!w) setToast("Couldn't open the presenter window, so presenting without it.");
    setPresenterWin(w);
    setPresenting(true);
  };

  /* ----------------------------------------------------------- keyboard */

  const commandItems = React.useMemo(() => {
    const all = [...(editable ? KARLI_COMMANDS : []), ...layoutCommands()];
    const q = commandQuery.trim().toLowerCase();
    return q ? all.filter((c) => `${c.label} ${c.description}`.toLowerCase().includes(q)) : all;
  }, [commandQuery, editable]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (presenting) return;
      const studio = studioRef.current;
      if (!studio) return;
      const active = document.activeElement;
      const inStudio = active === document.body || (active && studio.contains(active)) || active === rootRef.current?.host;
      const t = e.target as HTMLElement | null;
      const typingElsewhere = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA") ;
      if (typingElsewhere || !inStudio) return;
      const sel = selectedRef.current;
      const mod = e.metaKey || e.ctrlKey;

      if (sel?.editing) {
        if (e.key === "Escape") {
          e.preventDefault();
          stopEditing();
        }
        return;
      }
      if (mod && e.key === "Enter") {
        e.preventDefault();
        if (e.altKey) startPresenterView();
        else startPresenting();
        return;
      }
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!editable) return;
      if (e.key === "/" && !mod) {
        e.preventDefault();
        setCommandQuery("");
        setCommandIndex(0);
        setOpenMenu("command");
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
        return;
      }
      if (multiRef.current.length > 1) {
        if (e.key === "Escape") {
          setSelected(null);
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          deleteGroup();
        } else if (mod && e.key.toLowerCase() === "d") {
          e.preventDefault();
          duplicateGroup();
        } else if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          nudgeGroup(
            e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
            e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
          );
        }
        return;
      }
      if (sel) {
        if (e.key === "Escape") {
          setSelected(null);
          return;
        }
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          deleteSelected();
          return;
        }
        if (mod && e.key.toLowerCase() === "d") {
          e.preventDefault();
          duplicateSelected();
          return;
        }
        if (e.key === "Enter") {
          const el = selectedEl();
          if (el && isTextEditable(el)) {
            e.preventDefault();
            el.setAttribute("contenteditable", "true");
            el.focus();
            setSelected({ ...sel, editing: true });
          }
          return;
        }
        if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          mutateSelected((el) => {
            const t2 = readTranslate(el);
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            writeTranslate(el, t2.x + dx, t2.y + dy);
          });
          return;
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        const next = deckRef.current.slides[activeIndex + 1];
        if (next) selectSlide(next.id);
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        const prev = deckRef.current.slides[activeIndex - 1];
        if (prev) selectSlide(prev.id);
      } else if ((e.key === "Delete" || e.key === "Backspace") && activeSlide) {
        e.preventDefault();
        deleteSlide(activeSlide.id);
      } else if (mod && e.key.toLowerCase() === "d" && activeSlide) {
        e.preventDefault();
        dupSlide(activeSlide.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Close popovers on outside click.
  React.useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("[data-slides-popover]") || t?.closest("[data-slides-popover-trigger]")) return;
      setOpenMenu(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [openMenu]);

  /* -------------------------------------------------------------- render */

  const starts = sectionStarts(deck);
  const notes = activeSlide ? getSlideNotes(activeSlide.html) : "";
  const selectedElNow = selected ? findByPath(rootRef.current, selected.path) : null;
  const selKind = selectedElNow
    ? isTextEditable(selectedElNow)
      ? "text"
      : selectedElNow.tagName === "X-CONNECTOR"
        ? "connector"
        : selectedElNow.tagName === "DIV" || selectedElNow.tagName === "X-SHAPE"
          ? "shape"
          : "other"
    : null;
  const stageOrigin = stageRef.current?.getBoundingClientRect();
  const ends = selKind === "connector" && selectedElNow && stageOrigin && editable && !selected?.editing ? connectorEnds(selectedElNow) : null;
  const groupRect =
    multiRects.length > 1
      ? (() => {
          const l = Math.min(...multiRects.map((r) => r.left));
          const t = Math.min(...multiRects.map((r) => r.top));
          const r2 = Math.max(...multiRects.map((r) => r.left + r.width));
          const b = Math.max(...multiRects.map((r) => r.top + r.height));
          return { left: l, top: t, width: r2 - l, height: b - t };
        })()
      : null;
  const slideMenuId = openMenu && typeof openMenu === "object" ? openMenu.slideMenu : null;
  const slideRect = guides.length > 0 ? rectOf(rootRef.current?.querySelector("section") ?? null) : null;

  return (
    <div
      ref={studioRef}
      className="karli-slides-studio"
      style={{ ["--karli-slides-rail" as string]: `${RAIL_WIDTH}px` }}
    >
      {/* Title pill */}
      <div className="karli-slides-titlebar">
        <div className="karli-slides-titlepill">
          <button
            type="button"
            className="karli-slides-titlepill-btn"
            data-slides-popover-trigger
            aria-haspopup="menu"
            aria-expanded={openMenu === "deck"}
            onClick={() => setOpenMenu((m) => (m === "deck" ? null : "deck"))}
          >
            <Presentation size={16} weight="duotone" className="karli-slides-titlepill-icon" />
            <span className="karli-slides-titlepill-title">{artifact.title || "Presentation"}</span>
            <span className="karli-slides-titlepill-count">
              {activeIndex + 1} / {deck.slides.length}
            </span>
            <CaretDown size={12} weight="bold" />
          </button>
          <button
            type="button"
            className="karli-slides-present-btn"
            title="Present (⌘↵)"
            onClick={startPresenting}
          >
            <Play size={13} weight="fill" />
            <span>Present</span>
          </button>
        </div>
        {openMenu === "deck" ? (
          <div className="karli-doc-menu karli-slides-deck-menu" data-slides-popover role="menu">
            <button type="button" role="menuitem" onClick={startPresenting}>
              <span className="karli-doc-menu-icon"><Play size={15} /></span>
              <span className="karli-doc-menu-text">Present</span>
              <kbd>⌘↵</kbd>
            </button>
            <button type="button" role="menuitem" onClick={startPresenterView}>
              <span className="karli-doc-menu-icon"><Monitor size={15} /></span>
              <span className="karli-doc-menu-text">Presenter view</span>
              <kbd>⌥⌘↵</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); setNotesOpen((o) => !o); }}>
              <span className="karli-doc-menu-icon"><Note size={15} /></span>
              <span className="karli-doc-menu-text">{notesOpen ? "Hide speaker notes" : "Show speaker notes"}</span>
            </button>
            {editable ? (
              <>
                <button type="button" role="menuitem" onClick={() => setOpenMenu("layouts")} data-slides-popover-trigger>
                  <span className="karli-doc-menu-icon"><Plus size={15} /></span>
                  <span className="karli-doc-menu-text">New slide</span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setOpenMenu("command"); setCommandQuery(""); setCommandIndex(0); }} data-slides-popover-trigger>
                  <span className="karli-doc-menu-icon"><KarliMark size={15} /></span>
                  <span className="karli-doc-menu-text">Ask Karli about this slide</span>
                  <kbd>/</kbd>
                </button>
                <div className="karli-doc-menu-sep" />
                <div className="karli-doc-menu-row">
                  <span>Slide size</span>
                  <span className="karli-doc-seg" role="radiogroup" aria-label="Slide size">
                    {(["16:9", "4:3"] as const).map((sz) => (
                      <button key={sz} type="button" role="radio" aria-checked={deck.size === sz} data-active={deck.size === sz ? "true" : "false"} onClick={() => setDeckSize(sz)}>
                        {sz}
                      </button>
                    ))}
                  </span>
                </div>
              </>
            ) : null}
            <div className="karli-doc-menu-sep" />
            <button type="button" role="menuitem" disabled={exporting} onClick={() => void exportPptx()}>
              <span className="karli-doc-menu-icon"><FilePpt size={15} /></span>
              <span className="karli-doc-menu-text">Download as PowerPoint</span>
            </button>
            <button type="button" role="menuitem" disabled={exporting} onClick={() => void exportPdf(false)}>
              <span className="karli-doc-menu-icon"><FilePdf size={15} /></span>
              <span className="karli-doc-menu-text">Download as PDF</span>
            </button>
            <button type="button" role="menuitem" disabled={exporting} onClick={() => void exportPdf(true)}>
              <span className="karli-doc-menu-icon"><FilePdf size={15} /></span>
              <span className="karli-doc-menu-text">PDF with speaker notes</span>
            </button>
            <button type="button" role="menuitem" disabled={exporting} onClick={() => void exportPng("slide")}>
              <span className="karli-doc-menu-icon"><FileImage size={15} /></span>
              <span className="karli-doc-menu-text">This slide as PNG</span>
            </button>
            <button type="button" role="menuitem" disabled={exporting} onClick={() => void exportPng("all")}>
              <span className="karli-doc-menu-icon"><Images size={15} /></span>
              <span className="karli-doc-menu-text">All slides as PNGs</span>
            </button>
            <button type="button" role="menuitem" onClick={exportHtml}>
              <span className="karli-doc-menu-icon"><DownloadSimple size={15} /></span>
              <span className="karli-doc-menu-text">Download as web page</span>
            </button>
            <div className="karli-doc-menu-sep" />
            <div className="karli-doc-menu-foot">
              <span>{deck.slides.length} {deck.slides.length === 1 ? "slide" : "slides"}</span>
              <span>{saveStatus === "saving" ? "Saving…" : "All edits saved"}</span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Thumbnail rail */}
      <nav className="karli-slides-rail" aria-label="Slides">
        <div
          className="karli-slides-rail-list"
          onDragOver={(e) => {
            if (!editable) return;
            e.preventDefault();
          }}
          onDrop={(e) => {
            const id = e.dataTransfer.getData("text/x-karli-slide");
            if (id && dragOverIndex !== null) {
              const from = deckRef.current.slides.findIndex((s) => s.id === id);
              commitDeck(moveSlide(deckRef.current, id, from < dragOverIndex ? dragOverIndex - 1 : dragOverIndex));
            }
            setDragOverIndex(null);
          }}
        >
          {deck.slides.map((slide, i) => {
            const section = starts.get(slide.id);
            const skipped = isSlideSkipped(slide.html);
            return (
              <React.Fragment key={slide.id}>
                {section ? (
                  <div className="karli-slides-section">
                    <Rows size={12} />
                    <input
                      aria-label="Section description"
                      value={section.description}
                      placeholder="Describe this section"
                      readOnly={!editable}
                      onChange={(e) => renameSection(section.id, e.target.value)}
                    />
                  </div>
                ) : null}
                <div
                  className="karli-slides-thumb-row"
                  data-active={slide.id === activeSlide?.id ? "true" : "false"}
                  data-skipped={skipped ? "true" : "false"}
                  data-drop={dragOverIndex === i ? "before" : dragOverIndex === i + 1 && i === deck.slides.length - 1 ? "after" : undefined}
                  draggable={editable}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/x-karli-slide", slide.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setDragOverIndex(e.clientY < r.top + r.height / 2 ? i : i + 1);
                  }}
                  onDragEnd={() => setDragOverIndex(null)}
                  onContextMenu={(e) => {
                    if (!editable) return;
                    e.preventDefault();
                    setActiveId(slide.id);
                    setOpenMenu({ slideMenu: slide.id });
                  }}
                >
                  <span className="karli-slides-thumb-num">{i + 1}</span>
                  <button
                    type="button"
                    className="karli-slides-thumb"
                    aria-label={`Slide ${i + 1}${getSlideTitle(slide.html) ? `: ${getSlideTitle(slide.html)}` : ""}`}
                    aria-current={slide.id === activeSlide?.id ? "true" : undefined}
                    onClick={() => selectSlide(slide.id)}
                  >
                    <SlideView slideId={slide.id} html={slide.html} css={deck.css} size={deck.size} width={THUMB_WIDTH} mode="thumb" />
                    {skipped ? (
                      <span className="karli-slides-thumb-badge" title="Skipped when presenting"><EyeSlash size={12} /></span>
                    ) : null}
                  </button>
                  {editable ? (
                    <button
                      type="button"
                      className="karli-slides-thumb-more"
                      aria-label={`More actions for slide ${i + 1}`}
                      data-slides-popover-trigger
                      onClick={() => {
                        setActiveId(slide.id);
                        setOpenMenu((m) => (m && typeof m === "object" && m.slideMenu === slide.id ? null : { slideMenu: slide.id }));
                      }}
                    >
                      <DotsThree size={16} weight="bold" />
                    </button>
                  ) : null}
                  {slideMenuId === slide.id ? (
                    <div className="karli-doc-menu karli-slides-slide-menu" data-slides-popover role="menu">
                      <button type="button" role="menuitem" onClick={() => dupSlide(slide.id)}>
                        <span className="karli-doc-menu-icon"><Copy size={15} /></span>
                        <span className="karli-doc-menu-text">Duplicate</span>
                        <kbd>⌘D</kbd>
                      </button>
                      <button type="button" role="menuitem" onClick={() => toggleSkip(slide.id)}>
                        <span className="karli-doc-menu-icon">{skipped ? <Eye size={15} /> : <EyeSlash size={15} />}</span>
                        <span className="karli-doc-menu-text">{skipped ? "Show when presenting" : "Skip when presenting"}</span>
                      </button>
                      <button type="button" role="menuitem" disabled={i === 0} onClick={() => shiftSlide(slide.id, -1)}>
                        <span className="karli-doc-menu-icon"><ArrowUp size={15} /></span>
                        <span className="karli-doc-menu-text">Move up</span>
                      </button>
                      <button type="button" role="menuitem" disabled={i === deck.slides.length - 1} onClick={() => shiftSlide(slide.id, 1)}>
                        <span className="karli-doc-menu-icon"><ArrowDown size={15} /></span>
                        <span className="karli-doc-menu-text">Move down</span>
                      </button>
                      {section ? (
                        <button type="button" role="menuitem" onClick={() => removeSectionAt(slide.id)}>
                          <span className="karli-doc-menu-icon"><Rows size={15} /></span>
                          <span className="karli-doc-menu-text">Remove section break</span>
                        </button>
                      ) : (
                        <button type="button" role="menuitem" onClick={() => startSectionAt(slide.id)}>
                          <span className="karli-doc-menu-icon"><Rows size={15} /></span>
                          <span className="karli-doc-menu-text">Start a section here</span>
                        </button>
                      )}
                      <div className="karli-doc-menu-sep" />
                      <button type="button" role="menuitem" className="karli-doc-menu-danger" onClick={() => deleteSlide(slide.id)}>
                        <span className="karli-doc-menu-icon"><Trash size={15} /></span>
                        <span className="karli-doc-menu-text">Delete slide</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        {editable ? (
          <div className="karli-slides-rail-foot">
            <button
              type="button"
              className="karli-slides-add"
              data-slides-popover-trigger
              onClick={() => setOpenMenu((m) => (m === "layouts" ? null : "layouts"))}
            >
              <Plus size={14} weight="bold" />
              <span>New slide</span>
            </button>
          </div>
        ) : null}
        {openMenu === "layouts" ? (
          <div className="karli-doc-menu karli-slides-layouts" data-slides-popover role="menu" aria-label="Choose a layout">
            <div className="karli-doc-menu-label">New slide</div>
            <div className="karli-slides-layout-grid">
              {SLIDE_LAYOUTS.map((layout) => (
                <button key={layout.id} type="button" role="menuitem" className="karli-slides-layout" onClick={() => addSlide(layout.id)}>
                  <SlideView slideId={`layout-${layout.id}`} html={layout.build(`layout-${layout.id}`)} css={deck.css} size={deck.size} width={128} mode="thumb" />
                  <span>{layout.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </nav>

      {/* Stage */}
      <div
        ref={stageRef}
        className="karli-slides-stage"
        onPointerDown={(e) => {
          // Pressing the grey around the slide: clear the selection, or drag a box to select.
          if (e.button !== 0 || e.target !== e.currentTarget) return;
          stopEditing();
          setOpenMenu(null);
          if (editable) beginMarquee(e.nativeEvent);
          else setSelected(null);
        }}
      >
        {activeSlide ? (
          <div className="karli-slides-canvas" style={{ width: stageSlideWidth }}>
            <SlideView
              key={activeSlide.id}
              slideId={activeSlide.id}
              html={activeSlide.html}
              css={deck.css}
              size={deck.size}
              width={stageSlideWidth}
              mode="edit"
              className="karli-slides-slide"
              onRender={handleRender}
            />
          </div>
        ) : null}
        {hoverRect && (!selRect || hoverRect.left !== selRect.left || hoverRect.top !== selRect.top) ? (
          <div className="karli-slides-hover" style={hoverRect} aria-hidden="true" />
        ) : null}
        {selRect ? (
          <div className="karli-slides-sel" data-editing={selected?.editing ? "true" : "false"} style={selRect} aria-hidden="true">
            {!selected?.editing && editable && selKind !== "connector"
              ? (selKind === "text" ? TEXT_HANDLES : ALL_HANDLES).map((h) => (
                  <span key={h} data-h={h} onPointerDown={(e) => startResize(h, e)} />
                ))
              : null}
          </div>
        ) : null}
        {ends && stageOrigin
          ? ([1, 2] as const).map((end) => {
              const p = end === 1 ? ends.a : ends.b;
              return (
                <span
                  key={end}
                  className="karli-slides-endpoint"
                  title="Drag to move this end"
                  style={{ left: p.x - stageOrigin.left, top: p.y - stageOrigin.top }}
                  onPointerDown={(e) => startEndDrag(end, e)}
                />
              );
            })
          : null}
        {multiRects.length > 1
          ? multiRects.map((r, i) => <div key={i} className="karli-slides-multi" style={r} aria-hidden="true" />)
          : null}
        {groupRect ? <div className="karli-slides-group" style={groupRect} aria-hidden="true" /> : null}
        {marquee ? <div className="karli-slides-marquee" style={marquee} aria-hidden="true" /> : null}
        {guides.length > 0 && slideRect
          ? guides.map((g, i) =>
              g.axis === "x" ? (
                <div key={i} className="karli-slides-guide" data-axis="x" aria-hidden="true" style={{ left: slideRect.left + g.pos * scale, top: slideRect.top, height: slideRect.height }} />
              ) : (
                <div key={i} className="karli-slides-guide" data-axis="y" aria-hidden="true" style={{ top: slideRect.top + g.pos * scale, left: slideRect.left, width: slideRect.width }} />
              ),
            )
          : null}
        {sizeTip && selRect ? (
          <div className="karli-slides-sizetip" style={{ left: selRect.left + selRect.width / 2, top: selRect.top + selRect.height + 10 }}>
            {sizeTip}
          </div>
        ) : null}
        {isSlideSkipped(activeSlide?.html ?? "") ? (
          <div className="karli-slides-skipped-pill"><EyeSlash size={13} /> Skipped when presenting</div>
        ) : null}
      </div>

      {/* Several objects */}
      {multi.length > 1 && groupRect ? (
        <div className="karli-slides-context" role="toolbar" aria-label={`${multi.length} objects selected`} onPointerDown={(e) => e.preventDefault()}>
          <span className="karli-slides-context-count">{multi.length} selected</span>
          {editable ? (
            <>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Align left edges" title="Align left" onClick={() => alignGroup("left")}><AlignLeft size={16} /></button>
              <button type="button" aria-label="Centre horizontally" title="Centre horizontally" onClick={() => alignGroup("center")}><AlignCenterHorizontal size={16} /></button>
              <button type="button" aria-label="Align right edges" title="Align right" onClick={() => alignGroup("right")}><AlignRight size={16} /></button>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Align top edges" title="Align top" onClick={() => alignGroup("top")}><AlignTop size={16} /></button>
              <button type="button" aria-label="Centre vertically" title="Centre vertically" onClick={() => alignGroup("middle")}><AlignCenterVertical size={16} /></button>
              <button type="button" aria-label="Align bottom edges" title="Align bottom" onClick={() => alignGroup("bottom")}><AlignBottom size={16} /></button>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Space evenly across" title={multi.length < 3 ? "Select 3 or more to space evenly" : "Space evenly across"} disabled={multi.length < 3} onClick={() => distributeGroup("x")}><ArrowsHorizontal size={16} /></button>
              <button type="button" aria-label="Space evenly down" title={multi.length < 3 ? "Select 3 or more to space evenly" : "Space evenly down"} disabled={multi.length < 3} onClick={() => distributeGroup("y")}><ArrowsVertical size={16} /></button>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Duplicate" title="Duplicate (⌘D)" onClick={duplicateGroup}><Copy size={16} /></button>
              <button type="button" aria-label="Delete" title="Delete" onClick={deleteGroup}><Trash size={16} /></button>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Selection toolbar */}
      {selected && selRect ? (
        <div className="karli-slides-context" role="toolbar" aria-label="Selection" onPointerDown={(e) => e.preventDefault()}>
          {editable && selKind === "text" ? (
            <>
              <button type="button" aria-label="Bold" title="Bold (⌘B)" onClick={() => toggleInline("bold")}><TextB size={16} weight="bold" /></button>
              <button type="button" aria-label="Italic" title="Italic (⌘I)" onClick={() => toggleInline("italic")}><TextItalic size={16} /></button>
              <button type="button" aria-label="Underline" title="Underline (⌘U)" onClick={() => toggleInline("underline")}><TextUnderline size={16} /></button>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Smaller text" title="Smaller" onClick={() => bumpFontSize(-4)} className="karli-slides-size-btn">A−</button>
              <button type="button" aria-label="Larger text" title="Larger" onClick={() => bumpFontSize(4)} className="karli-slides-size-btn">A+</button>
              <span className="karli-slides-context-sep" />
              <button type="button" aria-label="Align left" onClick={() => setAlign("left")}><TextAlignLeft size={16} /></button>
              <button type="button" aria-label="Align center" onClick={() => setAlign("center")}><TextAlignCenter size={16} /></button>
              <button type="button" aria-label="Align right" onClick={() => setAlign("right")}><TextAlignRight size={16} /></button>
              <span className="karli-slides-context-sep" />
              <button type="button" className="karli-slides-color-btn" aria-label="Text colour" title="Text colour" aria-expanded={colorOpen} onClick={() => setColorOpen((v) => !v)}>
                <span className="karli-slides-color-glyph">A</span>
                <CaretDown size={10} weight="bold" />
              </button>
              <span className="karli-slides-context-sep" />
            </>
          ) : null}
          {editable && (selKind === "shape" || selKind === "connector") ? (
            <>
              <button type="button" className="karli-slides-color-btn" aria-label={selKind === "connector" ? "Line colour" : "Fill colour"} title={selKind === "connector" ? "Line colour" : "Fill colour"} aria-expanded={colorOpen} onClick={() => setColorOpen((v) => !v)}>
                <PaintBucket size={16} />
                <CaretDown size={10} weight="bold" />
              </button>
              <span className="karli-slides-context-sep" />
            </>
          ) : null}
          {onCommentOnElement ? (
            <button type="button" aria-label="Comment" title="Comment" onClick={commentOnSelection}><ChatCircle size={16} /></button>
          ) : null}
          {onPointElementToKarli ? (
            <button type="button" className="karli-slides-ask" onClick={askAboutSelection}>
              <KarliMark size={16} />
              <span>Ask Karli</span>
            </button>
          ) : null}
          {editable ? (
            <>
              <button type="button" aria-label="Duplicate" title="Duplicate (⌘D)" onClick={duplicateSelected}><Copy size={16} /></button>
              <button type="button" aria-label="Delete" title="Delete" onClick={deleteSelected}><Trash size={16} /></button>
            </>
          ) : null}
        </div>
      ) : null}
      {selected && selRect && colorOpen && editable && (selKind === "text" || selKind === "shape" || selKind === "connector") ? (
        <div className="karli-slides-color-pop" role="menu" aria-label={selKind === "text" ? "Text colour" : selKind === "connector" ? "Line colour" : "Fill colour"} onPointerDown={(e) => e.preventDefault()}>
          {(selKind === "shape" ? FILL_SWATCHES : TEXT_SWATCHES).map((c) => (
            <button
              key={c}
              type="button"
              role="menuitem"
              className="karli-slides-swatch"
              aria-label={c}
              style={{ background: c }}
              onClick={() => {
                if (selKind === "shape") setFill(c);
                else setTextColor(c);
                setColorOpen(false);
              }}
            />
          ))}
        </div>
      ) : null}

      {/* Speaker notes */}
      <div className="karli-slides-notes-wrap" data-open={notesOpen ? "true" : "false"}>
        {notesOpen && activeSlide ? (
          <div className="karli-slides-notes">
            <div className="karli-slides-notes-head">
              <span>Speaker notes · slide {activeIndex + 1}</span>
              <button type="button" aria-label="Hide speaker notes" onClick={() => setNotesOpen(false)}><X size={13} weight="bold" /></button>
            </div>
            <NotesField
              key={activeSlide.id}
              value={notes}
              readOnly={!editable}
              onChange={(text) => {
                const slide = deckRef.current.slides.find((s) => s.id === activeSlide.id);
                if (slide) commitDeck(updateSlideHtml(deckRef.current, slide.id, setSlideNotes(slide.html, text)));
              }}
            />
          </div>
        ) : (
          <button type="button" className="karli-slides-notes-pill" onClick={() => setNotesOpen(true)}>
            <Note size={14} />
            <span>{notes ? "Notes" : "Add notes"}</span>
          </button>
        )}
      </div>

      {/* Command menu ("/") */}
      {openMenu === "command" ? (
        <div className="karli-doc-menu karli-doc-slash karli-slides-command" data-slides-popover role="dialog" aria-label="Slide commands">
          <input
            autoFocus
            className="karli-slides-command-input"
            placeholder="Ask Karli or add a slide…"
            value={commandQuery}
            onChange={(e) => {
              setCommandQuery(e.target.value);
              setCommandIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCommandIndex((i) => Math.min(commandItems.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCommandIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const item = commandItems[commandIndex];
                if (item) runCommand(item);
                else if (commandQuery.trim() && activeSlide) {
                  onSendToKarli(`${commandQuery.trim()} ${slideContext(activeSlide.id)}`);
                  setOpenMenu(null);
                  setToast("Karli is working on it…");
                }
              } else if (e.key === "Escape") {
                e.preventDefault();
                setOpenMenu(null);
              }
            }}
          />
          <div className="karli-slides-command-list" role="listbox">
            {commandItems.map((item, i) => (
              <React.Fragment key={item.id}>
                {i === 0 || commandItems[i - 1]!.group !== item.group ? <div className="karli-doc-menu-label">{item.group}</div> : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === commandIndex}
                  className="karli-doc-slash-item"
                  data-group={item.group === "Karli" ? "Karli" : "Insert"}
                  data-active={i === commandIndex ? "true" : "false"}
                  onMouseEnter={() => setCommandIndex(i)}
                  onClick={() => runCommand(item)}
                >
                  <span className="karli-doc-slash-tile" aria-hidden="true">
                    {item.group === "Karli" ? <KarliMark size={16} /> : <Presentation size={16} />}
                  </span>
                  <span className="karli-doc-slash-text">
                    <span className="karli-doc-slash-label">{item.label}</span>
                    <span className="karli-doc-slash-desc">{item.description}</span>
                  </span>
                </button>
              </React.Fragment>
            ))}
            {commandItems.length === 0 ? (
              <div className="karli-doc-menu-hint">Press Enter to ask Karli: “{commandQuery}”</div>
            ) : null}
          </div>
        </div>
      ) : null}

      {toast ? <div className="karli-slides-toast" role="status">{toast}</div> : null}

      {presenting ? (
        <PresentView
          deck={deck}
          startId={activeSlide?.id ?? deck.slides[0]?.id ?? ""}
          presenterWindow={presenterWin}
          onExit={(lastId) => {
            setPresenting(false);
            setPresenterWin(null);
            if (lastId) setActiveId(lastId);
          }}
        />
      ) : null}

    </div>
  );
}

/* ============================================================ notes field */

function NotesField({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (text: string) => void }) {
  const [text, setText] = React.useState(value);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <textarea
      className="karli-slides-notes-field"
      value={text}
      readOnly={readOnly}
      placeholder="Speaker notes. Never shown on the slide."
      maxLength={4000}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => onChange(next), 500);
      }}
      onBlur={() => {
        if (timer.current) {
          clearTimeout(timer.current);
          timer.current = null;
          onChange(text);
        }
      }}
    />
  );
}

/* ============================================================ present mode */

const PRESENTER_FRAME = "karli-presenter";

/**
 * Opens (or re-uses) the presenter console: a same-origin about:blank window the app draws into
 * with a portal. Call it from a click or key handler so it isn't blocked as a popup.
 */
function openPresenterWindow(): Window | null {
  let w: Window | null = null;
  try {
    w = window.open("", PRESENTER_FRAME, "popup,width=1180,height=760");
  } catch {
    return null;
  }
  if (!w) return null;
  try {
    const doc = w.document;
    doc.title = "Presenter view";
    doc.head.querySelectorAll("[data-karli-copied]").forEach((n) => n.remove());
    for (const node of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
      const copy = doc.importNode(node, true) as HTMLElement;
      if (node instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = node.href;
      copy.setAttribute("data-karli-copied", "");
      doc.head.appendChild(copy);
    }
    const theme = document.documentElement.getAttribute("data-theme");
    if (theme) doc.documentElement.setAttribute("data-theme", theme);
    doc.body.className = "karli-presenter-body";
    w.focus();
  } catch {
    w.close();
    return null;
  }
  return w;
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface PresentViewProps {
  deck: SlideDeck;
  startId: string;
  /** A presenter console window opened by the click that started the show. */
  presenterWindow: Window | null;
  onExit: (lastId: string | null) => void;
}

function PresentView({ deck, startId, presenterWindow, onExit }: PresentViewProps) {
  const shown = React.useMemo(() => deck.slides.filter((s) => !isSlideSkipped(s.html)), [deck.slides]);
  const startIndex = Math.max(0, shown.findIndex((s) => s.id === startId));
  const [index, setIndex] = React.useState(startIndex);
  const [step, setStep] = React.useState(0);
  const [showNotes, setShowNotes] = React.useState(false);
  const [blank, setBlank] = React.useState<"black" | "white" | null>(null);
  const [box, setBox] = React.useState({ width: window.innerWidth, height: window.innerHeight });
  const [chrome, setChrome] = React.useState(true);
  const [consoleWin, setConsoleWin] = React.useState<Window | null>(presenterWindow);
  const [timer, setTimer] = React.useState<{ base: number; since: number | null }>(() => ({ base: 0, since: Date.now() }));
  const [now, setNow] = React.useState(() => Date.now());
  const ref = React.useRef<HTMLDivElement>(null);
  const jumpRef = React.useRef("");
  /** Set while we leave full screen on purpose (to reveal the console), so the show keeps going. */
  const keepShowRef = React.useRef(false);
  const slide = shown[index];
  const steps = slide ? countFragmentSteps(slide.html) : 0;
  const nativeW = slideWidth(deck.size);

  const onExitRef = React.useRef(onExit);
  onExitRef.current = onExit;
  const shownRef = React.useRef(shown);
  shownRef.current = shown;
  const indexRef = React.useRef(index);
  indexRef.current = index;
  const consoleRef = React.useRef(consoleWin);
  consoleRef.current = consoleWin;

  const exit = React.useCallback(() => onExitRef.current(shownRef.current[indexRef.current]?.id ?? null), []);

  // Full screen when presenting alone. With the console open, only when there is a second
  // screen: on one screen a full-screen space would hide the console window.
  React.useEffect(() => {
    const el = ref.current;
    el?.focus();
    const extended = (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
    let entered = false;
    if (!presenterWindow || extended) el?.requestFullscreen?.().catch(() => undefined);
    const onResize = () => setBox({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    const onFs = () => {
      if (document.fullscreenElement) entered = true;
      else if (entered) {
        entered = false;
        if (keepShowRef.current) keepShowRef.current = false;
        else exit();
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The console closes with the show; if someone closes it, the show goes on without it.
  React.useEffect(
    () => () => {
      const w = consoleRef.current;
      if (w && !w.closed) w.close();
    },
    [],
  );
  React.useEffect(() => {
    if (!consoleWin) return;
    const t = setInterval(() => {
      if (consoleWin.closed) setConsoleWin(null);
    }, 500);
    return () => clearInterval(t);
  }, [consoleWin]);

  React.useEffect(() => {
    if (!consoleWin) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [consoleWin]);

  React.useEffect(() => {
    if (!chrome) return;
    const t = setTimeout(() => setChrome(false), 2200);
    return () => clearTimeout(t);
  }, [chrome, index]);

  const next = () => {
    if (step < steps) setStep(step + 1);
    else if (index < shown.length - 1) {
      setIndex(index + 1);
      setStep(0);
    }
  };
  const prev = () => {
    if (step > 0) setStep(step - 1);
    else if (index > 0) {
      const p = shown[index - 1]!;
      setIndex(index - 1);
      setStep(countFragmentSteps(p.html));
    }
  };
  const goTo = (i: number) => {
    if (i < 0 || i >= shown.length) return;
    setIndex(i);
    setStep(0);
  };

  const openConsole = () => {
    if (consoleWin && !consoleWin.closed) {
      consoleWin.focus();
      return;
    }
    const w = openPresenterWindow();
    if (!w) return;
    setConsoleWin(w);
    // On a single screen a full-screen space would hide the console: present in the window instead.
    const extended = (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
    if (!extended && document.fullscreenElement) {
      keepShowRef.current = true;
      document.exitFullscreen().catch(() => {
        keepShowRef.current = false;
      });
    }
  };

  const handleKey = (e: { key: string; preventDefault: () => void }) => {
    const key = e.key;
    // Any key lifts a blank screen (PowerPoint behaviour); B/W toggle it.
    if (key === "b" || key === "B" || key === ".") {
      setBlank((v) => (v === "black" ? null : "black"));
      return;
    }
    if (key === "w" || key === "W" || key === ",") {
      setBlank((v) => (v === "white" ? null : "white"));
      return;
    }
    if (blank && key !== "Escape") {
      setBlank(null);
      return;
    }
    if (/^[0-9]$/.test(key)) {
      jumpRef.current = (jumpRef.current + key).slice(-4);
      return;
    }
    if (key === "Enter" && jumpRef.current) {
      e.preventDefault();
      const n = Number(jumpRef.current);
      jumpRef.current = "";
      goTo(n - 1);
      return;
    }
    jumpRef.current = "";
    if (key === "s" || key === "n" || key === "S" || key === "N") {
      // With the console open, notes live there, never on the audience's screen.
      if (!consoleRef.current) setShowNotes((v) => !v);
    } else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) {
      e.preventDefault();
      next();
    } else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) {
      e.preventDefault();
      prev();
    } else if (key === "Home") {
      goTo(0);
    } else if (key === "End") {
      goTo(shown.length - 1);
    } else if (key === "Escape") {
      e.preventDefault();
      exit();
    }
  };
  const handleKeyRef = React.useRef(handleKey);
  handleKeyRef.current = handleKey;

  // Keys pressed in the console window drive the show too.
  React.useEffect(() => {
    if (!consoleWin) return;
    const onKey = (e: KeyboardEvent) => handleKeyRef.current(e);
    consoleWin.addEventListener("keydown", onKey);
    return () => {
      try {
        consoleWin.removeEventListener("keydown", onKey);
      } catch {
        /* window already gone */
      }
    };
  }, [consoleWin]);

  const width = Math.floor(Math.min(box.width, (box.height * nativeW) / SLIDE_HEIGHT));
  const notes = slide ? getSlideNotes(slide.html) : "";
  const running = timer.since !== null;
  const elapsed = timer.base + (timer.since !== null ? now - timer.since : 0);

  return (
    <>
      {createPortal(
        <div
          ref={ref}
          className="karli-slides-present"
          tabIndex={-1}
          onKeyDown={(e) => handleKey(e)}
          onPointerMove={() => setChrome(true)}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            if (blank) {
              setBlank(null);
              return;
            }
            next();
          }}
          role="dialog"
          aria-label="Presenting"
        >
          {slide ? (
            <div className="karli-slides-present-stage" key={slide.id}>
              <SlideView slideId={slide.id} html={slide.html} css={deck.css} size={deck.size} width={width} mode="present" fragmentStep={step} />
            </div>
          ) : (
            <p className="karli-slides-present-empty">Every slide is skipped.</p>
          )}
          {blank ? <div className="karli-slides-present-blank" data-tone={blank} /> : null}
          <div className="karli-slides-present-progress" style={{ width: `${shown.length ? ((index + 1) / shown.length) * 100 : 0}%` }} />
          {showNotes && !consoleWin ? (
            <div className="karli-slides-present-notes">{notes || "No speaker notes on this slide."}</div>
          ) : null}
          <div className="karli-slides-present-bar" data-visible={chrome ? "true" : "false"}>
            <button type="button" aria-label="Previous slide" onClick={prev}><ArrowLeft size={15} /></button>
            <span>{index + 1} / {shown.length}</span>
            <button type="button" aria-label="Next slide" onClick={next}><ArrowRight size={15} /></button>
            <span className="karli-slides-present-sep" />
            {!consoleWin ? (
              <button type="button" aria-label="Speaker notes" title="Speaker notes (S)" data-active={showNotes ? "true" : "false"} onClick={() => setShowNotes((v) => !v)}><Note size={15} /></button>
            ) : null}
            <button type="button" aria-label="Presenter view" title="Presenter view" data-active={consoleWin ? "true" : "false"} onClick={openConsole}><Monitor size={15} /></button>
            <button type="button" aria-label="Stop presenting" title="Stop presenting (Esc)" onClick={exit}><X size={15} weight="bold" /></button>
          </div>
        </div>,
        document.body,
      )}
      {consoleWin && !consoleWin.closed
        ? createPortal(
            <PresenterConsole
              win={consoleWin}
              deck={deck}
              shown={shown}
              index={index}
              step={step}
              steps={steps}
              elapsed={elapsed}
              now={now}
              running={running}
              onToggleTimer={() =>
                setTimer((t) => (t.since !== null ? { base: t.base + (Date.now() - t.since), since: null } : { base: t.base, since: Date.now() }))
              }
              onResetTimer={() => setTimer((t) => ({ base: 0, since: t.since !== null ? Date.now() : null }))}
              onPrev={prev}
              onNext={next}
              onGoTo={goTo}
              onEnd={exit}
            />,
            consoleWin.document.body,
          )
        : null}
    </>
  );
}

/* ======================================================= presenter console */

interface PresenterConsoleProps {
  win: Window;
  deck: SlideDeck;
  shown: SlideDeck["slides"];
  index: number;
  step: number;
  steps: number;
  elapsed: number;
  now: number;
  running: boolean;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onPrev: () => void;
  onNext: () => void;
  onGoTo: (index: number) => void;
  onEnd: () => void;
}

function PresenterConsole({
  win,
  deck,
  shown,
  index,
  step,
  steps,
  elapsed,
  now,
  running,
  onToggleTimer,
  onResetTimer,
  onPrev,
  onNext,
  onGoTo,
  onEnd,
}: PresenterConsoleProps) {
  const [size, setSize] = React.useState({ w: win.innerWidth, h: win.innerHeight });
  const [fontSize, setFontSize] = React.useState(20);
  const [gridOpen, setGridOpen] = React.useState(false);
  React.useEffect(() => {
    const onResize = () => setSize({ w: win.innerWidth, h: win.innerHeight });
    win.addEventListener("resize", onResize);
    return () => win.removeEventListener("resize", onResize);
  }, [win]);

  const nativeW = slideWidth(deck.size);
  const slide = shown[index];
  const moreBuilds = step < steps;
  const upNext = moreBuilds ? slide : shown[index + 1];
  const upNextStep = moreBuilds ? step + 1 : 0;
  const notes = slide ? getSlideNotes(slide.html) : "";

  const pad = 24;
  const bodyH = Math.max(160, size.h - 60 - 68 - pad * 2);
  const cols = Math.max(320, size.w - pad * 3);
  const curW = Math.max(200, Math.floor(Math.min(cols * 0.58, (bodyH * nativeW) / SLIDE_HEIGHT)));
  const sideW = Math.max(160, cols - curW);
  const nextW = Math.max(140, Math.floor(Math.min(sideW, (bodyH * 0.4 * nativeW) / SLIDE_HEIGHT)));
  const clock = new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const thumbW = 180;

  return (
    <div className="karli-presenter">
      <header className="karli-presenter-top">
        <div className="karli-presenter-timer" data-running={running ? "true" : "false"}>
          <span className="karli-presenter-elapsed">{formatElapsed(elapsed)}</span>
          <button type="button" aria-label={running ? "Pause timer" : "Resume timer"} title={running ? "Pause" : "Resume"} onClick={onToggleTimer}>
            {running ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
          </button>
          <button type="button" aria-label="Reset timer" title="Reset" onClick={onResetTimer}>
            <ArrowCounterClockwise size={15} />
          </button>
        </div>
        <div className="karli-presenter-count">
          Slide {Math.min(index + 1, shown.length)} of {shown.length}
          {steps ? <span> · build {step} of {steps}</span> : null}
        </div>
        <div className="karli-presenter-right">
          <span className="karli-presenter-clock">{clock}</span>
          <button type="button" className="karli-presenter-pill" aria-expanded={gridOpen} onClick={() => setGridOpen((v) => !v)}>
            <SquaresFour size={15} /> All slides
          </button>
          <button type="button" className="karli-presenter-pill karli-presenter-end" onClick={onEnd}>End show</button>
        </div>
      </header>

      {gridOpen ? (
        <div className="karli-presenter-grid" role="listbox" aria-label="Jump to a slide">
          {shown.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={i === index}
              className="karli-presenter-grid-item"
              data-active={i === index ? "true" : "false"}
              onClick={() => {
                onGoTo(i);
                setGridOpen(false);
              }}
            >
              <SlideView slideId={s.id} html={s.html} css={deck.css} size={deck.size} width={thumbW} mode="thumb" />
              <span>{i + 1}</span>
            </button>
          ))}
        </div>
      ) : (
        <main className="karli-presenter-main" style={{ padding: pad, gap: pad }}>
          <section className="karli-presenter-current" style={{ width: curW }}>
            {slide ? (
              <SlideView key={slide.id} slideId={slide.id} html={slide.html} css={deck.css} size={deck.size} width={curW} mode="present" fragmentStep={step} className="karli-presenter-slide" />
            ) : (
              <p className="karli-presenter-muted">Every slide is skipped.</p>
            )}
          </section>
          <aside className="karli-presenter-side" style={{ width: sideW }}>
            <div className="karli-presenter-label">{moreBuilds ? "Next build" : "Next slide"}</div>
            {upNext ? (
              <SlideView key={`next-${upNext.id}-${upNextStep}`} slideId={upNext.id} html={upNext.html} css={deck.css} size={deck.size} width={nextW} mode="present" fragmentStep={upNextStep} className="karli-presenter-slide" />
            ) : (
              <div className="karli-presenter-endcard" style={{ width: nextW, height: Math.round((nextW * SLIDE_HEIGHT) / nativeW) }}>
                End of presentation
              </div>
            )}
            <div className="karli-presenter-notes-head">
              <span className="karli-presenter-label">Notes</span>
              <span className="karli-presenter-notes-size">
                <button type="button" aria-label="Smaller notes" onClick={() => setFontSize((f) => Math.max(12, f - 2))}>A−</button>
                <button type="button" aria-label="Larger notes" onClick={() => setFontSize((f) => Math.min(48, f + 2))}>A+</button>
              </span>
            </div>
            <div className="karli-presenter-notes" style={{ fontSize }}>
              {notes || <span className="karli-presenter-muted">No speaker notes on this slide.</span>}
            </div>
          </aside>
        </main>
      )}

      <footer className="karli-presenter-foot">
        <button type="button" onClick={onPrev} disabled={index === 0 && step === 0}>
          <ArrowLeft size={16} /> Previous
        </button>
        <button type="button" className="karli-presenter-next" onClick={onNext} disabled={index >= shown.length - 1 && !moreBuilds}>
          Next <ArrowRight size={16} />
        </button>
      </footer>
    </div>
  );
}
