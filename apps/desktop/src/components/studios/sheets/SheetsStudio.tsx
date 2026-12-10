import * as React from "react";
import {
  ArrowCounterClockwise,
  CaretDown,
  CaretLeft,
  CaretRight,
  ChartBar,
  Check,
  EyeSlash,
  Funnel,
  ListBullets,
  MagnifyingGlass,
  PaintBrushBroad,
  Plus,
  Sparkle,
  Table,
  Warning,
  X,
} from "@phosphor-icons/react";
import type { Artifact } from "@karli/protocol";
import {
  addrToA1,
  applyEdits,
  blankWorkbook,
  buildConditionalEvaluator,
  Calc,
  cellKey,
  changeDecimals,
  colToLetters,
  filledRange,
  filteredOutRows,
  formatValue,
  isError,
  isDatePattern,
  listRefs,
  parseCell,
  parseKey,
  parseRange,
  parseTyped,
  parseWorkbook,
  patternHasDate,
  patternHasTime,
  rectToA1,
  serialToIsoDate,
  serialToIsoTime,
  SUPPORTED_FUNCTIONS,
  type CellFormat,
  type CellRecord,
  type ColumnFilterCriteria,
  type ConditionalFormatRule,
  type Edit,
  type EditChange,
  type Rect,
  type Scalar,
  type SheetChart,
  type SheetColor,
  type SheetData,
  type Workbook,
} from "@karli/sheets";
import { KarliMark } from "../../KarliMark";
import { PillButton, StudioTitlePill } from "../StudioTitlePill";
import { ColumnHeaders, CellLayer, mergesOf, RowHeaders, tableBands, type CellsContext } from "./SheetCells";
import { SheetChartsLayer } from "./SheetCharts";
import { SheetCondFormatPanel } from "./SheetCondFormatPanel";
import { SheetFilterPopover } from "./SheetFilterPopover";
import { copyRange, parseCsv, parseHtmlTable, parseTsv, rectLabel, sheetToCsv, type SheetCopy } from "./sheetClipboard";
import { chipColors, REF_TINTS, useIsDark } from "./sheetColors";
import {
  autoRowHeights,
  buildLayout,
  fontPx,
  GUTTER,
  HEADER,
  hitTest,
  LAYER_ORIGIN,
  lineHeightPx,
  measureText,
  rectBoxes,
  rectPieces,
  rowHeightFor,
  shownText,
  visibleRange,
  type Layout,
  type Piece,
  type Quadrant,
  type Viewport,
} from "./sheetLayout";
import { Menu, Popover, type MenuItem } from "./SheetMenu";
import { FormatTools, type FormatActions } from "./SheetTools";

/* ------------------------------------------------------------------ types */

export interface SheetsStudioProps {
  artifact: Artifact;
  readOnly?: boolean;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
}

interface Cell {
  row: number;
  col: number;
}

interface Selection {
  anchor: Cell;
  focus: Cell;
  /** Earlier ranges of a ⌘-click multi-selection. */
  extra: Rect[];
  /** Whole rows / columns were picked from the headers. */
  whole?: "rows" | "cols" | "all";
}

interface Editing {
  row: number;
  col: number;
  text: string;
  /** "enter": typing replaced the cell, arrows finish. "edit": arrows move the caret. */
  mode: "enter" | "edit";
  where: "cell" | "bar";
  /** Text span of a reference picked by clicking or arrows (point mode). */
  pick: { start: number; end: number; anchor: Cell; focus: Cell } | null;
  caret: number;
}

interface KarliMarks {
  revision: number;
  at: number;
  changes: EditChange[];
}

interface DoneCard {
  summary: string;
  before: Workbook;
}

type OpenMenu =
  | { kind: "cell"; x: number; y: number }
  | { kind: "colHeader"; x: number; y: number; col: number }
  | { kind: "rowHeader"; x: number; y: number; row: number }
  | { kind: "tab"; box: DOMRect; sheetId: string }
  | { kind: "allSheets"; box: DOMRect }
  | { kind: "view"; box: DOMRect }
  | { kind: "figures"; box: DOMRect }
  | { kind: "tableSort"; box: DOMRect; col: number; tableId: string }
  | { kind: "colFilter"; box: DOMRect; col: number }
  | null;

const ZOOMS = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];
const DEFAULT_ROW = 28;
const OVERSCAN_ROWS = 6;
const OVERSCAN_COLS = 2;
const FIGURES = ["Sum", "Average", "Min", "Max", "Count", "Count numbers"] as const;
type Figure = (typeof FIGURES)[number];

const ERROR_TITLES: Record<string, string> = {
  "#DIV/0!": "Can't divide by zero",
  "#REF!": "The reference isn't valid",
  "#NAME?": "Unknown name",
  "#VALUE!": "Wrong kind of value",
  "#N/A": "Value not found",
  "#NUM!": "Number out of range",
  "#SPILL!": "The list can't spill",
  "#ERROR!": "The formula can't be read",
  "#CALC!": "Can't calculate this",
  "#TIMEOUT!": "This took too long",
  "#NULL!": "The ranges don't meet",
};

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function rectOf(a: Cell, b: Cell): Rect {
  return { r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
}

/** Grows a rectangle until no merged range is cut by its edges. */
function expandForMerges(rect: Rect, merges: Rect[]): Rect {
  let r = { ...rect };
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of merges) {
      if (m.r2 < r.r1 || m.r1 > r.r2 || m.c2 < r.c1 || m.c1 > r.c2) continue;
      const n = { r1: Math.min(r.r1, m.r1), c1: Math.min(r.c1, m.c1), r2: Math.max(r.r2, m.r2), c2: Math.max(r.c2, m.c2) };
      if (n.r1 !== r.r1 || n.c1 !== r.c1 || n.r2 !== r.r2 || n.c2 !== r.c2) {
        r = n;
        changed = true;
      }
    }
  }
  return r;
}

function initialWorkbook(artifact: Artifact): Workbook {
  return parseWorkbook(artifact.uiState) ?? blankWorkbook();
}

/** What the cell holds, written as it would be typed. */
function editTextOf(rec: CellRecord | undefined, v: Scalar, pattern: string | undefined): string {
  if (rec?.f !== undefined) return rec.f;
  if (rec?.md !== undefined) return rec.md;
  if (v === null || isError(v)) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") {
    if (pattern && pattern !== "General") {
      const hasDate = patternHasDate(pattern);
      const hasTime = patternHasTime(pattern);
      if (hasDate && hasTime) return `${serialToIsoDate(Math.floor(v))} ${serialToIsoTime(v - Math.floor(v))}`;
      if (hasDate) return serialToIsoDate(Math.floor(v));
      if (hasTime && v < 1) return serialToIsoTime(v);
      if (/%/.test(pattern.replace(/"[^"]*"/g, ""))) return `${+(v * 100).toPrecision(15)}%`;
    }
    return String(+v.toPrecision(15));
  }
  const back = parseTyped(v);
  return back.formula !== undefined || back.value !== v ? `'${v}` : v;
}

/** Where a reference may be typed: right after =, (, an operator, or a comma. */
function canPickAt(text: string, caret: number): boolean {
  if (!text.startsWith("=")) return false;
  const before = text.slice(0, caret).replace(/\s+$/, "");
  return /[=(,+\-*/^&<>:;]$/.test(before);
}

function functionTokenAt(text: string, caret: number): { start: number; token: string } | null {
  if (!text.startsWith("=")) return null;
  const m = /(^|[^A-Za-z0-9_.$!'"])([A-Za-z][A-Za-z0-9_.]*)$/.exec(text.slice(0, caret));
  if (!m) return null;
  const token = m[2]!;
  if (/^[A-Za-z]{1,3}\d+$/.test(token)) return null;
  return { start: caret - token.length, token };
}

function downloadBlob(name: string, type: string, data: BlobPart): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Sheet";
}

/* ================================================================= studio */

export function SheetsStudio({ artifact, readOnly = false, onStateChange, onSendToKarli }: SheetsStudioProps): React.ReactElement {
  const dark = useIsDark();
  const editable = !readOnly;

  /* ------------------------------------------------------ workbook state */
  const [wb, setWb] = React.useState<Workbook>(() => initialWorkbook(artifact));
  const wbRef = React.useRef(wb);
  wbRef.current = wb;
  const [sheetId, setSheetId] = React.useState<string>(() => (wb.sheets.find((s) => !s.hidden) ?? wb.sheets[0]!).id);
  const uiStateRef = React.useRef(artifact.uiState);
  uiStateRef.current = artifact.uiState;
  const historyRef = React.useRef<Workbook[]>([]);
  const futureRef = React.useRef<Workbook[]>([]);
  const sentRef = React.useRef<string[]>([]);
  const lastRemoteRef = React.useRef<string>("");
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRemote = React.useRef<Workbook | null>(null);

  const [marks, setMarks] = React.useState<KarliMarks | null>(null);
  React.useEffect(() => {
    if (!marks) return;
    const t = setTimeout(() => setMarks(null), 8000);
    return () => clearTimeout(t);
  }, [marks]);
  const [done, setDone] = React.useState<DoneCard | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = React.useCallback((t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const flushSave = React.useCallback(() => {
    saveTimer.current = null;
    const { fortuneSheets: _legacy, ...rest } = (uiStateRef.current ?? {}) as Record<string, unknown>;
    onStateChange(artifact.id, { ...rest, workbook: wbRef.current });
  }, [artifact.id, onStateChange]);

  const commit = React.useCallback(
    (next: Workbook, opts: { history?: boolean; save?: boolean } = {}) => {
      if (opts.history !== false) {
        historyRef.current = [...historyRef.current.slice(-79), wbRef.current];
        futureRef.current = [];
      }
      const json = JSON.stringify(next);
      sentRef.current = [...sentRef.current.slice(-29), json];
      lastRemoteRef.current = json;
      wbRef.current = next;
      setWb(next);
      setDone(null);
      if (opts.save === false) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flushSave, 300);
    },
    [flushSave],
  );

  React.useEffect(
    () => () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        flushSave();
      }
    },
    [flushSave],
  );

  // A new or FortuneSheet artifact gets its workbook saved once, so Karli and the page share ids.
  React.useEffect(() => {
    if (editable && !(artifact.uiState as Record<string, unknown> | undefined)?.workbook) commit(wbRef.current, { history: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------------ derived */
  const sheet: SheetData = wb.sheets.find((s) => s.id === sheetId) ?? wb.sheets[0]!;
  const si = wb.sheets.indexOf(sheet);
  const calc = React.useMemo(() => new Calc(wb), [wb]);
  const merges = React.useMemo(() => mergesOf(sheet), [sheet]);
  const bands = React.useMemo(() => tableBands(sheet), [sheet]);
  const [zoom, setZoom] = React.useState(1);
  const [showFormulas, setShowFormulas] = React.useState(false);
  const autoHeights = React.useMemo(() => autoRowHeights(sheet, calc, si, DEFAULT_ROW), [sheet, calc, si]);
  const hiddenRows = React.useMemo(() => filteredOutRows(sheet, si, calc), [sheet, si, calc]);
  const condEval = React.useMemo(() => buildConditionalEvaluator(sheet, si, calc), [sheet, si, calc]);
  const layout: Layout = React.useMemo(
    () => buildLayout(sheet, autoHeights, zoom, DEFAULT_ROW, hiddenRows),
    [sheet, autoHeights, zoom, hiddenRows],
  );
  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;
  const isEmpty = Object.keys(sheet.cells).length === 0 && wb.sheets.length === 1;
  const [condPanelOpen, setCondPanelOpen] = React.useState(false);

  /* ------------------------------------------------------------- refs */
  const studioRef = React.useRef<HTMLDivElement>(null);
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const editorRef = React.useRef<HTMLTextAreaElement>(null);
  const barRef = React.useRef<HTMLTextAreaElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const [vp, setVp] = React.useState<Viewport>({ scrollLeft: 0, scrollTop: 0, width: 800, height: 600 });
  const vpRef = React.useRef(vp);
  vpRef.current = vp;

  const [sel, setSel] = React.useState<Selection>({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, extra: [] });
  const selRef = React.useRef(sel);
  selRef.current = sel;
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const editingRef = React.useRef(editing);
  editingRef.current = editing;
  const [copied, setCopied] = React.useState<SheetCopy | null>(null);
  const copiedRef = React.useRef<SheetCopy | null>(null);
  const [menu, setMenu] = React.useState<OpenMenu>(null);
  const [figure, setFigure] = React.useState<Figure>("Sum");
  const [ddPicker, setDdPicker] = React.useState<Cell | null>(null);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [acIndex, setAcIndex] = React.useState(0);
  const [nameDraft, setNameDraft] = React.useState<string | null>(null);
  const [find, setFind] = React.useState<{ query: string; index: number } | null>(null);
  const [dropping, setDropping] = React.useState(false);
  const [resize, setResize] = React.useState<{ axis: "col" | "row"; index: number; start: number; size: number } | null>(null);
  const [fillDrag, setFillDrag] = React.useState<Rect | null>(null);
  const [errorCardHidden, setErrorCardHidden] = React.useState<string | null>(null);

  const ranges = React.useMemo(() => [...sel.extra, expandForMerges(rectOf(sel.anchor, sel.focus), merges)], [sel, merges]);
  const lastRange = ranges[ranges.length - 1]!;
  const active = sel.anchor;
  const activeRec = sheet.cells[cellKey(active.row, active.col)];
  const activeValue = calc.value(si, active.row, active.col);
  const activePattern = calc.effectivePattern(si, active.row, active.col);

  /* ------------------------------------------------- remote (Karli/team) */
  const applyRemote = React.useCallback(
    (incoming: Workbook) => {
      const before = wbRef.current;
      wbRef.current = incoming;
      setWb(incoming);
      setSheetId((id) => (incoming.sheets.some((s) => s.id === id) ? id : incoming.sheets[0]!.id));
      const kc = (uiStateRef.current as Record<string, unknown> | undefined)?.karliChanges as KarliMarks | undefined;
      if (kc && kc.revision === incoming.revision && Date.now() - kc.at < 60_000) {
        historyRef.current = [...historyRef.current.slice(-79), before];
        futureRef.current = [];
        setMarks(kc);
        const first = kc.changes[0];
        // Drop ranges that sit inside another one, e.g. a header formatted within the block just written.
        const rects = (first?.ranges ?? []).map((t) => ({ t, r: parseRange(t) ?? (parseCell(t) ? { r1: parseCell(t)!.row, c1: parseCell(t)!.col, r2: parseCell(t)!.row, c2: parseCell(t)!.col } : null) }));
        const shown = rects
          .filter((a, i) => !rects.some((b, j) => j !== i && a.r && b.r && b.r.r1 <= a.r.r1 && b.r.c1 <= a.r.c1 && b.r.r2 >= a.r.r2 && b.r.c2 >= a.r.c2 && (j < i || b.t !== a.t)))
          .map((x) => x.t);
        const n = shown.length + kc.changes.slice(1).reduce((a, c) => a + c.ranges.length, 0);
        const sheetName = incoming.sheets.find((s) => s.id === first?.sheetId)?.name;
        setDone({
          summary: n === 0 ? "Karli changed the sheet" : `Karli changed ${shown.slice(0, 2).join(", ")}${n > 2 ? ` and ${n - 2} more` : ""}${sheetName && incoming.sheets.length > 1 ? ` in ${sheetName}` : ""}`,
          before,
        });
        if (first && incoming.sheets.some((s) => s.id === first.sheetId)) setSheetId(first.sheetId);
      }
    },
    [],
  );

  React.useEffect(() => {
    const incoming = parseWorkbook(artifact.uiState);
    if (!incoming) return;
    const json = JSON.stringify(incoming);
    if (json === lastRemoteRef.current || sentRef.current.includes(json)) return;
    lastRemoteRef.current = json;
    if (editingRef.current) {
      pendingRemote.current = incoming;
      return;
    }
    applyRemote(incoming);
  }, [artifact.uiState, applyRemote]);

  React.useEffect(() => {
    if (!editing && pendingRemote.current) {
      const p = pendingRemote.current;
      pendingRemote.current = null;
      applyRemote(p);
    }
  }, [editing, applyRemote]);

  React.useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 15_000);
    return () => clearTimeout(t);
  }, [done]);

  /* ------------------------------------------------------------ editing */
  const apply = React.useCallback(
    (edits: Edit[], opts: { quiet?: boolean } = {}): boolean => {
      if (!editable) return false;
      const res = applyEdits(wbRef.current, wbRef.current.revision, edits, {
        measureText: (t, pt, bold) => measureText(t, pt, bold),
      });
      if (!res.ok) {
        if (!opts.quiet) showToast(res.detail);
        return false;
      }
      commit(res.workbook);
      return true;
    },
    [commit, editable, showToast],
  );

  const undo = React.useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push(wbRef.current);
    commit({ ...prev, revision: wbRef.current.revision + 1 }, { history: false });
    setMarks(null);
  }, [commit]);

  const redo = React.useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(wbRef.current);
    commit({ ...next, revision: wbRef.current.revision + 1 }, { history: false });
  }, [commit]);

  /* ------------------------------------------------------------ viewport */
  React.useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      setVp({ scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, width: el.clientWidth, height: el.clientHeight });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const scrollIntoView = React.useCallback((cell: Cell) => {
    const el = scrollerRef.current;
    const L = layoutRef.current;
    if (!el) return;
    if (cell.col >= L.frozenCols) {
      const x1 = L.colX[cell.col]!;
      const x2 = L.colX[cell.col + 1]!;
      const viewW = el.clientWidth - GUTTER - L.frozenW;
      if (x1 - L.frozenW < el.scrollLeft) el.scrollLeft = x1 - L.frozenW;
      else if (x2 - L.frozenW > el.scrollLeft + viewW) el.scrollLeft = x2 - L.frozenW - viewW;
    }
    if (cell.row >= L.frozenRows) {
      const y1 = L.rowY[cell.row]!;
      const y2 = L.rowY[cell.row + 1]!;
      const viewH = el.clientHeight - HEADER - L.frozenH;
      if (y1 - L.frozenH < el.scrollTop) el.scrollTop = y1 - L.frozenH;
      else if (y2 - L.frozenH > el.scrollTop + viewH) el.scrollTop = y2 - L.frozenH - viewH;
    }
  }, []);

  const focusGrid = React.useCallback(() => {
    requestAnimationFrame(() => scrollerRef.current?.focus({ preventScroll: true }));
  }, []);

  /* ----------------------------------------------------------- selection */
  const mergeAt = React.useCallback((row: number, col: number) => merges.find((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2), [merges]);

  const select = React.useCallback(
    (cell: Cell, opts: { extend?: boolean; add?: boolean; keepView?: boolean } = {}) => {
      const s = selRef.current;
      const c = { row: Math.max(0, Math.min(sheet.rowCount - 1, cell.row)), col: Math.max(0, Math.min(sheet.columnCount - 1, cell.col)) };
      let next: Selection;
      if (opts.extend) next = { ...s, focus: c, whole: undefined };
      else if (opts.add) next = { anchor: c, focus: c, extra: [...s.extra, expandForMerges(rectOf(s.anchor, s.focus), merges)] };
      else {
        const m = mergeAt(c.row, c.col);
        const a = m ? { row: m.r1, col: m.c1 } : c;
        next = { anchor: a, focus: a, extra: [] };
      }
      setSel(next);
      selRef.current = next;
      setDdPicker(null);
      if (!opts.keepView) scrollIntoView(opts.extend ? c : next.anchor);
    },
    [merges, mergeAt, scrollIntoView, sheet.columnCount, sheet.rowCount],
  );

  const isFilled = React.useCallback((row: number, col: number) => calc.value(si, row, col) !== null, [calc, si]);

  const step = React.useCallback(
    (from: Cell, dr: number, dc: number, jump: boolean): Cell => {
      const L = layoutRef.current;
      const maxR = sheet.rowCount - 1;
      const maxC = sheet.columnCount - 1;
      let { row, col } = from;
      const m = mergeAt(row, col);
      if (m && !jump) {
        if (dr > 0) row = m.r2;
        if (dc > 0) col = m.c2;
        if (dr < 0) row = m.r1;
        if (dc < 0) col = m.c1;
      }
      const hiddenRow = (r: number) => L.rowY[r + 1] === L.rowY[r];
      const hiddenCol = (c: number) => L.colX[c + 1] === L.colX[c];
      if (!jump) {
        do {
          row = Math.max(0, Math.min(maxR, row + dr));
          col = Math.max(0, Math.min(maxC, col + dc));
        } while (((dr && hiddenRow(row)) || (dc && hiddenCol(col))) && row > 0 && row < maxR && col > 0 && col < maxC);
        const lm = mergeAt(row, col);
        return lm ? { row: lm.r1, col: lm.c1 } : { row, col };
      }
      // ⌘+arrow: to the edge of the data.
      const at = (r: number, c: number) => isFilled(r, c);
      const nextOf = (r: number, c: number) => ({ r: r + dr, c: c + dc });
      const inside = (r: number, c: number) => r >= 0 && r <= maxR && c >= 0 && c <= maxC;
      let n = nextOf(row, col);
      if (!inside(n.r, n.c)) return { row, col };
      if (at(row, col) && at(n.r, n.c)) {
        while (inside(n.r, n.c) && at(n.r, n.c)) {
          row = n.r;
          col = n.c;
          n = nextOf(row, col);
        }
        return { row, col };
      }
      while (inside(n.r, n.c) && !at(n.r, n.c)) {
        row = n.r;
        col = n.c;
        n = nextOf(row, col);
      }
      return inside(n.r, n.c) ? { row: n.r, col: n.c } : { row, col };
    },
    [isFilled, mergeAt, sheet.columnCount, sheet.rowCount],
  );

  /* ---------------------------------------------------------- edit flow */
  const startEdit = React.useCallback(
    (mode: "enter" | "edit", initial?: string, where: "cell" | "bar" = "cell") => {
      if (!editable) return;
      const s = selRef.current;
      const rec = sheet.cells[cellKey(s.anchor.row, s.anchor.col)];
      if (rec?.cb && initial === undefined) return;
      const text = initial ?? editTextOf(rec, calc.value(si, s.anchor.row, s.anchor.col), calc.effectivePattern(si, s.anchor.row, s.anchor.col));
      setEditing({ row: s.anchor.row, col: s.anchor.col, text, mode, where, pick: null, caret: text.length });
      setAcIndex(0);
      setDdPicker(null);
    },
    [calc, editable, sheet.cells, si],
  );

  const commitEdit = React.useCallback(
    (move: { dr: number; dc: number } | null, opts: { fillAll?: boolean } = {}) => {
      const ed = editingRef.current;
      if (!ed) return;
      setEditing(null);
      editingRef.current = null;
      const rec = sheet.cells[cellKey(ed.row, ed.col)];
      const before = editTextOf(rec, calc.value(si, ed.row, ed.col), calc.effectivePattern(si, ed.row, ed.col));
      let text = ed.text;
      // Close open parentheses the way people expect.
      if (text.startsWith("=")) {
        const open = (text.match(/\(/g)?.length ?? 0) - (text.match(/\)/g)?.length ?? 0);
        if (open > 0 && open < 10) text += ")".repeat(open);
      }
      if (opts.fillAll) {
        const edits: Edit[] = [];
        for (const r of ranges) {
          if (text.startsWith("=")) {
            const rows = Array.from({ length: r.r2 - r.r1 + 1 }, () => Array.from({ length: r.c2 - r.c1 + 1 }, () => ({ f: text }) as CellRecord));
            edits.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(r.r1, r.c1), records: rows, from: addrToA1(ed.row, ed.col) });
          } else
            edits.push({ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(r.r1, r.c1), rows: Array.from({ length: r.r2 - r.r1 + 1 }, () => Array.from({ length: r.c2 - r.c1 + 1 }, () => text)) });
        }
        apply(edits);
      } else if (text !== before) {
        apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(ed.row, ed.col), rows: [[text === "" ? null : text]] }]);
      }
      if (move) {
        const s = selRef.current;
        const r = lastRange;
        const multi = r.r1 !== r.r2 || r.c1 !== r.c2 || s.extra.length > 0;
        if (multi && !opts.fillAll) {
          // Enter and Tab walk through the selection.
          let { row, col } = s.anchor;
          if (move.dr) {
            row += move.dr;
            if (row > r.r2) {
              row = r.r1;
              col = col + 1 > r.c2 ? r.c1 : col + 1;
            } else if (row < r.r1) {
              row = r.r2;
              col = col - 1 < r.c1 ? r.c2 : col - 1;
            }
          } else {
            col += move.dc;
            if (col > r.c2) {
              col = r.c1;
              row = row + 1 > r.r2 ? r.r1 : row + 1;
            } else if (col < r.c1) {
              col = r.c2;
              row = row - 1 < r.r1 ? r.r2 : row - 1;
            }
          }
          setSel({ ...s, anchor: { row, col } });
        } else select(step({ row: ed.row, col: ed.col }, move.dr, move.dc, false));
      }
      focusGrid();
    },
    [apply, calc, focusGrid, lastRange, ranges, select, sheet.cells, sheet.name, si, step],
  );

  const cancelEdit = React.useCallback(() => {
    setEditing(null);
    editingRef.current = null;
    focusGrid();
  }, [focusGrid]);

  const setEditText = React.useCallback((text: string, caret: number, keepPick = false) => {
    setEditing((e) => (e ? { ...e, text, caret, pick: keepPick ? e.pick : null } : e));
    setAcIndex(0);
  }, []);

  /** Inserts or replaces the picked reference while typing a formula. */
  const pickRef = React.useCallback(
    (anchor: Cell, focus: Cell) => {
      const ed = editingRef.current;
      if (!ed) return;
      const rect = rectOf(anchor, focus);
      const ref = rect.r1 === rect.r2 && rect.c1 === rect.c2 ? addrToA1(rect.r1, rect.c1) : rectToA1(rect);
      const start = ed.pick ? ed.pick.start : ed.caret;
      const end = ed.pick ? ed.pick.end : ed.caret;
      const text = ed.text.slice(0, start) + ref + ed.text.slice(end);
      const next: Editing = { ...ed, text, caret: start + ref.length, pick: { start, end: start + ref.length, anchor, focus } };
      setEditing(next);
      editingRef.current = next;
      requestAnimationFrame(() => {
        const el = ed.where === "bar" ? barRef.current : editorRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(next.caret, next.caret);
        }
      });
    },
    [],
  );

  /* ---------------------------------------------------------- formatting */
  const rangeTexts = React.useCallback(() => ranges.map(rectToA1), [ranges]);

  const fmt = React.useCallback(
    (patch: CellFormat) => apply([{ kind: "formatCells", sheet: sheet.name, ranges: rangeTexts(), format: patch as Record<string, unknown> }]),
    [apply, rangeTexts, sheet.name],
  );

  const actions: FormatActions = React.useMemo(
    () => ({
      format: fmt,
      borders: (edges, style, color) =>
        apply(ranges.map((r) => ({ kind: "setBorders", sheet: sheet.name, range: rectToA1(r), edges, border: style === "none" ? { kind: "none" } : { kind: "line", style, color } }))),
      merge: () => apply([{ kind: "mergeCells", sheet: sheet.name, ranges: rangeTexts() }]),
      unmerge: () => apply([{ kind: "unmergeCells", sheet: sheet.name, ranges: rangeTexts() }]),
      decimals: (delta) => {
        const sample = typeof activeValue === "number" ? activeValue : 1.5;
        fmt({ numberFormat: { pattern: changeDecimals(activePattern, delta, sample) } });
      },
      sum: (fn) => {
        const r = lastRange;
        const target = r.r1 === r.r2 && r.c1 === r.c2 ? null : r;
        if (!target) {
          // One cell: total the numbers above it.
          let top = active.row - 1;
          while (top >= 0 && typeof calc.value(si, top, active.col) === "number") top--;
          if (top === active.row - 1) return;
          apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(active.row, active.col), rows: [[`=${fn}(${addrToA1(top + 1, active.col)}:${addrToA1(active.row - 1, active.col)})`]] }]);
          return;
        }
        const rows = Array.from({ length: 1 }, () => Array.from({ length: r.c2 - r.c1 + 1 }, (_, j) => `=${fn}(${addrToA1(r.r1, r.c1 + j)}:${addrToA1(r.r2, r.c1 + j)})`));
        apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(r.r2 + 1, r.c1), rows }]);
      },
      clearFormatting: () => apply([{ kind: "clearCells", sheet: sheet.name, ranges: rangeTexts(), what: "formats" }]),
    }),
    [active.col, active.row, activePattern, activeValue, apply, calc, fmt, lastRange, rangeTexts, ranges, si, sheet.name],
  );

  /* ---------------------------------------------------------- clipboard */
  const doCopy = React.useCallback(
    (cut: boolean, e?: ClipboardEvent) => {
      const r = lastRange;
      const { copy, html } = copyRange(sheet, si, calc, r, cut);
      copiedRef.current = copy;
      setCopied(copy);
      if (e?.clipboardData) {
        e.clipboardData.setData("text/plain", copy.text);
        e.clipboardData.setData("text/html", html);
        e.preventDefault();
      } else void navigator.clipboard?.writeText(copy.text).catch(() => undefined);
      const n = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
      showToast(`${cut ? "Cut" : "Copied"} ${n === 1 ? "1 cell" : `${n.toLocaleString()} cells`}`);
    },
    [calc, lastRange, sheet, si, showToast],
  );

  const pasteRows = React.useCallback(
    (rows: string[][], valuesOnly = false) => {
      const r = lastRange;
      if (!rows.length) return;
      void valuesOnly;
      apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(r.r1, r.c1), rows: rows.map((row) => row.map((v) => (v === "" ? null : v))) }]);
      select({ row: r.r1, col: r.c1 }, { keepView: true });
      setSel((s) => ({ ...s, focus: { row: r.r1 + rows.length - 1, col: r.c1 + Math.max(...rows.map((x) => x.length)) - 1 } }));
    },
    [apply, lastRange, select, sheet.name],
  );

  const doPaste = React.useCallback(
    (text: string, html: string, valuesOnly = false) => {
      const copy = copiedRef.current;
      const target = lastRange;
      if (copy && copy.text.replace(/\r\n?/g, "\n") === text.replace(/\r\n?/g, "\n")) {
        const h = copy.rect.r2 - copy.rect.r1 + 1;
        const w = copy.rect.c2 - copy.rect.c1 + 1;
        const th = target.r2 - target.r1 + 1;
        const tw = target.c2 - target.c1 + 1;
        const tilesR = th % h === 0 ? th / h : 1;
        const tilesC = tw % w === 0 ? tw / w : 1;
        const edits: Edit[] = [];
        const src = wbRef.current.sheets.find((s) => s.name === copy.sheetName);
        if (copy.cut && src) edits.push({ kind: "clearCells", sheet: src.name, ranges: [rectToA1(copy.rect)], what: "all" });
        for (let i = 0; i < tilesR; i++)
          for (let j = 0; j < tilesC; j++)
            edits.push({
              kind: "putRecords",
              sheet: sheet.name,
              topLeft: addrToA1(target.r1 + i * h, target.c1 + j * w),
              records: copy.records,
              from: copy.cut ? addrToA1(target.r1 + i * h, target.c1 + j * w) : addrToA1(copy.rect.r1, copy.rect.c1),
              mode: valuesOnly ? "values" : "all",
            });
        if (apply(edits)) {
          setSel({ anchor: { row: target.r1, col: target.c1 }, focus: { row: target.r1 + h * tilesR - 1, col: target.c1 + w * tilesC - 1 }, extra: [] });
          if (copy.cut) {
            copiedRef.current = null;
            setCopied(null);
          }
        }
        return;
      }
      const rows = (!valuesOnly && html ? parseHtmlTable(html) : null) ?? parseTsv(text);
      pasteRows(rows, valuesOnly);
    },
    [apply, lastRange, pasteRows, sheet.name],
  );

  React.useEffect(() => {
    const gridFocused = () => document.activeElement === scrollerRef.current;
    const onCopy = (e: ClipboardEvent) => {
      if (gridFocused() && !editingRef.current) doCopy(false, e);
    };
    const onCut = (e: ClipboardEvent) => {
      if (gridFocused() && !editingRef.current && editable) doCopy(true, e);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!gridFocused() || editingRef.current || !editable) return;
      e.preventDefault();
      doPaste(e.clipboardData?.getData("text/plain") ?? "", e.clipboardData?.getData("text/html") ?? "");
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [doCopy, doPaste, editable]);

  /* ------------------------------------------------------------- fill */
  const fill = React.useCallback(
    (src: Rect, dest: Rect) => {
      // dest extends src down or right.
      const down = dest.r2 > src.r2;
      const edits: Edit[] = [];
      const h = src.r2 - src.r1 + 1;
      const w = src.c2 - src.c1 + 1;
      const records = Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => sheet.cells[cellKey(src.r1 + i, src.c1 + j)] ?? null));
      // Numbers in a line (2+) continue as a series; anything else repeats.
      const series = (vals: Array<CellRecord | null>): [number, number] | null => {
        if (vals.length < 2 || !vals.every((r) => r && typeof r.v === "number" && r.f === undefined)) return null;
        const nums = vals.map((r) => r!.v as number);
        const stepV = nums[1]! - nums[0]!;
        return nums.every((n, i) => i === 0 || Math.abs(n - nums[i - 1]! - stepV) < 1e-9) ? [nums[nums.length - 1]!, stepV] : null;
      };
      if (down) {
        const count = dest.r2 - src.r2;
        for (let j = 0; j < w; j++) {
          const col = records.map((row) => row[j] ?? null);
          const s = series(col);
          if (s) {
            edits.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r2 + 1, src.c1 + j), records: Array.from({ length: count }, () => [{ ...(col[col.length - 1] ?? {}), v: undefined } as CellRecord]), mode: "all" });
            edits.push({ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(src.r2 + 1, src.c1 + j), rows: Array.from({ length: count }, (_, k) => [s[0] + s[1] * (k + 1)]) });
          } else {
            for (let k = 0; k < count; k++) {
              const from = src.r1 + (k % h);
              edits.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r2 + 1 + k, src.c1 + j), records: [[col[k % h] ?? null]], from: addrToA1(from, src.c1 + j) });
            }
          }
        }
      } else {
        const count = dest.c2 - src.c2;
        for (let i = 0; i < h; i++) {
          const row = records[i]!;
          const s = series(row);
          if (s) {
            edits.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r1 + i, src.c2 + 1), records: [Array.from({ length: count }, () => ({ ...(row[row.length - 1] ?? {}), v: undefined }) as CellRecord)], mode: "all" });
            edits.push({ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(src.r1 + i, src.c2 + 1), rows: [Array.from({ length: count }, (_, k) => s[0] + s[1] * (k + 1))] });
          } else
            for (let k = 0; k < count; k++) {
              const from = src.c1 + (k % w);
              edits.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r1 + i, src.c2 + 1 + k), records: [[row[k % w] ?? null]], from: addrToA1(src.r1 + i, from) });
            }
        }
      }
      if (edits.length > 64) {
        // One putRecords per cell gets long: tile whole blocks instead.
        const blocks: Edit[] = [];
        if (down)
          for (let k = 0; k * h < dest.r2 - src.r2; k++)
            blocks.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r2 + 1 + k * h, src.c1), records: records.slice(0, Math.min(h, dest.r2 - src.r2 - k * h)), from: addrToA1(src.r1, src.c1) });
        else
          for (let k = 0; k * w < dest.c2 - src.c2; k++)
            blocks.push({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(src.r1, src.c2 + 1 + k * w), records: records.map((r) => r.slice(0, Math.min(w, dest.c2 - src.c2 - k * w))), from: addrToA1(src.r1, src.c1) });
        if (blocks.length <= 64 && apply(blocks)) setSel({ anchor: { row: dest.r1, col: dest.c1 }, focus: { row: dest.r2, col: dest.c2 }, extra: [] });
        else if (blocks.length > 64) showToast("Fill a smaller range at a time.");
        return;
      }
      if (apply(edits)) setSel({ anchor: { row: dest.r1, col: dest.c1 }, focus: { row: dest.r2, col: dest.c2 }, extra: [] });
    },
    [apply, sheet.cells, sheet.name, showToast],
  );

  /* -------------------------------------------------------- row/col ops */
  const rowsSpan = (r: Rect) => (r.r1 === r.r2 ? `${r.r1 + 1}` : `${r.r1 + 1}:${r.r2 + 1}`);
  const colsSpan = (r: Rect) => (r.c1 === r.c2 ? colToLetters(r.c1) : `${colToLetters(r.c1)}:${colToLetters(r.c2)}`);

  const insertRows = (side: "above" | "below") => {
    const r = lastRange;
    apply([{ kind: "insertRows", sheet: sheet.name, besideRow: side === "above" ? r.r1 + 1 : r.r2 + 1, side, count: r.r2 - r.r1 + 1 }]);
  };
  const insertCols = (side: "left" | "right") => {
    const r = lastRange;
    apply([{ kind: "insertColumns", sheet: sheet.name, besideColumn: colToLetters(side === "left" ? r.c1 : r.c2), side, count: r.c2 - r.c1 + 1 }]);
  };
  const deleteRows = () => apply([{ kind: "deleteRows", sheet: sheet.name, rows: rowsSpan(lastRange) }]) && select({ row: lastRange.r1, col: active.col });
  const deleteCols = () => apply([{ kind: "deleteColumns", sheet: sheet.name, columns: colsSpan(lastRange) }]) && select({ row: active.row, col: lastRange.c1 });
  const clear = (what: "contents" | "formats" | "all") => apply([{ kind: "clearCells", sheet: sheet.name, ranges: rangeTexts(), what }]);

  const lastFilledRow = React.useCallback(() => {
    let last = -1;
    for (const key of Object.keys(sheet.cells)) last = Math.max(last, parseKey(key).row);
    return last;
  }, [sheet.cells]);

  const sortBy = (col: number, direction: "ascending" | "descending", scope: "range" | "sheet") => {
    const r = lastRange;
    if (scope === "range" && r.r1 !== r.r2) {
      apply([{ kind: "sortCells", sheet: sheet.name, range: rectToA1(r), byColumn: colToLetters(col), direction }]);
      return;
    }
    const first = (sheet.frozenRows ?? 0) + 1;
    const last = lastFilledRow() + 1;
    if (last <= first) return;
    apply([{ kind: "sortRows", sheet: sheet.name, rows: `${first}:${last}`, byColumn: colToLetters(col), direction }]);
  };

  const sortTable = (tableId: string, col: number, direction: "ascending" | "descending") => {
    const band = bands.find((b) => b.id === tableId);
    if (!band || band.last <= band.h2) return;
    apply([{ kind: "sortCells", sheet: sheet.name, range: rectToA1({ r1: band.h2 + 1, c1: band.c1, r2: band.last, c2: band.c2 }), byColumn: colToLetters(col), direction }]);
  };

  const freezeRows = (n: number | null) => apply([{ kind: "setSheetSettings", sheet: sheet.name, settings: { lastFrozenRow: n } }]);
  const freezeCols = (n: number | null) => apply([{ kind: "setSheetSettings", sheet: sheet.name, settings: { lastFrozenColumn: n === null ? null : colToLetters(n - 1) } }]);

  const makeDropdown = () => {
    const seen: string[] = [];
    for (const r of ranges)
      for (let row = r.r1; row <= r.r2 && seen.length < 20; row++)
        for (let col = r.c1; col <= r.c2; col++) {
          const v = calc.value(si, row, col);
          if (typeof v === "string" && v && !seen.includes(v)) seen.push(v);
        }
    const palette: SheetColor[] = ["blue", "green", "yellow", "red", "purple", "teal", "orange", "magenta"].map((hue) => ({ kind: "standard", hue: hue as "blue", shade: 100 }));
    const options = (seen.length ? seen : ["Option 1", "Option 2"]).map((label, i) => ({ label, color: palette[i % palette.length] }));
    apply(ranges.map((r) => ({ kind: "makeDropdown", sheet: sheet.name, range: rectToA1(r), options })));
  };

  const formatAsTable = () => {
    const r = lastRange;
    apply([
      { kind: "setCellTable", sheet: sheet.name, cellTable: { columns: colsSpan(r), headerRows: `${r.r1 + 1}`, footerRows: null } },
      { kind: "formatCells", sheet: sheet.name, ranges: [rectToA1({ r1: r.r1, c1: r.c1, r2: r.r1, c2: r.c2 })], format: { font: { bold: true } } },
    ]);
  };

  const tableAt = (row: number, col: number) => bands.find((b) => col >= b.c1 && col <= b.c2 && row >= b.h1 && row <= Math.max(b.last, b.f2 ?? -1));

  const askKarli = React.useCallback(
    (about?: string) => {
      const where = about ?? `${ranges.map(rectLabel).join(", ")} in sheet "${sheet.name}"`;
      onSendToKarli(`In the spreadsheet "${artifact.title}", ${where}: `);
    },
    [artifact.title, onSendToKarli, ranges, sheet.name],
  );

  /* ---------------------------------------------------------- sheet ops */
  const addSheet = () => {
    let n = wbRef.current.sheets.length + 1;
    while (wbRef.current.sheets.some((s) => s.name.toLowerCase() === `sheet${n}`)) n++;
    const name = `Sheet${n}`;
    if (apply([{ kind: "addSheet", name }])) {
      const created = wbRef.current.sheets.find((s) => s.name === name);
      if (created) switchSheet(created.id);
    }
  };

  const switchSheet = (id: string) => {
    if (editingRef.current) commitEdit(null);
    setSheetId(id);
    setSel({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, extra: [] });
    setDdPicker(null);
    scrollerRef.current?.scrollTo({ left: 0, top: 0 });
  };

  const visibleSheets = wb.sheets.filter((s) => !s.hidden);

  /* ------------------------------------------------------- import/export */
  const importFile = async (file: File) => {
    if (/\.xlsx$/i.test(file.name)) {
      try {
        const { xlsxToWorkbook } = await import("./sheetXlsx");
        const imported = await xlsxToWorkbook(await file.arrayBuffer());
        if (!imported.sheets.length) return;
        if (isEmpty) {
          const next: Workbook = {
            ...imported,
            revision: wbRef.current.revision + 1,
          };
          commit(next);
          switchSheet(next.sheets[0]!.id);
          showToast(`Imported ${imported.sheets.length} sheet${imported.sheets.length === 1 ? "" : "s"} from ${file.name}`);
        } else {
          const existingNames = new Set(wbRef.current.sheets.map((s) => s.name.toLowerCase()));
          const added: SheetData[] = imported.sheets.map((s) => {
            let name = s.name;
            let idx = 2;
            while (existingNames.has(name.toLowerCase())) {
              name = `${s.name} ${idx++}`;
            }
            existingNames.add(name.toLowerCase());
            return { ...s, name };
          });
          const next: Workbook = {
            ...wbRef.current,
            revision: wbRef.current.revision + 1,
            sheets: [...wbRef.current.sheets, ...added],
          };
          commit(next);
          switchSheet(added[0]!.id);
          showToast(`Imported ${added.length} sheet${added.length === 1 ? "" : "s"} from ${file.name}`);
        }
      } catch (e) {
        showToast(`Couldn't import Excel file: ${e instanceof Error ? e.message : String(e)}`);
      }
      return;
    }

    const text = await file.text();
    const rows = parseCsv(text).slice(0, 50_000);
    if (!rows.length) return;
    const base = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Imported";
    let name = base;
    for (let i = 2; wbRef.current.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase()); i++) name = `${base} ${i}`;
    const target = isEmpty ? sheet.name : name;
    const edits: Edit[] = [];
    if (!isEmpty) edits.push({ kind: "addSheet", name });
    edits.push({ kind: "writeCells", sheet: target, topLeft: "A1", rows: rows.map((r) => r.map((v) => (v === "" ? null : v))) });
    edits.push({ kind: "formatCells", sheet: target, ranges: [rectToA1({ r1: 0, c1: 0, r2: 0, c2: Math.max(0, rows[0]!.length - 1) })], format: { font: { bold: true } } });
    edits.push({ kind: "setSheetSettings", sheet: target, settings: { lastFrozenRow: 1 } });
    edits.push({ kind: "fitColumns", sheet: target, columns: `A:${colToLetters(Math.max(0, rows[0]!.length - 1))}` });
    if (apply(edits)) {
      const s = wbRef.current.sheets.find((x) => x.name === target);
      if (s) switchSheet(s.id);
      showToast(`Imported ${rows.length.toLocaleString()} rows`);
    }
  };

  const insertChart = () => {
    if (!editable) return;
    const selMulti = lastRange.r2 > lastRange.r1 || lastRange.c2 > lastRange.c1;
    const rangeStr = selMulti ? rectToA1(lastRange) : (filledRange(sheet) ?? rectToA1(lastRange));
    apply([
      {
        kind: "addChart",
        sheet: sheet.name,
        chart: { type: "column", range: rangeStr, title: `${sheet.name} chart` },
      },
    ]);
  };

  const toggleFilter = () => {
    if (!editable) return;
    if (sheet.filter) {
      apply([{ kind: "clearFilter", sheet: sheet.name }]);
      return;
    }
    const selMulti = lastRange.r2 > lastRange.r1 || lastRange.c2 > lastRange.c1;
    const rangeStr = selMulti ? rectToA1(lastRange) : filledRange(sheet);
    if (!rangeStr) {
      showToast("Add data or select a range first to create a filter.");
      return;
    }
    apply([{ kind: "setFilter", sheet: sheet.name, range: rangeStr, columns: {} }]);
  };

  const updateColumnFilter = (col: number, criteria: ColumnFilterCriteria | null) => {
    if (!editable || !sheet.filter) return;
    const nextCols = { ...(sheet.filter.columns ?? {}) };
    if (criteria === null) delete nextCols[String(col)];
    else nextCols[String(col)] = criteria;
    apply([{ kind: "setFilter", sheet: sheet.name, range: sheet.filter.range, columns: nextCols }]);
  };

  const downloadCsv = () => downloadBlob(`${safeFileName(artifact.title)} - ${safeFileName(sheet.name)}.csv`, "text/csv;charset=utf-8", `﻿${sheetToCsv(sheet, si, calc)}`);

  const downloadXlsx = async () => {
    try {
      const { workbookToXlsx } = await import("./sheetXlsx");
      const buf = await workbookToXlsx(wbRef.current, calc);
      downloadBlob(`${safeFileName(artifact.title)}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf as Uint8Array<ArrayBuffer>);
    } catch (e) {
      showToast(`Couldn't make the Excel file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /* ---------------------------------------------------------- keyboard */
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    // Keys from the cell editor or a cell button bubble here; only the grid's own keys count.
    if (editingRef.current || e.target !== e.currentTarget) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const s = selRef.current;
    const k = e.key;
    const moveBy = (dr: number, dc: number) => {
      e.preventDefault();
      if (e.shiftKey) select(step(s.focus, dr, dc, mod), { extend: true });
      else select(step(s.anchor, dr, dc, mod));
    };
    if (k === "ArrowDown" && e.altKey && !mod) {
      e.preventDefault();
      const rec = sheet.cells[cellKey(s.anchor.row, s.anchor.col)];
      if (rec?.dd) setDdPicker(s.anchor);
      else {
        const i = visibleSheets.findIndex((x) => x.id === sheet.id);
        const n = visibleSheets[i + 1];
        if (n) switchSheet(n.id);
      }
      return;
    }
    if (k === "ArrowUp" && e.altKey && !mod) {
      e.preventDefault();
      const i = visibleSheets.findIndex((x) => x.id === sheet.id);
      const p = visibleSheets[i - 1];
      if (p) switchSheet(p.id);
      return;
    }
    if (k === "ArrowDown") return moveBy(1, 0);
    if (k === "ArrowUp") return moveBy(-1, 0);
    if (k === "ArrowRight") return moveBy(0, 1);
    if (k === "ArrowLeft") return moveBy(0, -1);
    if (k === "Tab") {
      e.preventDefault();
      select(step(s.anchor, 0, e.shiftKey ? -1 : 1, false));
      return;
    }
    if (k === "Enter" && !mod) {
      e.preventDefault();
      const rec = sheet.cells[cellKey(s.anchor.row, s.anchor.col)];
      if (rec?.cb && editable) {
        toggleCheckboxes();
        return;
      }
      if (rec?.dd && editable) {
        setDdPicker(s.anchor);
        return;
      }
      if (e.shiftKey) select(step(s.anchor, -1, 0, false));
      else startEdit("edit");
      return;
    }
    if (k === "F2") {
      e.preventDefault();
      startEdit("edit");
      return;
    }
    if (k === "Home") {
      e.preventDefault();
      select(mod ? { row: 0, col: 0 } : { row: s.anchor.row, col: 0 });
      return;
    }
    if (k === "End") {
      e.preventDefault();
      if (mod) {
        let r2 = 0;
        let c2 = 0;
        for (const key of Object.keys(sheet.cells)) {
          const p = parseKey(key);
          r2 = Math.max(r2, p.row);
          c2 = Math.max(c2, p.col);
        }
        select({ row: r2, col: c2 });
      } else {
        let c = 0;
        for (const key of Object.keys(sheet.cells)) {
          const p = parseKey(key);
          if (p.row === s.anchor.row) c = Math.max(c, p.col);
        }
        select({ row: s.anchor.row, col: c });
      }
      return;
    }
    if (k === "PageDown" || k === "PageUp") {
      e.preventDefault();
      const rows = Math.max(1, Math.floor((vpRef.current.height - HEADER) / (DEFAULT_ROW * zoom)) - 1);
      const target = { row: Math.max(0, Math.min(sheet.rowCount - 1, s.anchor.row + (k === "PageDown" ? rows : -rows))), col: s.anchor.col };
      if (e.shiftKey) select(target, { extend: true });
      else select(target);
      return;
    }
    if (k === "Escape") {
      setCopied(null);
      copiedRef.current = null;
      setFind(null);
      return;
    }
    if (k === " " && e.shiftKey && !mod) {
      e.preventDefault();
      setSel({ anchor: { row: s.anchor.row, col: 0 }, focus: { row: s.focus.row, col: sheet.columnCount - 1 }, extra: [], whole: "rows" });
      return;
    }
    if (k === " " && e.ctrlKey) {
      e.preventDefault();
      setSel({ anchor: { row: 0, col: s.anchor.col }, focus: { row: sheet.rowCount - 1, col: s.focus.col }, extra: [], whole: "cols" });
      return;
    }
    if (k === " " && !mod && editable) {
      const rec = sheet.cells[cellKey(s.anchor.row, s.anchor.col)];
      if (rec?.cb) {
        e.preventDefault();
        toggleCheckboxes();
        return;
      }
    }
    if ((k === "Backspace" || k === "Delete") && !mod) {
      e.preventDefault();
      if (e.shiftKey && k === "Backspace") {
        setSel({ anchor: s.anchor, focus: s.anchor, extra: [] });
        return;
      }
      if (editable) clear("contents");
      return;
    }
    if (mod) {
      const key = k.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (key === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (key === "a") {
        e.preventDefault();
        setSel({ anchor: { row: 0, col: 0 }, focus: { row: sheet.rowCount - 1, col: sheet.columnCount - 1 }, extra: [], whole: "all" });
        return;
      }
      if (!editable) return;
      if (key === "b") return void (e.preventDefault(), fmt({ font: { bold: !activeRec?.s?.font?.bold } }));
      if (key === "i") return void (e.preventDefault(), fmt({ font: { italic: !activeRec?.s?.font?.italic } }));
      if (key === "u") return void (e.preventDefault(), fmt({ font: { underline: activeRec?.s?.font?.underline && activeRec.s.font.underline !== "none" ? "none" : "single" } }));
      if (key === "x" && e.shiftKey) return void (e.preventDefault(), fmt({ font: { strikethrough: !activeRec?.s?.font?.strikethrough } }));
      if (key === "l" && e.shiftKey) return void (e.preventDefault(), fmt({ alignment: { horizontal: "left" } }));
      if (key === "e" && e.shiftKey) return void (e.preventDefault(), fmt({ alignment: { horizontal: "center" } }));
      if (key === "r" && e.shiftKey) return void (e.preventDefault(), fmt({ alignment: { horizontal: "right" } }));
      if (key === "\\") return void (e.preventDefault(), actions.clearFormatting());
      if (key === "d") {
        e.preventDefault();
        const r = lastRange;
        if (r.r2 > r.r1) fill({ ...r, r2: r.r1 }, r);
        else if (r.r1 > 0) fill({ r1: r.r1 - 1, r2: r.r1 - 1, c1: r.c1, c2: r.c2 }, { ...r, r1: r.r1 - 1 });
        return;
      }
      if (key === "r" && !e.shiftKey) {
        e.preventDefault();
        const r = lastRange;
        if (r.c2 > r.c1) fill({ ...r, c2: r.c1 }, r);
        else if (r.c1 > 0) fill({ r1: r.r1, r2: r.r2, c1: r.c1 - 1, c2: r.c1 - 1 }, { ...r, c1: r.c1 - 1 });
        return;
      }
      if (key === ";") {
        e.preventDefault();
        const now = new Date();
        const iso = e.shiftKey
          ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
          : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(s.anchor.row, s.anchor.col), rows: [[iso]] }]);
        return;
      }
      if (key === "v" && e.shiftKey) {
        e.preventDefault();
        void navigator.clipboard?.readText().then((t) => doPaste(t, "", true)).catch(() => showToast("Can't read the clipboard here. Use ⌘V."));
        return;
      }
      if (key === "f") {
        e.preventDefault();
        setFind((f) => f ?? { query: "", index: 0 });
        return;
      }
      if (key === "'") {
        e.preventDefault();
        askKarli();
        return;
      }
      if (k === "=" && e.altKey) {
        e.preventDefault();
        insertRows("above");
        return;
      }
      if (k === "-" && e.altKey) {
        e.preventDefault();
        deleteRows();
        return;
      }
      if (k === "=" || k === "+") {
        e.preventDefault();
        setZoom((z) => ZOOMS.find((x) => x > z + 0.001) ?? z);
        return;
      }
      if (k === "-") {
        e.preventDefault();
        setZoom((z) => [...ZOOMS].reverse().find((x) => x < z - 0.001) ?? z);
        return;
      }
      if (k === "0") {
        e.preventDefault();
        setZoom(1);
        return;
      }
      return;
    }
    if (e.ctrlKey && e.shiftKey && /^[1-6]$/.test(e.code.replace("Digit", ""))) {
      const n = e.code.replace("Digit", "");
      const patterns: Record<string, string> = { "1": "#,##0.00", "2": "h:mm:ss AM/PM", "3": "m/d/yyyy", "4": "$#,##0.00", "5": "0.00%", "6": "0.00E+00" };
      e.preventDefault();
      fmt({ numberFormat: { pattern: patterns[n]! } });
      return;
    }
    if (e.altKey && k === "=" && editable) {
      e.preventDefault();
      actions.sum("SUM");
      return;
    }
    if (k === "F11" && e.shiftKey) {
      e.preventDefault();
      addSheet();
      return;
    }
    if (k === "ContextMenu" || (k === "F10" && e.shiftKey)) {
      e.preventDefault();
      const box = rectBoxes(layout, vp, lastRange)[0];
      const wrap = scrollerRef.current!.getBoundingClientRect();
      setMenu({ kind: "cell", x: wrap.left + (box?.left ?? 60) + 8, y: wrap.top + (box ? box.top + box.height : 40) });
      return;
    }
    if (k.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey && editable) {
      const rec = sheet.cells[cellKey(s.anchor.row, s.anchor.col)];
      if (rec?.cb) return;
      e.preventDefault();
      startEdit("enter", k);
    }
  };

  const toggleCheckboxes = () => {
    const edits: Edit[] = [];
    const s = selRef.current;
    const activeOn = calc.value(si, s.anchor.row, s.anchor.col) === true;
    for (const r of ranges)
      for (let row = r.r1; row <= r.r2; row++)
        for (let col = r.c1; col <= r.c2; col++)
          if (sheet.cells[cellKey(row, col)]?.cb) edits.push({ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(row, col), rows: [[!activeOn]] });
    if (edits.length > 64) {
      // Many: write rows of booleans per range instead.
      apply(ranges.map((r) => ({ kind: "putRecords", sheet: sheet.name, topLeft: addrToA1(r.r1, r.c1), records: Array.from({ length: r.r2 - r.r1 + 1 }, (_, i) => Array.from({ length: r.c2 - r.c1 + 1 }, (_, j) => { const rec = sheet.cells[cellKey(r.r1 + i, r.c1 + j)]; return rec ? (rec.cb ? { ...rec, v: !activeOn } : rec) : null; })) })));
    } else if (edits.length) apply(edits);
  };

  /* ------------------------------------------------------------- mouse */
  const pointer = React.useRef<{ mode: "select" | "pick" | "fill"; start: Cell; src?: Rect } | null>(null);
  const autoScroll = React.useRef<{ x: number; y: number; raf: number } | null>(null);

  const cellAtClient = React.useCallback((clientX: number, clientY: number) => {
    const el = scrollerRef.current!;
    const b = el.getBoundingClientRect();
    return hitTest(layoutRef.current, vpRef.current, clientX - b.left, clientY - b.top);
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    const target = e.target as HTMLElement;
    if (target.closest(".sh-editor, .sh-fill-handle, .sh-table-filter, .sh-error-card")) return;
    const el = scrollerRef.current!;
    const b = el.getBoundingClientRect();
    // Native scrollbars
    if (e.clientX - b.left > el.clientWidth || e.clientY - b.top > el.clientHeight) return;
    const hit = cellAtClient(e.clientX, e.clientY);
    const resizeCol = target.closest<HTMLElement>("[data-resize-col]");
    const resizeRow = target.closest<HTMLElement>("[data-resize-row]");
    if (resizeCol && editable) {
      e.preventDefault();
      const col = Number(resizeCol.dataset.resizeCol);
      setResize({ axis: "col", index: col, start: e.clientX, size: (layout.colX[col + 1]! - layout.colX[col]!) / zoom });
      el.setPointerCapture(e.pointerId);
      return;
    }
    if (resizeRow && editable) {
      e.preventDefault();
      const row = Number(resizeRow.dataset.resizeRow);
      setResize({ axis: "row", index: row, start: e.clientY, size: (layout.rowY[row + 1]! - layout.rowY[row]!) / zoom });
      el.setPointerCapture(e.pointerId);
      return;
    }
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const ed = editingRef.current;
    if (hit.inColHeader && hit.inRowHeader) {
      e.preventDefault();
      if (ed) commitEdit(null);
      setSel({ anchor: { row: 0, col: 0 }, focus: { row: sheet.rowCount - 1, col: sheet.columnCount - 1 }, extra: [], whole: "all" });
      focusGrid();
      return;
    }
    if (hit.inColHeader) {
      e.preventDefault();
      if (ed) commitEdit(null);
      const s = selRef.current;
      if (e.shiftKey) setSel({ ...s, focus: { row: sheet.rowCount - 1, col: hit.col }, anchor: { row: 0, col: s.anchor.col }, whole: "cols" });
      else setSel({ anchor: { row: 0, col: hit.col }, focus: { row: sheet.rowCount - 1, col: hit.col }, extra: mod ? [...s.extra, lastRange] : [], whole: "cols" });
      pointer.current = { mode: "select", start: { row: 0, col: hit.col } };
      el.setPointerCapture(e.pointerId);
      focusGrid();
      return;
    }
    if (hit.inRowHeader) {
      e.preventDefault();
      if (ed) commitEdit(null);
      const s = selRef.current;
      if (e.shiftKey) setSel({ ...s, focus: { row: hit.row, col: sheet.columnCount - 1 }, anchor: { row: s.anchor.row, col: 0 }, whole: "rows" });
      else setSel({ anchor: { row: hit.row, col: 0 }, focus: { row: hit.row, col: sheet.columnCount - 1 }, extra: mod ? [...s.extra, lastRange] : [], whole: "rows" });
      pointer.current = { mode: "select", start: { row: hit.row, col: 0 } };
      el.setPointerCapture(e.pointerId);
      focusGrid();
      return;
    }
    const cell = { row: hit.row, col: hit.col };
    // Point mode: a click while typing a formula picks a reference.
    if (ed && canPickAt(ed.text, ed.pick ? ed.pick.start : ed.caret) && !(cell.row === ed.row && cell.col === ed.col)) {
      e.preventDefault();
      pickRef(cell, cell);
      pointer.current = { mode: "pick", start: cell };
      el.setPointerCapture(e.pointerId);
      return;
    }
    if (ed) {
      if (cell.row === ed.row && cell.col === ed.col) return;
      commitEdit(null);
    }
    e.preventDefault();
    // Checkbox and dropdown caret act at once.
    const cbKey = target.closest<HTMLElement>("[data-sh-checkbox]")?.dataset.shCheckbox;
    if (cbKey && editable) {
      const p = parseKey(cbKey);
      select(p);
      const v = calc.value(si, p.row, p.col) === true;
      apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(p.row, p.col), rows: [[!v]] }]);
      focusGrid();
      return;
    }
    const ddKey = target.closest<HTMLElement>("[data-sh-dropdown]")?.dataset.shDropdown;
    if (ddKey && editable) {
      const p = parseKey(ddKey);
      select(p);
      setDdPicker(p);
      return;
    }
    if (e.shiftKey) select(cell, { extend: true, keepView: true });
    else select(cell, { add: mod, keepView: true });
    pointer.current = { mode: "select", start: cell };
    el.setPointerCapture(e.pointerId);
    focusGrid();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (resize) {
      const delta = (resize.axis === "col" ? e.clientX : e.clientY) - resize.start;
      setResize((r) => (r ? { ...r, size: Math.max(16, (resize.axis === "col" ? layout.colX[r.index + 1]! - layout.colX[r.index]! : layout.rowY[r.index + 1]! - layout.rowY[r.index]!) / zoom + delta / zoom) } : r));
      return;
    }
    const p = pointer.current;
    if (!p) return;
    const el = scrollerRef.current!;
    const b = el.getBoundingClientRect();
    // Auto-scroll near the edges.
    const ax = e.clientX < b.left + GUTTER + 8 ? -1 : e.clientX > b.right - 16 ? 1 : 0;
    const ay = e.clientY < b.top + HEADER + 8 ? -1 : e.clientY > b.bottom - 16 ? 1 : 0;
    if ((ax || ay) && !autoScroll.current) {
      const tick = () => {
        if (!autoScroll.current) return;
        el.scrollLeft += autoScroll.current.x * 18;
        el.scrollTop += autoScroll.current.y * 18;
        autoScroll.current.raf = requestAnimationFrame(tick);
      };
      autoScroll.current = { x: ax, y: ay, raf: requestAnimationFrame(tick) };
    } else if (autoScroll.current) {
      autoScroll.current.x = ax;
      autoScroll.current.y = ay;
      if (!ax && !ay) {
        cancelAnimationFrame(autoScroll.current.raf);
        autoScroll.current = null;
      }
    }
    const hit = cellAtClient(e.clientX, e.clientY);
    const s = selRef.current;
    if (p.mode === "pick") {
      const ed = editingRef.current;
      if (ed?.pick) pickRef(ed.pick.anchor, { row: hit.row, col: hit.col });
      return;
    }
    if (p.mode === "fill" && p.src) {
      const src = p.src;
      const down = hit.row - src.r2;
      const right = hit.col - src.c2;
      if (down <= 0 && right <= 0) setFillDrag(null);
      else if (down >= right) setFillDrag({ ...src, r2: Math.max(src.r2, hit.row) });
      else setFillDrag({ ...src, c2: Math.max(src.c2, hit.col) });
      return;
    }
    if (s.whole === "cols") setSel({ ...s, focus: { row: sheet.rowCount - 1, col: hit.col } });
    else if (s.whole === "rows") setSel({ ...s, focus: { row: hit.row, col: sheet.columnCount - 1 } });
    else if (s.focus.row !== hit.row || s.focus.col !== hit.col) setSel({ ...s, focus: { row: hit.row, col: hit.col } });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (autoScroll.current) {
      cancelAnimationFrame(autoScroll.current.raf);
      autoScroll.current = null;
    }
    if (resize) {
      const r = resize;
      setResize(null);
      if (r.axis === "col") {
        const s = selRef.current;
        const cols = s.whole === "cols" && r.index >= lastRange.c1 && r.index <= lastRange.c2 ? colsSpan(lastRange) : colToLetters(r.index);
        apply([{ kind: "setColumnWidths", sheet: sheet.name, columns: cols, widthInPixels: Math.round(r.size) }]);
      } else {
        const s = selRef.current;
        const rows = s.whole === "rows" && r.index >= lastRange.r1 && r.index <= lastRange.r2 ? rowsSpan(lastRange) : `${r.index + 1}`;
        apply([{ kind: "setRowHeights", sheet: sheet.name, rows, heightInPixels: Math.round(r.size) }]);
      }
      return;
    }
    const p = pointer.current;
    pointer.current = null;
    try {
      scrollerRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }
    if (p?.mode === "fill" && p.src) {
      const dest = fillDrag;
      setFillDrag(null);
      if (dest) fill(p.src, dest);
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const rc = target.closest<HTMLElement>("[data-resize-col]");
    if (rc && editable) {
      const col = Number(rc.dataset.resizeCol);
      const s = selRef.current;
      const cols = s.whole === "cols" && col >= lastRange.c1 && col <= lastRange.c2 ? colsSpan(lastRange) : colToLetters(col);
      apply([{ kind: "fitColumns", sheet: sheet.name, columns: cols }]);
      return;
    }
    const rr = target.closest<HTMLElement>("[data-resize-row]");
    if (rr && editable) {
      apply([{ kind: "setRowHeights", sheet: sheet.name, rows: `${Number(rr.dataset.resizeRow) + 1}`, heightInPixels: null }]);
      return;
    }
    if (target.closest(".sh-col-header, .sh-row-header, .sh-corner")) return;
    const hit = cellAtClient(e.clientX, e.clientY);
    if (hit.inColHeader || hit.inRowHeader) return;
    if (sheet.cells[cellKey(hit.row, hit.col)]?.cb) return;
    startEdit("edit");
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (editingRef.current) commitEdit(null);
    const hit = cellAtClient(e.clientX, e.clientY);
    const inside = ranges.some((r) => hit.row >= r.r1 && hit.row <= r.r2 && hit.col >= r.c1 && hit.col <= r.c2);
    if (hit.inColHeader && !hit.inRowHeader) {
      if (!(selRef.current.whole === "cols" && inside)) setSel({ anchor: { row: 0, col: hit.col }, focus: { row: sheet.rowCount - 1, col: hit.col }, extra: [], whole: "cols" });
      setMenu({ kind: "colHeader", x: e.clientX, y: e.clientY, col: hit.col });
      return;
    }
    if (hit.inRowHeader && !hit.inColHeader) {
      if (!(selRef.current.whole === "rows" && inside)) setSel({ anchor: { row: hit.row, col: 0 }, focus: { row: hit.row, col: sheet.columnCount - 1 }, extra: [], whole: "rows" });
      setMenu({ kind: "rowHeader", x: e.clientX, y: e.clientY, row: hit.row });
      return;
    }
    if (!inside) select({ row: hit.row, col: hit.col }, { keepView: true });
    setMenu({ kind: "cell", x: e.clientX, y: e.clientY });
  };

  /* ------------------------------------------------------- editor keys */
  const acList = React.useMemo(() => {
    if (!editing) return [];
    const tok = functionTokenAt(editing.text, editing.caret);
    if (!tok || tok.token.length < 1) return [];
    const up = tok.token.toUpperCase();
    return (SUPPORTED_FUNCTIONS as readonly string[]).filter((n) => n.startsWith(up)).slice(0, 8);
  }, [editing]);

  const acceptAc = (name: string) => {
    const ed = editingRef.current;
    if (!ed) return;
    const tok = functionTokenAt(ed.text, ed.caret);
    if (!tok) return;
    const after = ed.text.slice(ed.caret);
    const text = `${ed.text.slice(0, tok.start)}${name}(${after}`;
    const caret = tok.start + name.length + 1;
    setEditText(text, caret);
    requestAnimationFrame(() => {
      const el = ed.where === "bar" ? barRef.current : editorRef.current;
      el?.setSelectionRange(caret, caret);
    });
  };

  const onEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ed = editingRef.current;
    if (!ed) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const k = e.key;
    if (acList.length && (k === "ArrowDown" || k === "ArrowUp")) {
      e.preventDefault();
      setAcIndex((i) => (i + (k === "ArrowDown" ? 1 : -1) + acList.length) % acList.length);
      return;
    }
    if (acList.length && (k === "Tab" || (k === "Enter" && !e.shiftKey && !mod && !e.altKey))) {
      e.preventDefault();
      acceptAc(acList[acIndex] ?? acList[0]!);
      return;
    }
    if (k === "Escape") {
      e.preventDefault();
      cancelEdit();
      return;
    }
    if (k === "Enter" && (e.altKey || (mod && !e.shiftKey && false))) {
      e.preventDefault();
      const el = e.currentTarget;
      const s = el.selectionStart;
      setEditText(ed.text.slice(0, s) + "\n" + ed.text.slice(el.selectionEnd), s + 1);
      requestAnimationFrame(() => el.setSelectionRange(s + 1, s + 1));
      return;
    }
    if (k === "Enter") {
      e.preventDefault();
      if (mod) commitEdit(null, { fillAll: true });
      else commitEdit({ dr: e.shiftKey ? -1 : 1, dc: 0 });
      return;
    }
    if (k === "Tab") {
      e.preventDefault();
      commitEdit({ dr: 0, dc: e.shiftKey ? -1 : 1 });
      return;
    }
    if (k === "F2") {
      e.preventDefault();
      setEditing({ ...ed, mode: ed.mode === "enter" ? "edit" : "enter" });
      return;
    }
    if (k === "F4" && ed.text.startsWith("=")) {
      // Cycle $ anchoring of the reference at the caret.
      e.preventDefault();
      const refs = listRefs(ed.text);
      const at = refs.find((r) => ed.caret >= r.index && ed.caret <= r.index + r.text.length);
      if (!at) return;
      const bare = at.text.replace(/\$/g, "");
      const m = /^([^!]*!)?([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(bare);
      if (!m) return;
      const state = at.text.includes("$") ? (/\$[A-Za-z]+\$\d/.test(at.text) ? 1 : /[A-Za-z]\$\d/.test(at.text) ? 2 : 3) : 0;
      const next = (state + 1) % 4;
      const part = (c: string, r: string) => (next === 1 ? `$${c}$${r}` : next === 2 ? `${c}$${r}` : next === 3 ? `$${c}${r}` : `${c}${r}`);
      const rep = `${m[1] ?? ""}${part(m[2]!, m[3]!)}${m[4] ? `:${part(m[4], m[5]!)}` : ""}`;
      const text = ed.text.slice(0, at.index) + rep + ed.text.slice(at.index + at.text.length);
      const caret = at.index + rep.length;
      setEditText(text, caret);
      requestAnimationFrame(() => e.currentTarget?.setSelectionRange(caret, caret));
      return;
    }
    const arrows: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
    const dir = arrows[k];
    if (dir && ed.mode === "enter") {
      const pickable = ed.pick || canPickAt(ed.text, e.currentTarget.selectionStart);
      if (pickable && ed.text.startsWith("=")) {
        e.preventDefault();
        const from = ed.pick ? (e.shiftKey ? ed.pick.focus : ed.pick.anchor) : { row: ed.row, col: ed.col };
        const to = step(from, dir[0], dir[1], mod);
        if (e.shiftKey && ed.pick) pickRef(ed.pick.anchor, to);
        else pickRef(to, to);
        scrollIntoView(to);
        return;
      }
      e.preventDefault();
      commitEdit({ dr: dir[0], dc: dir[1] });
    }
  };

  /* ----------------------------------------------------- figures/errors */
  const figures = React.useMemo(() => {
    const nums: number[] = [];
    let count = 0;
    let area = 0;
    for (const r of ranges) area += (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
    if (area <= 1) return null;
    const visit = (row: number, col: number) => {
      const v = calc.value(si, row, col);
      if (v === null) return;
      count++;
      if (typeof v === "number") nums.push(v);
    };
    if (area <= 50_000) {
      for (const r of ranges) for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) visit(row, col);
    } else {
      for (const key of Object.keys(sheet.cells)) {
        const p = parseKey(key);
        if (ranges.some((r) => p.row >= r.r1 && p.row <= r.r2 && p.col >= r.c1 && p.col <= r.c2)) visit(p.row, p.col);
      }
    }
    if (!count) return null;
    const sum = nums.reduce((a, b) => a + b, 0);
    const fmtN = (n: number) =>
      activePattern && activePattern !== "General" && !isDatePattern(activePattern) ? formatValue(n, activePattern).text : n.toLocaleString("en-US", { maximumFractionDigits: 10 });
    const vals: Record<Figure, string> = {
      Sum: fmtN(sum),
      Average: nums.length ? fmtN(sum / nums.length) : "—",
      Min: nums.length ? fmtN(Math.min(...nums)) : "—",
      Max: nums.length ? fmtN(Math.max(...nums)) : "—",
      Count: count.toLocaleString(),
      "Count numbers": nums.length.toLocaleString(),
    };
    return { vals, hasNumbers: nums.length > 0 };
  }, [activePattern, calc, ranges, sheet.cells, si]);

  const errors = React.useMemo(() => {
    const out: Array<{ row: number; col: number; error: string; why?: string }> = [];
    for (const [key, rec] of Object.entries(sheet.cells)) {
      if (!rec.f) continue;
      const p = parseKey(key);
      const v = calc.value(si, p.row, p.col);
      if (isError(v)) out.push({ ...p, error: v.error, why: v.why });
    }
    return out.sort((a, b) => a.row - b.row || a.col - b.col);
  }, [calc, sheet.cells, si]);

  const findMatches = React.useMemo(() => {
    if (!find?.query) return [];
    const q = find.query.toLowerCase();
    const out: Cell[] = [];
    for (const key of Object.keys(sheet.cells)) {
      const p = parseKey(key);
      if (shownText(calc, si, p.row, p.col).toLowerCase().includes(q) || sheet.cells[key]?.f?.toLowerCase().includes(q)) out.push(p);
      if (out.length > 5000) break;
    }
    return out.sort((a, b) => a.row - b.row || a.col - b.col);
  }, [calc, find?.query, sheet.cells, si]);

  /* ------------------------------------------------------------ render */
  const editingKey = editing ? cellKey(editing.row, editing.col) : null;
  const ctx: CellsContext = { sheet, si, calc, layout, dark, showFormulas, dropdowns: wb.dropdowns ?? {}, bands, editingKey, merges, condEval };
  const vis = visibleRange(layout, vp);
  const rows: [number, number] = [Math.max(layout.frozenRows, vis.r1 - OVERSCAN_ROWS), Math.min(sheet.rowCount - 1, vis.r2 + OVERSCAN_ROWS)];
  const cols: [number, number] = [Math.max(layout.frozenCols, vis.c1 - OVERSCAN_COLS), Math.min(sheet.columnCount - 1, vis.c2 + OVERSCAN_COLS)];
  const frozenRowsSpan: [number, number] = [0, layout.frozenRows - 1];
  const frozenColsSpan: [number, number] = [0, layout.frozenCols - 1];

  // Overlay pieces per layer.
  const overlays: Record<Quadrant, React.ReactNode[]> = { main: [], top: [], left: [], corner: [] };
  const addRect = (rect: Rect, className: string, key: string, style?: React.CSSProperties, children?: (p: Piece, i: number) => React.ReactNode) => {
    rectPieces(layout, rect).forEach((p, i) =>
      overlays[p.quadrant].push(
        <div
          key={`${key}-${i}`}
          className={className}
          data-edge-top={p.edges.top || undefined}
          data-edge-bottom={p.edges.bottom || undefined}
          data-edge-left={p.edges.left || undefined}
          data-edge-right={p.edges.right || undefined}
          style={{ left: p.left, top: p.top, width: p.width, height: p.height, ...style }}
        >
          {children?.(p, i)}
        </div>,
      ),
    );
  };

  // Tables: outline when the active cell is inside.
  for (const b of bands) {
    const inside = active.col >= b.c1 && active.col <= b.c2 && active.row >= b.h1 && active.row <= Math.max(b.last, b.f2 ?? -1);
    if (inside) addRect({ r1: b.h1, c1: b.c1, r2: Math.max(b.last, b.f2 ?? -1), c2: b.c2 }, "sh-table-outline", `tbl${b.id}`);
  }
  // Find matches
  if (find?.query)
    findMatches.slice(0, 500).forEach((m, i) => addRect({ r1: m.row, c1: m.col, r2: m.row, c2: m.col }, i === find.index % Math.max(1, findMatches.length) ? "sh-find-hit sh-find-current" : "sh-find-hit", `f${i}`));
  // Karli's changes
  if (marks)
    marks.changes
      .filter((c) => c.sheetId === sheet.id)
      .flatMap((c) => c.ranges)
      .slice(0, 40)
      .forEach((txt, i) => {
        const r = parseRange(txt) ?? (/^\d+(:\d+)?$/.test(txt) ? (() => { const [a, b] = txt.split(":").map(Number) as [number, number?]; return { r1: a - 1, r2: (b ?? a) - 1, c1: 0, c2: Math.min(sheet.columnCount - 1, 25) }; })() : null);
        if (!r) return;
        addRect(r, "sh-karli-change", `k${marks.revision}-${i}`, undefined, (p, j) =>
          i === 0 && j === 0 && p.edges.top ? (
            // At the top of the sheet the flag would sit under the headers, so it hangs below the range.
            <span className="sh-karli-flag" data-inside={p.top - (p.quadrant === "main" || p.quadrant === "left" ? HEADER : 0) < 18 ? "true" : undefined}>
              Karli
            </span>
          ) : null,
        );
      });
  // Formula references while typing
  if (editing?.text.startsWith("=")) {
    const seen = new Map<string, number>();
    listRefs(editing.text).forEach((ref, i) => {
      if (ref.sheet && ref.sheet.toLowerCase() !== sheet.name.toLowerCase()) return;
      const bare = ref.text.replace(/\$/g, "").replace(/^.*!/, "");
      const rect = parseRange(bare) ?? (parseCell(bare) ? { r1: parseCell(bare)!.row, c1: parseCell(bare)!.col, r2: parseCell(bare)!.row, c2: parseCell(bare)!.col } : null);
      if (!rect) return;
      const ci = seen.get(bare) ?? seen.size;
      seen.set(bare, ci);
      const tint = REF_TINTS[ci % REF_TINTS.length]!;
      addRect(rect, "sh-ref-box", `ref${i}`, { borderColor: tint, background: `color-mix(in srgb, ${tint} 10%, transparent)` });
    });
  }
  // Selection
  const single = ranges.length === 1 && lastRange.r1 === lastRange.r2 && lastRange.c1 === lastRange.c2;
  if (!single) ranges.forEach((r, i) => addRect(r, pointer.current?.mode === "select" ? "sh-sel-fill sh-sel-held" : "sh-sel-fill", `sel${i}`));
  if (copied && copied.sheetName === sheet.name) addRect(copied.rect, "sh-copy-ants", "ants");
  if (fillDrag) addRect(fillDrag, "sh-fill-preview", "fillp");
  const activeRect = expandForMerges({ r1: active.row, c1: active.col, r2: active.row, c2: active.col }, merges);
  addRect(activeRect, "sh-active", "active");
  // Fill handle at the bottom-right of the range
  if (editable && !editing && ranges.length === 1 && !sel.whole) {
    const r = lastRange;
    const pieces = rectPieces(layout, r).filter((p) => p.edges.bottom && p.edges.right);
    const p = pieces[pieces.length - 1];
    if (p)
      overlays[p.quadrant].push(
        <div
          key="fill-handle"
          className="sh-fill-handle"
          style={{ left: p.left + p.width - 5, top: p.top + p.height - 5 }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            pointer.current = { mode: "fill", start: { row: r.r2, col: r.c2 }, src: r };
            scrollerRef.current?.setPointerCapture(e.pointerId);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            // Down to the end of the data beside it.
            const besideCol = r.c1 > 0 && isFilled(r.r2 + 1, r.c1 - 1) ? r.c1 - 1 : isFilled(r.r2 + 1, r.c2 + 1) ? r.c2 + 1 : -1;
            if (besideCol < 0) return;
            let end = r.r2 + 1;
            while (end + 1 < sheet.rowCount && isFilled(end + 1, besideCol)) end++;
            fill(r, { ...r, r2: end });
          }}
        />,
      );
  }
  // Column filter funnel buttons on sheet.filter header row
  const filterRect = sheet.filter ? parseRange(sheet.filter.range) : null;
  if (filterRect && !editing) {
    for (let c = filterRect.c1; c <= filterRect.c2; c++) {
      const pieces = rectPieces(layout, { r1: filterRect.r1, c1: c, r2: filterRect.r1, c2: c });
      const p = pieces[0];
      if (!p || p.width < 36) continue;
      const size = Math.min(22, p.height - 6);
      const colCrit = sheet.filter?.columns?.[String(c)];
      const isActiveCol = Boolean(
        (colCrit?.hiddenValues && colCrit.hiddenValues.length > 0) ||
          (colCrit?.textContains && colCrit.textContains.trim() !== ""),
      );
      overlays[p.quadrant].push(
        <button
          key={`fl${c}`}
          type="button"
          className="sh-table-filter sh-col-filter-btn"
          data-active={isActiveCol ? "true" : undefined}
          title={isActiveCol ? "Filter active — click to edit" : "Filter column"}
          aria-label={`Filter ${colToLetters(c)}`}
          style={{ left: p.left + p.width - size - 4, top: p.top + (p.height - size) / 2, width: size, height: size }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => setMenu({ kind: "colFilter", box: e.currentTarget.getBoundingClientRect(), col: c })}
        >
          <Funnel size={11} weight={isActiveCol ? "fill" : "bold"} />
        </button>,
      );
    }
  }

  // Table header filter/sort buttons
  for (const b of bands) {
    if (editing) break;
    for (let c = b.c1; c <= b.c2; c++) {
      if (filterRect && b.h2 === filterRect.r1 && c >= filterRect.c1 && c <= filterRect.c2) continue;
      const pieces = rectPieces(layout, { r1: b.h2, c1: c, r2: b.h2, c2: c });
      const p = pieces[0];
      if (!p || p.width < 40) continue;
      const size = Math.min(22, p.height - 6);
      overlays[p.quadrant].push(
        <button
          key={`tf${b.id}${c}`}
          type="button"
          className="sh-table-filter"
          title="Sort"
          aria-label={`Sort by ${colToLetters(c)}`}
          style={{ left: p.left + p.width - size - 4, top: p.top + (p.height - size) / 2, width: size, height: size }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => setMenu({ kind: "tableSort", box: e.currentTarget.getBoundingClientRect(), col: c, tableId: b.id })}
        >
          <CaretDown size={11} weight="bold" />
        </button>,
      );
    }
  }

  // In-cell editor
  let editorEl: React.ReactNode = null;
  if (editing) {
    const rect = expandForMerges({ r1: editing.row, c1: editing.col, r2: editing.row, c2: editing.col }, merges);
    const p = rectPieces(layout, rect)[0];
    if (p) {
      const rec = sheet.cells[cellKey(editing.row, editing.col)];
      const pt = rec?.s?.font?.size ?? 10;
      const fs = fontPx(pt) * zoom;
      const lh = lineHeightPx(pt) * zoom;
      const lines = editing.text.split("\n");
      const textW = Math.max(...lines.map((l) => measureText(l, pt, Boolean(rec?.s?.font?.bold)))) * zoom + 24;
      const maxW = Math.max(p.width, vp.width - p.left - 16);
      const width = Math.min(Math.max(p.width, textW), maxW);
      const wrapLines = Math.ceil(textW / Math.max(1, width));
      const height = Math.max(p.height, Math.min(vp.height * 0.6, (lines.length + Math.max(0, wrapLines - 1)) * lh + 10 * zoom));
      editorEl = (
        <textarea
          key="editor"
          ref={editorRef}
          className="sh-editor"
          spellCheck={false}
          value={editing.text}
          aria-label={`Edit ${addrToA1(editing.row, editing.col)}`}
          style={{
            left: p.left,
            top: p.top,
            width,
            height,
            fontSize: fs,
            lineHeight: `${lh}px`,
            fontWeight: rec?.s?.font?.bold ? 600 : undefined,
            fontStyle: rec?.s?.font?.italic ? "italic" : undefined,
            paddingTop: 5 * zoom,
            paddingLeft: 6 * zoom - 1,
            fontFamily: editing.text.startsWith("=") ? "var(--sh-font-mono)" : undefined,
          }}
          onChange={(e) => setEditText(e.target.value, e.target.selectionStart)}
          onSelect={(e) => {
            const c = e.currentTarget.selectionStart;
            setEditing((ed) => (ed && ed.caret !== c ? { ...ed, caret: c, pick: ed.pick && c >= ed.pick.start && c <= ed.pick.end ? ed.pick : null } : ed));
          }}
          onKeyDown={onEditorKeyDown}
          onBlur={(e) => {
            const to = e.relatedTarget as HTMLElement | null;
            if (to && (to === barRef.current || to.closest(".sh-ac"))) return;
            if (editingRef.current?.where === "cell" && !pointer.current) commitEdit(null);
          }}
        />
      );
      overlays[p.quadrant].push(editorEl);
    }
  }

  React.useLayoutEffect(() => {
    if (!editing || editing.where !== "cell") return;
    const el = editorRef.current;
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(editing.caret, editing.caret);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.row, editing?.col, editing?.where, editing !== null]);

  // Viewport-space box of the active cell (for cards beside it).
  const activeBox = rectBoxes(layout, vp, activeRect)[0] ?? null;

  const headerActive = {
    cFrom: ranges.map((r) => r.c1),
    cTo: ranges.map((r) => r.c2),
    rFrom: ranges.map((r) => r.r1),
    rTo: ranges.map((r) => r.r2),
  };
  const fullCol = (c: number) => ranges.some((r) => r.r1 === 0 && r.r2 === sheet.rowCount - 1 && c >= r.c1 && c <= r.c2);
  const fullRow = (r: number) => ranges.some((x) => x.c1 === 0 && x.c2 === sheet.columnCount - 1 && r >= x.r1 && r <= x.r2);

  const contentW = GUTTER + layout.totalW;
  const contentH = HEADER + layout.totalH;

  const barText = editing ? editing.text : showFormulas ? activeRec?.f ?? editTextOf(activeRec, activeValue, activePattern) : editTextOf(activeRec, activeValue, activePattern);
  const activeError = !editing && isError(activeValue) && errorCardHidden !== cellKey(active.row, active.col) ? activeValue : null;

  const cellMenu = (): MenuItem[] => {
    const r = lastRange;
    const nR = r.r2 - r.r1 + 1;
    const nC = r.c2 - r.c1 + 1;
    const hasMerge = merges.some((m) => !(m.r2 < r.r1 || m.r1 > r.r2 || m.c2 < r.c1 || m.c1 > r.c2));
    const hasDropdown = ranges.some((rr) => { for (let row = rr.r1; row <= Math.min(rr.r2, rr.r1 + 500); row++) for (let col = rr.c1; col <= rr.c2; col++) if (sheet.cells[cellKey(row, col)]?.dd) return true; return false; });
    const table = tableAt(active.row, active.col);
    const items: MenuItem[] = [
      { label: "Cut", shortcut: "⌘X", onSelect: () => doCopy(true) },
      { label: "Copy", shortcut: "⌘C", onSelect: () => doCopy(false) },
      { label: "Paste", shortcut: "⌘V", onSelect: () => void navigator.clipboard?.readText().then((t) => doPaste(t, "")).catch(() => showToast("Use ⌘V to paste here.")) },
      { label: "Paste values only", shortcut: "⇧⌘V", onSelect: () => void navigator.clipboard?.readText().then((t) => doPaste(t, "", true)).catch(() => showToast("Use ⇧⌘V to paste here.")) },
    ];
    if (!editable) return [items[1]!];
    items.push(
      { kind: "separator" },
      { kind: "submenu", label: "Insert rows", items: [{ label: nR === 1 ? "Insert 1 row above" : `Insert ${nR} rows above`, onSelect: () => insertRows("above") }, { label: nR === 1 ? "Insert 1 row below" : `Insert ${nR} rows below`, onSelect: () => insertRows("below") }] },
      { kind: "submenu", label: "Insert columns", items: [{ label: nC === 1 ? "Insert 1 column left" : `Insert ${nC} columns left`, onSelect: () => insertCols("left") }, { label: nC === 1 ? "Insert 1 column right" : `Insert ${nC} columns right`, onSelect: () => insertCols("right") }] },
      { kind: "separator" },
      { kind: "submenu", label: "Clear", items: [{ label: "Contents", shortcut: "⌫", onSelect: () => clear("contents") }, { label: "Formatting", shortcut: "⌘\\", onSelect: () => clear("formats") }, { label: "Everything", onSelect: () => clear("all") }] },
      ...(hasDropdown ? [{ label: "Remove dropdown", onSelect: () => fmt({ cellControl: { kind: "none" } } as CellFormat) } as MenuItem] : []),
      { kind: "submenu", label: "Delete", items: [{ label: nR === 1 ? "Delete row" : `Delete ${nR} rows`, danger: true, onSelect: deleteRows }, { label: nC === 1 ? "Delete column" : `Delete ${nC} columns`, danger: true, onSelect: deleteCols }] },
      { kind: "separator" },
      {
        kind: "submenu",
        label: "Sort",
        items: [
          ...(nR > 1 ? [{ label: `Sort range by ${colToLetters(active.col)}, A → Z`, onSelect: () => sortBy(active.col, "ascending", "range") }, { label: `Sort range by ${colToLetters(active.col)}, Z → A`, onSelect: () => sortBy(active.col, "descending", "range") }, { kind: "separator" } as MenuItem] : []),
          { label: `Sort sheet by ${colToLetters(active.col)}, A → Z`, onSelect: () => sortBy(active.col, "ascending", "sheet") },
          { label: `Sort sheet by ${colToLetters(active.col)}, Z → A`, onSelect: () => sortBy(active.col, "descending", "sheet") },
        ],
      },
      {
        kind: "submenu",
        label: "Freeze",
        items: [
          { label: "No rows", checked: !sheet.frozenRows, onSelect: () => freezeRows(null) },
          { label: `Up to row ${active.row + 1}`, checked: sheet.frozenRows === active.row + 1, onSelect: () => freezeRows(active.row + 1) },
          { label: "1 row", checked: sheet.frozenRows === 1, onSelect: () => freezeRows(1) },
          { label: "2 rows", checked: sheet.frozenRows === 2, onSelect: () => freezeRows(2) },
          { kind: "separator" },
          { label: "No columns", checked: !sheet.frozenCols, onSelect: () => freezeCols(null) },
          { label: `Up to column ${colToLetters(active.col)}`, checked: sheet.frozenCols === active.col + 1, onSelect: () => freezeCols(active.col + 1) },
          { label: "1 column", checked: sheet.frozenCols === 1, onSelect: () => freezeCols(1) },
        ],
      },
      { kind: "separator" },
      ...((nR > 1 || nC > 1) && !hasMerge ? [{ label: "Merge cells", onSelect: actions.merge } as MenuItem] : []),
      ...(hasMerge ? [{ label: "Unmerge cells", onSelect: actions.unmerge } as MenuItem] : []),
      {
        kind: "submenu",
        label: "Cell type",
        items: [
          { label: "Plain", onSelect: () => fmt({ cellControl: { kind: "none" } } as CellFormat) },
          { label: "Checkbox", onSelect: () => fmt({ cellControl: { kind: "checkbox" } } as CellFormat) },
          { label: "Dropdown", onSelect: makeDropdown },
        ],
      },
      table
        ? { label: "Remove table format", onSelect: () => apply([{ kind: "setCellTable", sheet: sheet.name, cellTableId: table.id, cellTable: null }]) }
        : { label: "Format as table", onSelect: formatAsTable },
      { kind: "separator" },
      { label: "Insert chart", icon: <ChartBar size={14} />, onSelect: insertChart },
      { label: sheet.filter ? "Remove filter" : "Create filter", icon: <Funnel size={14} />, onSelect: toggleFilter },
      { label: "Conditional formatting…", icon: <PaintBrushBroad size={14} />, onSelect: () => setCondPanelOpen(true) },
      {
        kind: "submenu",
        label: "Formatting",
        items: [
          { label: "Bold", shortcut: "⌘B", checked: Boolean(activeRec?.s?.font?.bold), onSelect: () => fmt({ font: { bold: !activeRec?.s?.font?.bold } }) },
          { label: "Italic", shortcut: "⌘I", checked: Boolean(activeRec?.s?.font?.italic), onSelect: () => fmt({ font: { italic: !activeRec?.s?.font?.italic } }) },
          { label: "Underline", shortcut: "⌘U", checked: Boolean(activeRec?.s?.font?.underline && activeRec.s.font.underline !== "none"), onSelect: () => fmt({ font: { underline: activeRec?.s?.font?.underline && activeRec.s.font.underline !== "none" ? "none" : "single" } }) },
          { label: "Strikethrough", shortcut: "⇧⌘X", checked: Boolean(activeRec?.s?.font?.strikethrough), onSelect: () => fmt({ font: { strikethrough: !activeRec?.s?.font?.strikethrough } }) },
          { kind: "separator" },
          { kind: "submenu", label: "Wrap", items: (["overflow", "wrap", "clip"] as const).map((w) => ({ label: w[0]!.toUpperCase() + w.slice(1), checked: (activeRec?.s?.alignment?.wrap ?? "overflow") === w, onSelect: () => fmt({ alignment: { wrap: w } }) })) },
          { kind: "separator" },
          { label: "Clear formatting", shortcut: "⌘\\", onSelect: actions.clearFormatting },
        ],
      },
      { kind: "submenu", label: "Figures", items: ["SUM", "AVERAGE", "MIN", "MAX", "COUNT"].map((fn) => ({ label: fn[0] + fn.slice(1).toLowerCase(), onSelect: () => actions.sum(fn) })) },
      { kind: "separator" },
      { label: "Ask Karli about this", shortcut: "⌘'", icon: <Sparkle size={14} />, onSelect: () => askKarli() },
    );
    return items;
  };

  const headerMenu = (axis: "row" | "col", index: number): MenuItem[] => {
    const r = lastRange;
    const n = axis === "row" ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1;
    const word = axis === "row" ? (n === 1 ? "row" : `${n} rows`) : n === 1 ? "column" : `${n} columns`;
    if (!editable) return [{ label: "Copy", onSelect: () => doCopy(false) }];
    return axis === "row"
      ? [
          { label: `Insert ${n === 1 ? "1 row" : word} above`, onSelect: () => insertRows("above") },
          { label: `Insert ${n === 1 ? "1 row" : word} below`, onSelect: () => insertRows("below") },
          { label: `Delete ${word}`, danger: true, onSelect: deleteRows },
          { label: `Clear ${word}`, onSelect: () => clear("contents") },
          { kind: "separator" },
          { label: "Resize rows…", onSelect: () => { const v = window.prompt("Row height in pixels", String(Math.round((layout.rowY[index + 1]! - layout.rowY[index]!) / zoom))); if (v) apply([{ kind: "setRowHeights", sheet: sheet.name, rows: rowsSpan(r), heightInPixels: Number(v) }]); } },
          { label: "Fit to text", onSelect: () => apply([{ kind: "setRowHeights", sheet: sheet.name, rows: rowsSpan(r), heightInPixels: null }]) },
          { label: `Freeze up to row ${index + 1}`, checked: sheet.frozenRows === index + 1, onSelect: () => freezeRows(sheet.frozenRows === index + 1 ? null : index + 1) },
          { label: "Group rows", onSelect: () => apply([{ kind: "groupRows", sheet: sheet.name, groups: [{ rows: rowsSpan(r), isCollapsed: false }] }]) },
          ...(sheet.rowGroups?.length ? [{ kind: "submenu", label: "Groups", items: sheet.rowGroups.map((g) => ({ label: `${g.collapsed ? "Expand" : "Collapse"} rows ${g.start + 1}–${g.end + 1}`, onSelect: () => apply([{ kind: "groupRows", sheet: sheet.name, groups: [{ rows: `${g.start + 1}:${g.end + 1}`, isCollapsed: !g.collapsed }] }]) })).concat(sheet.rowGroups.map((g) => ({ label: `Ungroup rows ${g.start + 1}–${g.end + 1}`, onSelect: () => apply([{ kind: "ungroupRows", sheet: sheet.name, groups: [`${g.start + 1}:${g.end + 1}`] }]) }))) } as MenuItem] : []),
        ]
      : [
          { label: `Insert ${n === 1 ? "1 column" : word} left`, onSelect: () => insertCols("left") },
          { label: `Insert ${n === 1 ? "1 column" : word} right`, onSelect: () => insertCols("right") },
          { label: `Delete ${word}`, danger: true, onSelect: deleteCols },
          { label: `Clear ${word}`, onSelect: () => clear("contents") },
          { kind: "separator" },
          { label: "Sort sheet A → Z", onSelect: () => sortBy(index, "ascending", "sheet") },
          { label: "Sort sheet Z → A", onSelect: () => sortBy(index, "descending", "sheet") },
          { kind: "separator" },
          { label: "Resize columns…", onSelect: () => { const v = window.prompt("Column width in pixels", String(Math.round((layout.colX[index + 1]! - layout.colX[index]!) / zoom))); if (v) apply([{ kind: "setColumnWidths", sheet: sheet.name, columns: colsSpan(r), widthInPixels: Number(v) }]); } },
          { label: "Fit to data", onSelect: () => apply([{ kind: "fitColumns", sheet: sheet.name, columns: colsSpan(r) }]) },
          { label: `Freeze up to column ${colToLetters(index)}`, checked: sheet.frozenCols === index + 1, onSelect: () => freezeCols(sheet.frozenCols === index + 1 ? null : index + 1) },
          { label: "Group columns", onSelect: () => apply([{ kind: "groupColumns", sheet: sheet.name, groups: [{ columns: colsSpan(r), isCollapsed: false }] }]) },
          ...(sheet.colGroups?.length ? [{ kind: "submenu", label: "Groups", items: sheet.colGroups.map((g) => ({ label: `${g.collapsed ? "Expand" : "Collapse"} ${colToLetters(g.start)}–${colToLetters(g.end)}`, onSelect: () => apply([{ kind: "groupColumns", sheet: sheet.name, groups: [{ columns: `${colToLetters(g.start)}:${colToLetters(g.end)}`, isCollapsed: !g.collapsed }] }]) })).concat(sheet.colGroups.map((g) => ({ label: `Ungroup ${colToLetters(g.start)}–${colToLetters(g.end)}`, onSelect: () => apply([{ kind: "ungroupColumns", sheet: sheet.name, groups: [`${colToLetters(g.start)}:${colToLetters(g.end)}`] }]) }))) } as MenuItem] : []),
        ];
  };

  const tabMenu = (id: string): MenuItem[] => {
    const s = wb.sheets.find((x) => x.id === id);
    if (!s) return [];
    const i = wb.sheets.indexOf(s);
    if (!editable) return [];
    return [
      { label: "Ask Karli about this sheet", icon: <Sparkle size={14} />, onSelect: () => askKarli(`in sheet "${s.name}"`) },
      { kind: "separator" },
      { label: "Rename sheet", onSelect: () => setRenaming(s.id) },
      { label: "Duplicate", onSelect: () => apply([{ kind: "duplicateSheet", sheet: s.name }]) },
      { label: "Hide sheet", disabled: visibleSheets.length < 2, onSelect: () => { if (apply([{ kind: "setSheetSettings", sheet: s.name, settings: { isHidden: true } }]) && s.id === sheet.id) { const n = wbRef.current.sheets.find((x) => !x.hidden); if (n) switchSheet(n.id); } } },
      { kind: "separator" },
      { kind: "submenu", label: "Move sheet", items: [
        { label: "Move left", disabled: i === 0, onSelect: () => apply([{ kind: "moveSheets", sheets: [s.name], afterSheet: i >= 2 ? wb.sheets[i - 2]!.name : null }]) },
        { label: "Move right", disabled: i === wb.sheets.length - 1, onSelect: () => apply([{ kind: "moveSheets", sheets: [s.name], afterSheet: wb.sheets[i + 1]!.name }]) },
      ] },
      { kind: "separator" },
      { label: "Delete sheet", danger: true, disabled: wb.sheets.length < 2, onSelect: () => { if (window.confirm(`Delete "${s.name}"? Formulas that use it will show #REF!.`)) { if (apply([{ kind: "deleteSheet", sheet: s.name }]) && s.id === sheet.id) switchSheet((wbRef.current.sheets.find((x) => !x.hidden) ?? wbRef.current.sheets[0]!).id); } } },
    ];
  };

  const viewMenu = (): MenuItem[] => [
    {
      kind: "custom",
      render: () => (
        <div className="sh-zoom-row">
          <span>Zoom</span>
          <button type="button" className="sh-tool" aria-label="Zoom out" onClick={() => setZoom((z) => [...ZOOMS].reverse().find((x) => x < z - 0.001) ?? z)}>−</button>
          <span className="sh-zoom-value">{Math.round(zoom * 100)}%</span>
          <button type="button" className="sh-tool" aria-label="Zoom in" onClick={() => setZoom((z) => ZOOMS.find((x) => x > z + 0.001) ?? z)}>+</button>
        </div>
      ),
    },
    { kind: "submenu", label: "Zoom presets", items: ZOOMS.map((z) => ({ label: `${Math.round(z * 100)}%`, checked: Math.abs(z - zoom) < 0.001, onSelect: () => setZoom(z) })) },
    { kind: "separator" },
    { label: "Show formulas", shortcut: "⌃`", checked: showFormulas, onSelect: () => setShowFormulas((v) => !v) },
    ...(editable ? [{ label: "Show gridlines", checked: !sheet.gridlinesHidden, onSelect: () => apply([{ kind: "setSheetSettings", sheet: sheet.name, settings: { areGridlinesHidden: !sheet.gridlinesHidden } }]) } as MenuItem] : []),
    { kind: "separator" },
    { label: "Find", shortcut: "⌘F", icon: <MagnifyingGlass size={14} />, onSelect: () => setFind({ query: "", index: 0 }) },
    ...(editable ? [{ label: "Undo", shortcut: "⌘Z", onSelect: undo, disabled: !historyRef.current.length } as MenuItem, { label: "Redo", shortcut: "⇧⌘Z", onSelect: redo, disabled: !futureRef.current.length } as MenuItem] : []),
    { kind: "separator" },
    ...(editable
      ? [
          { label: "Insert chart", icon: <ChartBar size={14} />, onSelect: insertChart } as MenuItem,
          { label: sheet.filter ? "Remove filter" : "Create filter", icon: <Funnel size={14} />, checked: Boolean(sheet.filter), onSelect: toggleFilter } as MenuItem,
          { label: "Conditional formatting…", icon: <PaintBrushBroad size={14} />, checked: condPanelOpen, onSelect: () => setCondPanelOpen((v) => !v) } as MenuItem,
          { kind: "separator" } as MenuItem,
          { label: "Import CSV or Excel (.xlsx)…", onSelect: () => fileRef.current?.click() } as MenuItem,
        ]
      : []),
    { label: "Download this sheet as CSV", onSelect: downloadCsv },
    { label: "Download as Excel (.xlsx)", onSelect: () => void downloadXlsx() },
  ];

  const ddCellRec = ddPicker ? sheet.cells[cellKey(ddPicker.row, ddPicker.col)] : undefined;
  const ddDef = ddCellRec?.dd ? wb.dropdowns?.[ddCellRec.dd] : undefined;
  const wrapRect = scrollerRef.current?.getBoundingClientRect();
  const ddBox = ddPicker && wrapRect ? rectBoxes(layout, vp, { r1: ddPicker.row, c1: ddPicker.col, r2: ddPicker.row, c2: ddPicker.col })[0] : undefined;

  return (
    <div
      ref={studioRef}
      className="karli-sheets-studio"
      data-theme-dark={dark ? "true" : undefined}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDropping(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void importFile(f);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void importFile(f);
        }}
      />

      <StudioTitlePill
        icon={<Table size={16} weight="duotone" color="#1f9d55" />}
        title={artifact.title || "Spreadsheet"}
        meta={wb.sheets.length > 1 ? sheet.name : undefined}
        titleExpanded={menu?.kind === "view"}
        onTitleClick={(box) => setMenu((m) => (m?.kind === "view" ? null : { kind: "view", box }))}
        trailing={
          editable ? (
            <div className="sh-pill-actions">
              <PillButton label="Insert chart" onClick={insertChart}>
                <ChartBar size={15} />
              </PillButton>
              <PillButton label={sheet.filter ? "Remove filter" : "Create filter"} active={Boolean(sheet.filter)} onClick={toggleFilter}>
                <Funnel size={15} weight={sheet.filter ? "fill" : "regular"} />
              </PillButton>
              <PillButton
                label="Conditional formatting"
                active={condPanelOpen || Boolean(sheet.conditionalFormats?.length)}
                onClick={() => setCondPanelOpen((v) => !v)}
              >
                <PaintBrushBroad size={15} />
              </PillButton>
            </div>
          ) : undefined
        }
      />

      {/* Formula row */}
      <div className="sh-formula-row">
        <input
          className="sh-name-box"
          aria-label="Go to cell or range"
          value={nameDraft ?? (single ? addrToA1(active.row, active.col) : ranges.map(rectLabel).join(", "))}
          onFocus={(e) => {
            setNameDraft(e.currentTarget.value);
            requestAnimationFrame(() => e.currentTarget.select());
          }}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={() => setNameDraft(null)}
          data-invalid={nameDraft !== null && nameDraft.trim() !== "" && !parseRange(nameDraft.trim().replace(/^.*!/, "")) && !parseCell(nameDraft.trim()) && !wb.namedRanges?.some((n) => n.name.toLowerCase() === nameDraft.trim().toLowerCase()) ? "true" : undefined}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setNameDraft(null);
              focusGrid();
            }
            if (e.key !== "Enter") return;
            const t = (nameDraft ?? "").trim();
            const named = wb.namedRanges?.find((n) => n.name.toLowerCase() === t.toLowerCase());
            let target = named ? named.range : t;
            let sh = sheet;
            const bang = target.lastIndexOf("!");
            if (bang > 0) {
              const sn = target.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'");
              const found = wb.sheets.find((x) => x.name.toLowerCase() === sn.toLowerCase());
              if (found) sh = found;
              target = target.slice(bang + 1);
            }
            const r = parseRange(target.toUpperCase()) ?? (parseCell(target.toUpperCase()) ? (() => { const c = parseCell(target.toUpperCase())!; return { r1: c.row, c1: c.col, r2: c.row, c2: c.col }; })() : null);
            if (!r) return;
            if (sh.id !== sheet.id) switchSheet(sh.id);
            setNameDraft(null);
            setSel({ anchor: { row: r.r1, col: r.c1 }, focus: { row: r.r2, col: r.c2 }, extra: [] });
            requestAnimationFrame(() => scrollIntoView({ row: r.r1, col: r.c1 }));
            focusGrid();
          }}
        />
        <span className="sh-fx" aria-hidden>
          fx
        </span>
        <div className="sh-formula-wrap">
          <textarea
            ref={barRef}
            className="sh-formula-bar"
            rows={1}
            aria-label="Formula"
            spellCheck={false}
            readOnly={!editable || Boolean(activeRec?.cb)}
            data-mono={barText.startsWith("=") ? "true" : undefined}
            data-multiline={barText.includes("\n") && editing?.where === "bar" ? "true" : undefined}
            value={barText}
            onFocus={() => {
              if (!editable || editingRef.current) {
                if (editingRef.current) setEditing((e) => (e ? { ...e, where: "bar" } : e));
                return;
              }
              startEdit("edit", undefined, "bar");
            }}
            onChange={(e) => {
              if (!editingRef.current) startEdit("edit", e.target.value, "bar");
              else setEditText(e.target.value, e.target.selectionStart);
            }}
            onSelect={(e) => {
              const c = e.currentTarget.selectionStart;
              setEditing((ed) => (ed && ed.caret !== c ? { ...ed, caret: c } : ed));
            }}
            onKeyDown={onEditorKeyDown}
            onBlur={(e) => {
              const to = e.relatedTarget as HTMLElement | null;
              if (to && (to === editorRef.current || to.closest(".sh-ac"))) return;
              if (editingRef.current?.where === "bar" && !pointer.current) commitEdit(null);
            }}
          />
          {acList.length && editing?.where === "bar" ? <Autocomplete list={acList} index={acIndex} onPick={acceptAc} /> : null}
        </div>
        <div className="sh-view-tools">
          {find ? null : (
            <button type="button" className="sh-ghost-btn sh-icon-btn" title="Find (⌘F)" aria-label="Find" onClick={() => setFind({ query: "", index: 0 })}>
              <MagnifyingGlass size={16} />
            </button>
          )}
          <button type="button" className="sh-ghost-btn" aria-haspopup="menu" onClick={(e) => setMenu({ kind: "view", box: e.currentTarget.getBoundingClientRect() })} onDoubleClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
            <CaretDown size={10} weight="bold" />
          </button>
        </div>
      </div>

      {find ? (
        <div className="sh-find-bar" role="search">
          <MagnifyingGlass size={14} />
          <input
            autoFocus
            value={find.query}
            placeholder="Find in sheet"
            aria-label="Find in sheet"
            onChange={(e) => setFind({ query: e.target.value, index: 0 })}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setFind(null);
                focusGrid();
              } else if (e.key === "Enter" && findMatches.length) {
                const index = (find.index + (e.shiftKey ? -1 : 1) + findMatches.length) % findMatches.length;
                const m = findMatches[index]!;
                setFind({ ...find, index });
                select(m);
              }
            }}
          />
          <span className="sh-find-count">{find.query ? (findMatches.length ? `${(find.index % findMatches.length) + 1} of ${findMatches.length}` : "No matches") : ""}</span>
          <button type="button" className="sh-tool" aria-label="Previous match" onClick={() => { if (!findMatches.length) return; const index = (find.index - 1 + findMatches.length) % findMatches.length; setFind({ ...find, index }); select(findMatches[index]!); }}>
            <CaretLeft size={12} weight="bold" style={{ transform: "rotate(90deg)" }} />
          </button>
          <button type="button" className="sh-tool" aria-label="Next match" onClick={() => { if (!findMatches.length) return; const index = (find.index + 1) % findMatches.length; setFind({ ...find, index }); select(findMatches[index]!); }}>
            <CaretRight size={12} weight="bold" style={{ transform: "rotate(90deg)" }} />
          </button>
          <button type="button" className="sh-tool" aria-label="Close find" onClick={() => { setFind(null); focusGrid(); }}>
            <X size={13} />
          </button>
        </div>
      ) : null}

      {/* Grid */}
      <div className="sh-grid-wrap">
        <div
          ref={scrollerRef}
          className="sh-scroller"
          role="grid"
          aria-label={`${sheet.name} cells`}
          aria-rowcount={sheet.rowCount}
          aria-colcount={sheet.columnCount}
          aria-activedescendant="sh-active-cell"
          tabIndex={0}
          data-resizing={resize ? resize.axis : undefined}
          onKeyDown={onGridKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
        >
          <div className="sh-content-grid" style={{ width: contentW, height: contentH }}>
            <div className="sh-layer sh-layer-main">
              <CellLayer ctx={ctx} rows={rows} cols={cols} ox={GUTTER} oy={HEADER} />
              {overlays.main}
              {sheet.charts?.length ? (
                <div className="sh-charts-layer" style={{ left: GUTTER, top: HEADER }}>
                  <SheetChartsLayer
                    sheet={sheet}
                    si={si}
                    calc={calc}
                    zoom={zoom}
                    dark={dark}
                    editable={editable}
                    onUpdateChart={(chartId, patch: Partial<SheetChart>) =>
                      apply([{ kind: "setChart", sheet: sheet.name, chartId, chart: patch }])
                    }
                    onDeleteChart={(chartId) => apply([{ kind: "deleteChart", sheet: sheet.name, chartId }])}
                  />
                </div>
              ) : null}
            </div>
            {layout.frozenRows > 0 ? (
              <div className="sh-layer sh-layer-top" style={{ height: layout.frozenH, top: HEADER }}>
                <CellLayer ctx={ctx} rows={frozenRowsSpan} cols={cols} ox={GUTTER} oy={0} />
                {overlays.top}
                <div className="sh-frozen-line sh-frozen-line-h" style={{ top: layout.frozenH - 1 }} />
              </div>
            ) : null}
            {layout.frozenCols > 0 ? (
              <div className="sh-layer sh-layer-left" style={{ width: layout.frozenW, left: GUTTER }}>
                <CellLayer ctx={ctx} rows={rows} cols={frozenColsSpan} ox={0} oy={HEADER} />
                {overlays.left}
                <div className="sh-frozen-line sh-frozen-line-v" style={{ left: layout.frozenW - 1 }} />
              </div>
            ) : null}
            {layout.frozenRows > 0 && layout.frozenCols > 0 ? (
              <div className="sh-layer sh-layer-corner" style={{ width: layout.frozenW, height: layout.frozenH, top: HEADER, left: GUTTER }}>
                <CellLayer ctx={ctx} rows={frozenRowsSpan} cols={frozenColsSpan} ox={0} oy={0} />
                {overlays.corner}
              </div>
            ) : null}
            <div className="sh-layer sh-layer-colhead" style={{ height: HEADER }}>
              <ColumnHeaders layout={layout} from={cols[0]} to={cols[1]} origin={GUTTER} activeFrom={headerActive.cFrom} activeTo={headerActive.cTo} full={fullCol} hidden={() => false} />
              {layout.frozenCols > 0 ? (
                <div className="sh-colhead-frozen" style={{ width: layout.frozenW, left: GUTTER }}>
                  <ColumnHeaders layout={layout} from={0} to={layout.frozenCols - 1} origin={0} activeFrom={headerActive.cFrom} activeTo={headerActive.cTo} full={fullCol} hidden={() => false} />
                </div>
              ) : null}
            </div>
            <div className="sh-layer sh-layer-rowhead" style={{ width: GUTTER }}>
              <RowHeaders layout={layout} from={rows[0]} to={rows[1]} origin={HEADER} activeFrom={headerActive.rFrom} activeTo={headerActive.rTo} full={fullRow} hidden={() => false} />
              {layout.frozenRows > 0 ? (
                <div className="sh-rowhead-frozen" style={{ height: layout.frozenH, top: HEADER }}>
                  <RowHeaders layout={layout} from={0} to={layout.frozenRows - 1} origin={0} activeFrom={headerActive.rFrom} activeTo={headerActive.rTo} full={fullRow} hidden={() => false} />
                </div>
              ) : null}
            </div>
            <div className="sh-layer sh-corner" style={{ width: GUTTER, height: HEADER }} title="Select all" />
          </div>
        </div>

        {resize ? (
          <div
            className={resize.axis === "col" ? "sh-resize-guide sh-resize-guide-v" : "sh-resize-guide sh-resize-guide-h"}
            style={
              resize.axis === "col"
                ? { left: GUTTER + layout.colX[resize.index]! - (resize.index < layout.frozenCols ? 0 : vp.scrollLeft) + resize.size * zoom - 1 }
                : { top: HEADER + layout.rowY[resize.index]! - (resize.index < layout.frozenRows ? 0 : vp.scrollTop) + resize.size * zoom - 1 }
            }
          >
            <span className="sh-resize-tip">
              {Math.round(resize.size)} px
            </span>
          </div>
        ) : null}

        {acList.length && editing?.where === "cell" && activeBox ? (
          <div className="sh-ac-anchor" style={{ left: activeBox.left, top: activeBox.top + activeBox.height + 4 }}>
            <Autocomplete list={acList} index={acIndex} onPick={acceptAc} />
          </div>
        ) : null}

        {activeError && activeBox ? (
          <div
            className="sh-error-card"
            role="status"
            style={
              activeBox.left + activeBox.width + 300 < vp.width
                ? { left: activeBox.left + activeBox.width + 8, top: activeBox.top }
                : { left: Math.max(GUTTER + 8, activeBox.left), top: activeBox.top + activeBox.height + 8 }
            }
          >
            <div className="sh-error-title">
              <Warning size={14} weight="fill" />
              {ERROR_TITLES[activeError.error] ?? activeError.error}
              <button type="button" className="sh-tool sh-error-close" aria-label="Close" onClick={() => setErrorCardHidden(cellKey(active.row, active.col))}>
                <X size={11} />
              </button>
            </div>
            <p>{activeError.why ?? "This formula doesn't give a value."}</p>
            {editable ? (
              <button
                type="button"
                className="sh-ask-btn"
                onClick={() => onSendToKarli(`In the spreadsheet "${artifact.title}", sheet "${sheet.name}", fix the ${activeError.error} error in ${addrToA1(active.row, active.col)} (${activeRec?.f ?? ""}): ${activeError.why ?? ""}`)}
              >
                <KarliMark size={14} /> Ask Karli to fix
              </button>
            ) : null}
          </div>
        ) : null}

        {ddPicker && ddDef && ddBox && wrapRect ? (
          <DropdownPicker
            at={new DOMRect(wrapRect.left + ddBox.left, wrapRect.top + ddBox.top, ddBox.width, ddBox.height)}
            options={ddDef.options}
            several={Boolean(ddDef.allowsSeveral)}
            dark={dark}
            value={typeof calc.value(si, ddPicker.row, ddPicker.col) === "string" ? (calc.value(si, ddPicker.row, ddPicker.col) as string) : ""}
            onClose={() => {
              setDdPicker(null);
              focusGrid();
            }}
            onPick={(label) => apply([{ kind: "writeCells", sheet: sheet.name, topLeft: addrToA1(ddPicker.row, ddPicker.col), rows: [[label || null]] }])}
            onSaveOptions={(options) => apply([{ kind: "setDropdownOptions", sheet: sheet.name, dropdownId: ddDef.id, options }])}
          />
        ) : null}

        {dropping ? (
          <div className="sh-drop-overlay">
            <span>Release to import</span>
          </div>
        ) : null}

        {/* Floating foot */}
        <div className="sh-foot">
          {toast ? <div className="sh-toast" role="status">{toast}</div> : null}
          {done ? (
            <div className="sh-card sh-done-card" role="status">
              <KarliMark size={16} />
              <span className="sh-done-text">{done.summary}</span>
              {editable ? (
                <button
                  type="button"
                  className="sh-ghost-btn"
                  onClick={() => {
                    commit({ ...done.before, revision: wbRef.current.revision + 1 });
                    setMarks(null);
                    setDone(null);
                  }}
                >
                  <ArrowCounterClockwise size={14} /> Undo
                </button>
              ) : null}
              <button type="button" className="sh-tool" aria-label="Close" onClick={() => setDone(null)}>
                <X size={12} />
              </button>
            </div>
          ) : null}
          {isEmpty && editable && !editing ? (
            <div className="sh-card sh-ways-in" role="toolbar" aria-label="Ways in">
              <button type="button" className="sh-ghost-btn" onClick={() => onSendToKarli(`Fill the spreadsheet "${artifact.title}" with `)}>
                <KarliMark size={14} /> Ask Karli
              </button>
              <button type="button" className="sh-ghost-btn" onClick={() => fileRef.current?.click()}>
                Import CSV…
              </button>
            </div>
          ) : null}
          {!isEmpty && editable && !editing ? (
            <div className="sh-foot-row">
              {errors.length ? (
                <button
                  type="button"
                  className="sh-card sh-errors-pill"
                  onClick={() => onSendToKarli(`In the spreadsheet "${artifact.title}", sheet "${sheet.name}", fix these formula errors: ${errors.slice(0, 12).map((x) => `${addrToA1(x.row, x.col)} ${x.error}`).join(", ")}`)}
                >
                  <span className="sh-danger-dot" /> Fix {errors.length === 1 ? "1 error" : `${errors.length} errors`}
                </button>
              ) : null}
              <FormatTools
                active={activeRec?.s ?? {}}
                sample={activeValue}
                dark={dark}
                hasMerge={merges.some((m) => !(m.r2 < lastRange.r1 || m.r1 > lastRange.r2 || m.c2 < lastRange.c1 || m.c1 > lastRange.c2))}
                multiCell={!single}
                actions={actions}
              />
              <button type="button" className="sh-card sh-ask-karli" title="Ask Karli (⌘')" onClick={() => askKarli()}>
                <KarliMark size={16} />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Sheet bar */}
      <div className="sh-sheet-bar">
        {editable ? (
          <button type="button" className="sh-ghost-btn sh-icon-btn sh-add-sheet" title="Add sheet (⇧F11)" aria-label="Add sheet" onClick={addSheet}>
            <Plus size={15} />
          </button>
        ) : (
          <span className="sh-add-sheet" />
        )}
        <button type="button" className="sh-ghost-btn sh-all-sheets" aria-label="All sheets" aria-haspopup="menu" onClick={(e) => setMenu({ kind: "allSheets", box: e.currentTarget.getBoundingClientRect() })}>
          <ListBullets size={15} />
          <CaretDown size={9} weight="bold" />
        </button>
        <div className="sh-tabs" role="tablist" aria-label="Sheets">
          {visibleSheets.map((s) =>
            renaming === s.id ? (
              <input
                key={s.id}
                className="sh-tab sh-tab-rename"
                autoFocus
                defaultValue={s.name}
                aria-label="Sheet name"
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  setRenaming(null);
                  if (v && v !== s.name) apply([{ kind: "renameSheet", sheet: s.name, name: v }]);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") {
                    e.currentTarget.value = s.name;
                    e.currentTarget.blur();
                  }
                }}
              />
            ) : (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={s.id === sheet.id}
                className="sh-tab"
                onClick={() => s.id !== sheet.id && switchSheet(s.id)}
                onDoubleClick={() => editable && setRenaming(s.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (editable) setMenu({ kind: "tab", box: new DOMRect(e.clientX, e.clientY, 0, 0), sheetId: s.id });
                }}
              >
                {s.name}
              </button>
            ),
          )}
        </div>
        <div className="sh-bar-right">
          {hiddenRows.size > 0 ? (
            <button
              type="button"
              className="sh-ghost-btn sh-filter-status"
              title="Click to clear active filters"
              onClick={() => apply([{ kind: "clearFilter", sheet: sheet.name }])}
            >
              <Funnel size={12} weight="fill" />
              <span>{hiddenRows.size} filtered · Clear</span>
            </button>
          ) : null}
          {figures ? (
            <button type="button" className="sh-ghost-btn sh-figures" aria-haspopup="menu" onClick={(e) => setMenu({ kind: "figures", box: e.currentTarget.getBoundingClientRect() })}>
              {figures.hasNumbers || figure.startsWith("Count") ? `${figure}: ${figures.vals[figure]}` : `Count: ${figures.vals.Count}`}
              <CaretDown size={9} weight="bold" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Menus */}
      {menu?.kind === "cell" ? <Menu items={cellMenu()} at={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} ariaLabel="Cell menu" /> : null}
      {menu?.kind === "colHeader" ? <Menu items={headerMenu("col", menu.col)} at={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} /> : null}
      {menu?.kind === "rowHeader" ? <Menu items={headerMenu("row", menu.row)} at={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} /> : null}
      {menu?.kind === "tab" ? <Menu items={tabMenu(menu.sheetId)} at={{ x: menu.box.x, y: menu.box.y - 8 }} onClose={() => setMenu(null)} /> : null}
      {menu?.kind === "view" ? <Menu items={viewMenu()} at={menu.box} onClose={() => setMenu(null)} minWidth={260} /> : null}
      {menu?.kind === "allSheets" ? (
        <Menu
          items={wb.sheets.map((s) => ({
            label: s.name,
            checked: s.id === sheet.id,
            icon: s.hidden ? <EyeSlash size={14} /> : undefined,
            onSelect: () => {
              if (s.hidden && editable) apply([{ kind: "setSheetSettings", sheet: s.name, settings: { isHidden: false } }]);
              switchSheet(s.id);
            },
          }))}
          at={new DOMRect(menu.box.x, menu.box.y - 8, menu.box.width, 0)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "figures" && figures ? (
        <Menu
          items={FIGURES.map((f) => ({ label: f, checked: f === figure, shortcut: figures.vals[f], onSelect: () => setFigure(f) }))}
          at={new DOMRect(menu.box.x, menu.box.y - 8, menu.box.width, 0)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "tableSort" ? (
        <Menu
          items={[
            { label: "Sort A → Z", onSelect: () => sortTable(menu.tableId, menu.col, "ascending") },
            { label: "Sort Z → A", onSelect: () => sortTable(menu.tableId, menu.col, "descending") },
            { kind: "separator" },
            { label: "Remove table format", onSelect: () => apply([{ kind: "setCellTable", sheet: sheet.name, cellTableId: menu.tableId, cellTable: null }]) },
          ]}
          at={menu.box}
          onClose={() => setMenu(null)}
          minWidth={180}
        />
      ) : null}
      {menu?.kind === "colFilter" && sheet.filter ? (
        <SheetFilterPopover
          sheet={sheet}
          si={si}
          calc={calc}
          col={menu.col}
          at={menu.box}
          onSort={(dir) => {
            const fr = parseRange(sheet.filter!.range);
            if (fr && fr.r2 > fr.r1) {
              apply([
                {
                  kind: "sortCells",
                  sheet: sheet.name,
                  range: rectToA1({ r1: fr.r1 + 1, c1: fr.c1, r2: fr.r2, c2: fr.c2 }),
                  byColumn: colToLetters(menu.col),
                  direction: dir,
                },
              ]);
            }
          }}
          onApplyColumnFilter={updateColumnFilter}
          onClearAllFilters={() => apply([{ kind: "clearFilter", sheet: sheet.name }])}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {condPanelOpen ? (
        <SheetCondFormatPanel
          rules={sheet.conditionalFormats ?? []}
          defaultRange={rectToA1(lastRange)}
          editable={editable}
          onReplaceRules={(rules: ConditionalFormatRule[]) =>
            apply([{ kind: "replaceConditionalFormats", sheet: sheet.name, rules }])
          }
          onClose={() => setCondPanelOpen(false)}
        />
      ) : null}
      <div className="sh-sr-only" aria-live="polite">
        {`${addrToA1(active.row, active.col)}${activeValue !== null ? `, ${shownText(calc, si, active.row, active.col)}` : ", blank"}${activeRec?.f ? `, formula ${activeRec.f}` : ""}`}
      </div>
      <span id="sh-active-cell" hidden />
    </div>
  );
}

/* --------------------------------------------------------------- pieces */

function Autocomplete({ list, index, onPick }: { list: string[]; index: number; onPick: (name: string) => void }): React.ReactElement {
  return (
    <div className="sh-ac" role="listbox" aria-label="Functions">
      {list.map((name, i) => (
        <button
          key={name}
          type="button"
          role="option"
          aria-selected={i === index}
          tabIndex={-1}
          className="sh-ac-item"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onPick(name)}
        >
          <span className="sh-ac-name">{name}</span>
        </button>
      ))}
      <div className="sh-ac-hint">Tab to insert</div>
    </div>
  );
}

function DropdownPicker({
  at,
  options,
  several,
  dark,
  value,
  onClose,
  onPick,
  onSaveOptions,
}: {
  at: DOMRect;
  options: Array<{ optionId: string; label: string; color: SheetColor }>;
  several: boolean;
  dark: boolean;
  value: string;
  onClose: () => void;
  onPick: (label: string) => void;
  onSaveOptions: (options: Array<{ optionId?: string; label: string; color: SheetColor }>) => void;
}): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const [editing, setEditing] = React.useState<Array<{ optionId?: string; label: string; color: SheetColor }> | null>(null);
  const chosen = several ? value.split(",").map((s) => s.trim()).filter(Boolean) : value ? [value] : [];
  const shown = options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));
  const palette: SheetColor[] = (["gray", "blue", "green", "yellow", "orange", "red", "purple", "teal", "magenta"] as const).map((hue) => ({ kind: "standard", hue, shade: 100 }));
  const choose = (label: string) => {
    if (several) {
      const next = chosen.includes(label) ? chosen.filter((l) => l !== label) : [...chosen, label];
      onPick(next.join(", "));
    } else {
      onPick(chosen[0] === label ? "" : label);
      onClose();
    }
  };
  return (
    <Popover at={at} onClose={onClose} className="sh-dd-picker" width={248}>
      {editing ? (
        <div className="sh-dd-edit">
          <div className="sh-dd-edit-title">Options</div>
          {editing.map((o, i) => {
            const c = chipColors(o.color, dark);
            return (
              <div key={o.optionId ?? `new${i}`} className="sh-dd-edit-row">
                <button
                  type="button"
                  className="sh-dd-swatch"
                  title="Change colour"
                  style={{ background: c?.bg }}
                  onClick={() => {
                    const idx = palette.findIndex((p) => p.kind === "standard" && o.color.kind === "standard" && p.hue === o.color.hue);
                    const next = palette[(idx + 1) % palette.length]!;
                    setEditing(editing.map((x, j) => (j === i ? { ...x, color: next } : x)));
                  }}
                />
                <input value={o.label} aria-label="Option" onChange={(e) => setEditing(editing.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <button type="button" className="sh-tool" aria-label="Remove option" onClick={() => setEditing(editing.filter((_, j) => j !== i))}>
                  <X size={11} />
                </button>
              </div>
            );
          })}
          <button type="button" className="sh-ghost-btn" onClick={() => setEditing([...editing, { label: `Option ${editing.length + 1}`, color: palette[editing.length % palette.length]! }])}>
            <Plus size={12} /> Add option
          </button>
          <div className="sh-dd-edit-actions">
            <button type="button" className="sh-ghost-btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="sh-primary-btn"
              onClick={() => {
                const clean = editing.filter((o) => o.label.trim());
                if (clean.length) onSaveOptions(clean.map((o) => ({ ...o, label: o.label.trim() })));
                setEditing(null);
              }}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <input className="sh-dd-search" autoFocus placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) choose(shown[0].label); }} />
          <div className="sh-dd-list" role="listbox" aria-multiselectable={several || undefined}>
            {shown.map((o) => {
              const c = chipColors(o.color, dark);
              const on = chosen.includes(o.label);
              return (
                <button key={o.optionId} type="button" role="option" aria-selected={on} className="sh-dd-option" onClick={() => choose(o.label)}>
                  <span className="sh-chip" style={{ background: c?.bg, color: c?.fg }}>{o.label}</span>
                  {on ? <Check size={13} weight="bold" className="sh-dd-check" /> : null}
                </button>
              );
            })}
            {!shown.length ? <div className="sh-dd-empty">No matching option</div> : null}
          </div>
          <div className="sh-dd-foot">
            <button type="button" className="sh-ghost-btn" onClick={() => setEditing(options.map((o) => ({ ...o })))}>
              Edit options…
            </button>
          </div>
        </>
      )}
    </Popover>
  );
}

