import * as React from "react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ChartBar,
  ChartLine,
  FilePdf,
  FileCsv,
  Note,
  Paperclip,
  PencilSimple,
  Palette,
  SidebarSimple,
  Warning,
  X,
  Presentation,
} from "@phosphor-icons/react";
import {
  parseDashboard,
  blankDashboard,
  READY_LOOKS,
  type Dashboard,
  type DashCheck,
  type DashOp,
  type Loaded,
  type LookTweaks,
} from "@karli/dashboard";
import type { Artifact } from "@karli/protocol";
import { KarliMark } from "../../KarliMark";
import { PillButton, PillMenuItem, PillMenuLabel, StudioTitlePill } from "../StudioTitlePill";
import { useIsDark } from "../sheets/sheetColors";
import { buildDashSrcDoc, KARLI_LOOK, pageGround, tokensCss, type FrameInsets } from "./dashFrame";
import {
  applyTextEdits,
  change,
  datasetIdFor,
  describeChange,
  fileToSource,
  isOneWriter,
  loadAll,
  sheetResolverFrom,
  type FrameReport,
} from "./dashModel";
import { downloadCsv, PanelHeader, SourcesPanel, type Picked } from "./DataSources";

export interface DataStudioProps {
  artifact: Artifact;
  readOnly?: boolean;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  /** Every artifact the client knows, so a source can read one of the person's Sheets live. */
  artifactsById?: Record<string, Artifact>;
}

type FrameMsg = { __dash: 1; type: string; [k: string]: unknown };

const PANEL_MIN = 285;
const PANEL_MAX = 560;
const PANEL_KEY = "karli.data.sourcesWidth";

const SHAPES = [
  { id: "dashboard", label: "Dashboard", hint: "Figures and charts to check at a glance", Icon: ChartBar },
  { id: "analysis", label: "Visual analysis", hint: "A question answered step by step", Icon: ChartLine },
  { id: "scrolly", label: "Scrollyteller", hint: "A story told as you scroll", Icon: Note },
  { id: "short", label: "Visual short", hint: "A few frames that make one point", Icon: Presentation },
] as const;

const palettes = (dark: boolean): Array<{ id: LookTweaks["palette"]; label: string; swatch: string[] }> => [
  { id: null, label: "Default", swatch: KARLI_LOOK[dark ? "dark" : "light"].charts.slice(0, 4) },
  ...(["Clay", "Ocean", "Meadow"] as const).map((id) => ({ id, label: id, swatch: (READY_LOOKS[id][dark ? "dark" : "light"]?.charts ?? []).slice(0, 4) })),
];

function readWidth(): number {
  try {
    const n = Number(localStorage.getItem(PANEL_KEY));
    if (n >= PANEL_MIN && n <= PANEL_MAX) return n;
  } catch {
    /* storage off */
  }
  return 304;
}

const json = (v: unknown) => JSON.stringify(v);

/** What, in the stored dashboard, needs a fresh frame rather than a message. */
function frameKeyOf(d: Dashboard): string {
  return json([d.files, Object.keys(d.datasets).sort(), d.params, d.meta.lang ?? null]);
}

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 100) || "Dashboard";
}

/**
 * The Data studio: a dashboard page Karli writes, drawn in a sealed frame from the datasets
 * stored beside it, with Sources to see where every number comes from, a style panel, the
 * pencil for fixing words, and the page's own report handed back to Karli.
 */
export function DataStudio({ artifact, readOnly = false, onStateChange, onSendToKarli, artifactsById }: DataStudioProps): React.ReactElement {
  const dark = useIsDark();
  const theme = dark ? "dark" : "light";
  const editable = !readOnly;

  /* ------------------------------------------------------------- the document */
  const initial = React.useMemo(() => parseDashboard(artifact.uiState) ?? blankDashboard(artifact.title), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [dash, setDash] = React.useState<Dashboard>(initial);
  const dashRef = React.useRef(dash);
  dashRef.current = dash;
  const sentRef = React.useRef<string[]>([]);
  const lastRemoteRef = React.useRef(json(initial));
  const persistTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  const flushPersist = React.useCallback(() => {
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = null;
    const d = dashRef.current;
    const text = json(d);
    sentRef.current = [...sentRef.current.slice(-9), text];
    lastRemoteRef.current = text;
    onStateChange(artifact.id, { dashboard: d });
  }, [artifact.id, onStateChange]);

  React.useEffect(() => () => {
    if (persistTimer.current) flushPersist();
  }, [flushPersist]);

  const commit = React.useCallback(
    (next: Dashboard, now = false) => {
      dashRef.current = next;
      setDash(next);
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(flushPersist, now ? 0 : 350);
    },
    [flushPersist],
  );

  const apply = React.useCallback(
    (ops: DashOp[], now = false): boolean => {
      if (!editable) return false;
      const res = change(dashRef.current, ops);
      if (res.error !== undefined) {
        setToast(res.error);
        return false;
      }
      commit(res.dash, now);
      return true;
    },
    [commit, editable],
  );

  /* ------------------------------------------------------- Karli's changes */
  const [done, setDone] = React.useState<{ summary: string; paths: string[]; before: Dashboard; revision: number; moved: number } | null>(null);
  const reportRef = React.useRef<FrameReport | null>(null);
  const valuesBefore = React.useRef<{ revision: number; values: Record<string, string> } | null>(null);
  const editingRef = React.useRef(false);
  const pendingRemote = React.useRef<Dashboard | null>(null);

  const applyRemote = React.useCallback((incoming: Dashboard) => {
    const before = dashRef.current;
    dashRef.current = incoming;
    setDash(incoming);
    const kd = artifactRef.current.uiState?.karliDash as { revision?: number; at?: number; changed?: string[] } | undefined;
    if (kd && kd.revision === incoming.revision && typeof kd.at === "number" && Date.now() - kd.at < 60_000) {
      const paths = Array.isArray(kd.changed) ? kd.changed : [];
      if (reportRef.current) valuesBefore.current = { revision: incoming.revision, values: reportRef.current.values };
      setDone({ summary: describeChange(paths, incoming, 0), paths, before, revision: incoming.revision, moved: 0 });
    }
  }, []);
  const artifactRef = React.useRef(artifact);
  artifactRef.current = artifact;

  React.useEffect(() => {
    const incoming = parseDashboard(artifact.uiState);
    if (!incoming) return;
    const text = json(incoming);
    if (text === lastRemoteRef.current || sentRef.current.includes(text)) return;
    lastRemoteRef.current = text;
    if (editingRef.current) {
      pendingRemote.current = incoming;
      return;
    }
    applyRemote(incoming);
  }, [artifact.uiState, applyRemote]);

  React.useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 15_000);
    return () => clearTimeout(t);
  }, [done]);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  /* ------------------------------------------------------------- the data */
  const [refreshTick, setRefreshTick] = React.useState(0);
  const resolve = React.useMemo(() => sheetResolverFrom(artifactsById), [artifactsById]);
  const loaded = React.useMemo<Record<string, Loaded>>(() => loadAll(dash, resolve), [dash.datasets, dash.saved, resolve, refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheets = React.useMemo(
    () => Object.values(artifactsById ?? {}).filter((a) => a.id !== artifact.id && (a.uiState as Record<string, unknown> | undefined)?.workbook),
    [artifactsById, artifact.id],
  );

  /* ------------------------------------------------------------- the frame */
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const frameKey = frameKeyOf(dash);
  // The studio header and the message box float over the page; the page keeps clear of them.
  const studioRef = React.useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = studioRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setNarrow((entry?.contentRect.width ?? 1000) < 980));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const insetTop = narrow ? 100 : 56;
  const insets = React.useMemo<FrameInsets>(() => ({ top: insetTop, bottom: 120 }), [insetTop]);
  const insetsRef = React.useRef(insets);
  insetsRef.current = insets;
  const srcDoc = React.useMemo(() => buildDashSrcDoc(dashRef.current.look, theme, insetsRef.current), [frameKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const readyRef = React.useRef(false);
  const paramsRef = React.useRef<Record<string, unknown> | null>(null);
  const linkRef = React.useRef<string | null>(null);
  const [report, setReport] = React.useState<FrameReport | null>(null);

  const [sourcesOpen, setSourcesOpen] = React.useState(false);
  const [styleOpen, setStyleOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<Picked | null>(null);
  const [only, setOnly] = React.useState<string[] | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [dirty, setDirty] = React.useState(0);
  const [editables, setEditables] = React.useState(0);
  const [selection, setSelection] = React.useState<{ text: string; at?: string; x: number; y: number } | null>(null);
    const [exporting, setExporting] = React.useState(false);
  const [width, setWidth] = React.useState(readWidth);
  editingRef.current = editing;

  const post = React.useCallback((type: string, body: Record<string, unknown> = {}) => {
    frameRef.current?.contentWindow?.postMessage({ __dash: 1, type, ...body }, "*");
  }, []);

  const pendingRequests = React.useRef(new Map<string, (msg: FrameMsg) => void>());
  const ask = React.useCallback(
    (type: string, body: Record<string, unknown> = {}) =>
      new Promise<FrameMsg>((resolveMsg, reject) => {
        const requestId = `h${Math.random().toString(36).slice(2)}`;
        const t = setTimeout(() => {
          pendingRequests.current.delete(requestId);
          reject(new Error("The page didn’t answer."));
        }, 8000);
        pendingRequests.current.set(requestId, (m) => {
          clearTimeout(t);
          resolveMsg(m);
        });
        post(type, { requestId, ...body });
      }),
    [post],
  );

  const dataFor = React.useCallback((l: Record<string, Loaded>) => {
    const out: Record<string, Loaded & { refreshing: boolean; truncated: boolean }> = {};
    for (const [id, d] of Object.entries(l)) out[id] = { ...d, refreshing: false, truncated: !!d.truncated };
    return out;
  }, []);

  const marksOn = sourcesOpen;
  const sendInit = React.useCallback(() => {
    const d = dashRef.current;
    post("init", {
      revision: d.revision,
      datasetIds: Object.keys(d.datasets),
      defaults: d.params,
      params: paramsRef.current ?? d.params,
      data: dataFor(loadedRef.current),
      lang: d.meta.lang,
      ui: { marksOn: marksOnRef.current, editing: false, theme: themeRef.current },
      files: d.files,
      link: linkRef.current,
    });
  }, [post, dataFor]);
  const loadedRef = React.useRef(loaded);
  loadedRef.current = loaded;
  const marksOnRef = React.useRef(marksOn);
  marksOnRef.current = marksOn;
  const themeRef = React.useRef(theme);
  themeRef.current = theme;

  // A new page: forget the old report and wait for the frame to say it's ready.
  React.useEffect(() => {
    readyRef.current = false;
    setReport(null);
    setEditing(false);
    setDirty(0);
    setSelection(null);
  }, [srcDoc]);

  // The data changed (a new file, a Sheet edited, a saved row): hand it over without a reload.
  React.useEffect(() => {
    if (readyRef.current) post("data", { data: dataFor(loaded), datasetIds: Object.keys(dashRef.current.datasets), revision: dashRef.current.revision });
  }, [loaded, post, dataFor]);

  // A change that leaves the data alone (the look, saved filters) is still a new revision to report.
  React.useEffect(() => {
    if (readyRef.current) post("data", { data: {}, revision: dash.revision });
  }, [dash.revision, post]);

  React.useEffect(() => {
    if (readyRef.current) post("theme", { css: tokensCss(dash.look, insets), theme });
  }, [dash.look, theme, insets, post]);

  React.useEffect(() => {
    if (!readyRef.current) return;
    post("ui", { ui: { marksOn } });
    if (!marksOn) post("highlight", { target: null });
  }, [marksOn, post]);

  /* ------------------------------------------------------- the page's report */
  const checkTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCheck = React.useRef<string>(json((artifact.uiState as Record<string, unknown> | undefined)?.dashCheck ?? null));
  const persistCheck = React.useCallback(
    (r: FrameReport) => {
      if (!editable) return;
      const check: DashCheck = {
        at: new Date().toISOString(),
        revision: r.revision,
        status: r.status,
        page: r.page,
        marks: r.marks,
        sources: r.sources,
        shows: r.shows,
        width: r.width,
        filters: r.filters,
      } as DashCheck;
      const { at: _at, ...cmp } = check;
      const key = json(cmp);
      if (key === lastCheck.current) return;
      if (checkTimer.current) clearTimeout(checkTimer.current);
      checkTimer.current = setTimeout(() => {
        lastCheck.current = key;
        onStateChange(artifact.id, { dashCheck: check });
      }, 700);
    },
    [artifact.id, editable, onStateChange],
  );
  React.useEffect(() => () => {
    if (checkTimer.current) clearTimeout(checkTimer.current);
  }, []);

  /* ------------------------------------------------------------- messages */
  const onMessageRef = React.useRef<(m: FrameMsg) => void>(() => undefined);
  onMessageRef.current = (m: FrameMsg) => {
    switch (m.type) {
      case "ready":
        readyRef.current = true;
        // The frame was built with the insets of its first render; the studio may have resized since.
        post("theme", { css: tokensCss(dashRef.current.look, insetsRef.current), theme: themeRef.current });
        sendInit();
        break;
      case "report": {
        const r = m as unknown as FrameReport;
        reportRef.current = r;
        setReport(r);
        persistCheck(r);
        const vb = valuesBefore.current;
        if (vb && r.revision === vb.revision && r.status !== "still_loading") {
          valuesBefore.current = null;
          const keys = Object.keys(r.values).filter((k) => k in vb.values && vb.values[k] !== r.values[k]);
          if (keys.length) post("flash", { keys });
          setDone((d) => (d && d.revision === r.revision ? { ...d, moved: keys.length, summary: describeChange(d.paths, dashRef.current, keys.length) } : d));
        }
        break;
      }
      case "markClick": {
        const ids = (m.sources as string[]) ?? [];
        if (!ids.length) break;
        setSourcesOpen(true);
        setStyleOpen(false);
        if (ids.length > 1) {
          setOnly(ids);
          setPicked(null);
        } else {
          setOnly(null);
          setPicked({ id: ids[0]!, field: (m.field as string) ?? null, rowIndex: (m.rowIndex as number) ?? null, shown: m.shown as string });
        }
        post("highlight", { target: { source: ids[0], field: m.field ?? null, rowIndex: m.rowIndex ?? null, select: true, scroll: false } });
        break;
      }
      case "selection": {
        const text = String(m.text ?? "");
        const rect = m.rect as { x: number; y: number; w: number; h: number } | undefined;
        if (!text || !rect || editingRef.current) {
          setSelection(null);
          break;
        }
        setSelection({ text, at: m.at as string | undefined, x: rect.x + rect.w / 2, y: rect.y });
        break;
      }
      case "editables":
        setEditables(Number(m.count) || 0);
        break;
      case "editDirty":
        setDirty(Number(m.count) || 0);
        break;
      case "editKey":
        if (m.key === "save") void saveEdits();
        else if (m.key === "Escape") stopEditing();
        break;
      case "params":
        paramsRef.current = (m.params as Record<string, unknown>) ?? null;
        break;
      case "link":
        linkRef.current = (m.name as string | null) ?? null;
        break;
      case "refresh":
        setRefreshTick((n) => n + 1);
        break;
      case "save":
      case "remove": {
        const path = String(m.path ?? "");
        const id = String(m.id ?? "");
        const ok = editable
          ? apply(m.type === "save" ? [{ op: "update", path: `saved/${path}`, data: { [id]: m.row ?? {} } }] : [{ op: "update", path: `saved/${path}`, data: { [id]: { __delete__: true } } }])
          : false;
        post("result", { requestId: m.requestId, ok, message: ok ? undefined : editable ? "That wasn’t saved." : "This dashboard is view-only." });
        break;
      }
      case "snapshotResult":
      case "editResult": {
        const cb = pendingRequests.current.get(String(m.requestId));
        if (cb) {
          pendingRequests.current.delete(String(m.requestId));
          cb(m);
        }
        break;
      }
    }
  };

  React.useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const m = e.data as FrameMsg;
      if (!m || m.__dash !== 1 || typeof m.type !== "string") return;
      onMessageRef.current(m);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  /* ------------------------------------------------------------- the pencil */
  const html = dash.files["index.html"]?.text ?? "";
  const canPencil = editable && isOneWriter(html);

  const startEditing = () => {
    if (!canPencil) return;
    setEditing(true);
    setSelection(null);
    setSourcesOpen(false);
    post("ui", { ui: { editing: true } });
  };
  function stopEditing(force = false) {
    if (!editingRef.current) return;
    if (!force && dirtyRef.current > 0 && !window.confirm("Discard unsaved changes?")) return;
    post("ui", { ui: { editing: false, revert: true } });
    setEditing(false);
    setDirty(0);
  }
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;

  async function saveEdits() {
    if (!editingRef.current) return;
    if (dirtyRef.current === 0) {
      stopEditing(true);
      return;
    }
    try {
      const res = await ask("editCollect");
      const edits = (res.edits as Array<{ eid: number; html: string }>) ?? [];
      const current = dashRef.current.files["index.html"]?.text ?? "";
      const out = applyTextEdits(current, edits);
      post("ui", { ui: { editing: false } });
      setEditing(false);
      setDirty(0);
      if (out.applied > 0 && out.html !== current) apply([{ op: "set", path: "files/index.html", data: { text: out.html } }], true);
    } catch (e) {
      setToast((e as Error).message);
    }
  }

  React.useEffect(() => {
    if (!editing && pendingRemote.current) {
      const p = pendingRemote.current;
      pendingRemote.current = null;
      applyRemote(p);
    }
  }, [editing, applyRemote]);

  /* --------------------------------------------------------- side panel size */
  const dragRef = React.useRef<{ x: number; w: number } | null>(null);
  const onResizeDown = (e: React.PointerEvent) => {
    dragRef.current = { x: e.clientX, w: width };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onResizeMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setWidth(Math.max(PANEL_MIN, Math.min(PANEL_MAX, dragRef.current.w + e.clientX - dragRef.current.x)));
  };
  const onResizeUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      localStorage.setItem(PANEL_KEY, String(width));
    } catch {
      /* storage off */
    }
  };

  /* --------------------------------------------------------------- keys */
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "\\") {
        e.preventDefault();
        setSourcesOpen((o) => !o);
      } else if (mod && e.key.toLowerCase() === "s" && editingRef.current) {
        e.preventDefault();
        void saveEdits();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ------------------------------------------------------------- actions */
  const fileInput = React.useRef<HTMLInputElement>(null);
  const replacing = React.useRef<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const res = await fileToSource(file);
    if ("error" in res) {
      setToast(res.error);
      return;
    }
    const id = replacing.current;
    replacing.current = null;
    const at = new Date().toISOString();
    if (id && dashRef.current.datasets[id]) {
      if (apply([{ op: "update", path: `datasets/${id}`, data: { source: res.source, updated: { at, by: "you" } } }], true)) setToast(`Replaced with ${file.name}.`);
      return;
    }
    const title = file.name.replace(/\.[a-z0-9]+$/i, "");
    const nid = datasetIdFor(title, dashRef.current.datasets);
    if (apply([{ op: "set", path: `datasets/${nid}`, data: { title, source: res.source, updated: { at, by: "you" } } }], true)) {
      setToast(`Attached ${file.name} · ${res.rows.toLocaleString("en-US")} rows.`);
    }
  };

  const linkSheet = (sheet: Artifact) => {
    const nid = datasetIdFor(sheet.title, dashRef.current.datasets);
    if (apply([{ op: "set", path: `datasets/${nid}`, data: { title: sheet.title, source: { kind: "sheet", artifactId: sheet.id } } }], true)) setToast(`Linked “${sheet.title}”.`);
  };

  const removeSource = (id: string) => {
    const title = dashRef.current.datasets[id]?.title ?? id;
    if (!window.confirm(`Remove “${title}”? Anything on the page that reads it will show an error.`)) return;
    if (apply([{ op: "delete", path: `datasets/${id}` }], true)) setPicked(null);
  };

  const setTweak = (patch: Partial<Record<keyof LookTweaks, unknown>>) => {
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) data[k] = v === null || v === undefined ? { __delete__: true } : v;
    apply([{ op: "update", path: "dash/look", data: { tweaks: data } }]);
  };
  const tweaks = dash.look?.tweaks ?? {};

  const refresh = () => {
    setRefreshTick((n) => n + 1);
    setToast("Refreshed.");
  };

  const exportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    setToast("Making the PDF…");
    try {
      const snap = await ask("snapshot");
      if (typeof snap.html !== "string" || !snap.html) throw new Error(String(snap.error ?? "The page couldn’t be printed."));
      const when = new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      const footer = `<div style="padding:12px var(--dash-gutter) 20px;color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)">Data as of ${when}</div>`;
      const htmlOut = snap.html.replace(/<\/body>/i, `${footer}</body>`).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, "");
      const bridge = window.karliDesktop?.exportPdf;
      if (!bridge) {
        setToast("PDF export needs the desktop app.");
        return;
      }
      const res = await bridge({ html: htmlOut, fileName: safeName(dashRef.current.meta.title || artifact.title) });
      setToast(res.status === "saved" ? "PDF saved." : res.status === "error" ? `Couldn’t make the PDF: ${res.message}` : null);
    } catch (e) {
      setToast(`Couldn’t make the PDF: ${(e as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  const askKarli = (text?: string) => onSendToKarli(text ?? `About the dashboard “${dash.meta.title || artifact.title}”: `);

  /* ------------------------------------------------------------- notices */
  const failedSources = report ? Object.entries(report.sources).filter(([, s]) => s.status === "error" || s.status === "missing") : [];
  const pageProblems = report?.page ?? [];
  const markProblems = report?.marks ?? [];
  const isEmpty = !html.trim();

  const changedIds = React.useMemo(() => new Set((done?.paths ?? []).filter((p) => p.startsWith("datasets/")).map((p) => p.slice(9))), [done]);

  /* ------------------------------------------------------------------ view */
  return (
    <div
      ref={studioRef}
      className="dd-studio"
      data-theme={theme}
      style={{ ["--dd-ground" as string]: pageGround(dash.look, dark), ["--dd-top" as string]: `${insetTop}px` }}
    >
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.tsv,.json,.txt,text/csv,application/json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <StudioTitlePill
        icon={<ChartBar size={16} weight="duotone" color="#0e9f84" />}
        title={dash.meta.title || artifact.title || "Dashboard"}
        disabled={isEmpty}
        leading={
          <PillButton
            label="Sources"
            title="Sources (⌘\)"
            active={sourcesOpen}
            disabled={isEmpty && Object.keys(dash.datasets).length === 0}
            onClick={() => {
              setSourcesOpen((o) => !o);
              setOnly(null);
              if (editing) stopEditing();
            }}
          >
            <SidebarSimple size={16} />
          </PillButton>
        }
        menu={(close) => (
          <>
            <PillMenuItem
              icon={<ArrowClockwise size={15} />}
              onSelect={() => {
                close();
                refresh();
              }}
            >
              Refresh the data
            </PillMenuItem>
            <PillMenuItem
              icon={<FilePdf size={15} />}
              disabled={exporting}
              onSelect={() => {
                close();
                void exportPdf();
              }}
            >
              Download PDF
            </PillMenuItem>
            {Object.keys(dash.datasets).length ? <PillMenuLabel>Data as CSV</PillMenuLabel> : null}
            {Object.entries(dash.datasets).map(([id, ds]) => {
              const l = loaded[id];
              const ok = l?.status === "ok" && Array.isArray(l.data) && l.columns.length > 0;
              return (
                <PillMenuItem
                  key={id}
                  icon={<FileCsv size={15} />}
                  disabled={!ok}
                  onSelect={() => {
                    close();
                    if (ok) downloadCsv(ds.title, l.columns, l.data as Array<Record<string, unknown>>);
                  }}
                >
                  {ds.title}
                </PillMenuItem>
              );
            })}
          </>
        )}
        trailing={
          isEmpty ? undefined : (
            <>
              <PillButton label="Style" active={styleOpen} onClick={() => setStyleOpen((o) => !o)}>
                <Palette size={16} />
              </PillButton>
              {editable ? (
                <PillButton
                  label="Edit text"
                  title={canPencil ? (editing ? "Stop editing" : "Fix the words on the page") : "Karli can make this page editable: ask for it"}
                  active={editing}
                  disabled={!canPencil && !editing}
                  onClick={() => (editing ? stopEditing() : startEditing())}
                >
                  <PencilSimple size={16} />
                </PillButton>
              ) : null}
            </>
          )
        }
      />

      <div className="dd-body">
        {sourcesOpen ? (
          <aside className="dd-panel dd-panel-left" style={{ width }}>
            <PanelHeader title="Sources" onClose={() => setSourcesOpen(false)} />
            <div className="dd-panel-scroll">
              <SourcesPanel
                dash={dash}
                loaded={loaded}
                report={report}
                readOnly={!editable}
                open={picked}
                only={only}
                changedIds={changedIds}
                sheets={sheets}
                onOpen={(p) => {
                  setPicked(p);
                  post("highlight", { target: p ? { source: p.id, field: p.field ?? null, rowIndex: p.rowIndex ?? null, select: true } : null });
                }}
                onClearOnly={() => setOnly(null)}
                onClose={() => setSourcesOpen(false)}
                onHover={(t) => post("highlight", { target: t ?? (picked ? { source: picked.id, field: picked.field ?? null, rowIndex: picked.rowIndex ?? null, select: true, scroll: false } : null) })}
                onAttach={() => {
                  replacing.current = null;
                  fileInput.current?.click();
                }}
                onLinkSheet={linkSheet}
                onReplace={(id) => {
                  replacing.current = id;
                  fileInput.current?.click();
                }}
                onDelete={removeSource}
                onAsk={(t) => askKarli(t)}
              />
            </div>
            <div className="dd-resize" role="separator" aria-orientation="vertical" onPointerDown={onResizeDown} onPointerMove={onResizeMove} onPointerUp={onResizeUp} />
          </aside>
        ) : null}

        <main className="dd-stage" ref={stageRef}>
          {isEmpty ? (
            <EmptyState
              title={dash.meta.title || artifact.title}
              editable={editable}
              datasets={Object.values(dash.datasets).map((d) => d.title)}
              onAttach={() => {
                replacing.current = null;
                fileInput.current?.click();
              }}
              sheets={sheets}
              onLinkSheet={linkSheet}
              onBuild={(shape, prompt) => {
                const names = Object.values(dashRef.current.datasets).map((d) => `“${d.title}”`);
                onSendToKarli(
                  `Build the data artifact “${dash.meta.title || artifact.title}” as a ${shape.toLowerCase()}${prompt ? `: ${prompt}` : "."}${names.length ? ` Use the attached data: ${names.join(", ")}.` : ""}`,
                );
              }}
            />
          ) : (
            <>
              {failedSources.length || pageProblems.length || (markProblems.length && editable) ? (
                <div className="dd-notices">
                  {failedSources.length ? (
                    <div className="dd-notice" data-tone="warn">
                      <Warning size={15} weight="fill" />
                      <span>{failedSources.length === 1 ? "Some data didn’t load." : `${failedSources.length} sources didn’t load.`}</span>
                      <button
                        type="button"
                        className="dd-link"
                        onClick={() => {
                          setSourcesOpen(true);
                          setPicked(failedSources.length === 1 ? { id: failedSources[0]![0] } : null);
                          setOnly(failedSources.length > 1 ? failedSources.map(([id]) => id) : null);
                        }}
                      >
                        Show
                      </button>
                    </div>
                  ) : null}
                  {pageProblems.length ? (
                    <div className="dd-notice" data-tone="bad">
                      <Warning size={15} weight="fill" />
                      <span>Something on this page stopped working.</span>
                      {editable ? (
                        <button
                          type="button"
                          className="dd-link"
                          onClick={() =>
                            askKarli(
                              `The dashboard “${dash.meta.title || artifact.title}” has errors. Read its check with karli_data_read and fix them: ${pageProblems
                                .slice(0, 5)
                                .map((p) => `${p.problem}${p.where ? ` (${p.where})` : ""}`)
                                .join("; ")}`,
                            )
                          }
                        >
                          Ask Karli to fix
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {!pageProblems.length && markProblems.length && editable ? (
                    <div className="dd-notice">
                      <Warning size={15} />
                      <span>{markProblems.length === 1 ? "A figure doesn’t match its source." : `${markProblems.length} figures don’t match their sources.`}</span>
                      <button
                        type="button"
                        className="dd-link"
                        onClick={() =>
                          askKarli(
                            `On the dashboard “${dash.meta.title || artifact.title}”, some figures don’t match their sources. Read its check with karli_data_read and fix them: ${markProblems
                              .slice(0, 5)
                              .map((p) => p.problem)
                              .join("; ")}`,
                          )
                        }
                      >
                        Ask Karli
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="dd-frame-wrap">
                <iframe
                  ref={frameRef}
                  className="dd-frame"
                  title={dash.meta.title || artifact.title}
                  sandbox="allow-scripts"
                  srcDoc={srcDoc}
                />
              </div>
              {selection && !editing ? (
                <div className="dd-selection" style={{ left: selection.x + (frameRef.current?.offsetLeft ?? 0), top: Math.max(8, selection.y + (frameRef.current?.offsetTop ?? 0) - 40) }}>
                  <button
                    type="button"
                    className="dd-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const s = selection;
                      setSelection(null);
                      askKarli(`On the dashboard “${dash.meta.title || artifact.title}”${s.at ? `, in ${s.at}` : ""}, about “${s.text}”: `);
                    }}
                  >
                    <KarliMark size={13} /> Ask Karli
                  </button>
                </div>
              ) : null}
            </>
          )}

          <div className="dd-foot">
            {toast ? (
              <div className="dd-toast" role="status">
                {toast}
              </div>
            ) : null}
            {editing ? (
              <div className="dd-card dd-pencil-bar" role="toolbar" aria-label="Editing text">
                <PencilSimple size={15} />
                <span>{dirty ? `${dirty} change${dirty === 1 ? "" : "s"}` : editables ? "Click any text to change it" : "Nothing on this page can be edited"}</span>
                <button type="button" className="dd-btn dd-btn-ghost" onClick={() => stopEditing()}>
                  Cancel
                </button>
                <button type="button" className="dd-btn dd-btn-primary" disabled={!dirty} onClick={() => void saveEdits()}>
                  {dirty ? `Save ${dirty} change${dirty === 1 ? "" : "s"}` : "Save"}
                </button>
              </div>
            ) : null}
            {done && !editing ? (
              <div className="dd-card dd-done" role="status">
                <KarliMark size={16} />
                <span className="dd-done-text">{done.summary}</span>
                {editable ? (
                  <button
                    type="button"
                    className="dd-btn dd-btn-ghost"
                    onClick={() => {
                      commit({ ...done.before, revision: dashRef.current.revision + 1 }, true);
                      setDone(null);
                    }}
                  >
                    <ArrowCounterClockwise size={14} /> Undo
                  </button>
                ) : null}
                <button type="button" className="dd-icon-btn" aria-label="Close" onClick={() => setDone(null)}>
                  <X size={12} />
                </button>
              </div>
            ) : null}
          </div>
        </main>

        {styleOpen && !isEmpty ? (
          <aside className="dd-panel dd-panel-right">
            <PanelHeader title="Style" onClose={() => setStyleOpen(false)} />
            <div className="dd-panel-scroll dd-style">
              <StyleField label="Chart colors">
                <div className="dd-swatches">
                  {palettes(dark).map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="dd-swatch"
                      data-on={(tweaks.palette ?? null) === p.id || undefined}
                      disabled={!editable}
                      onClick={() => setTweak({ palette: p.id })}
                      title={p.label}
                    >
                      <span className="dd-swatch-dots">
                        {p.swatch.map((c) => (
                          <i key={c} style={{ background: c }} />
                        ))}
                      </span>
                      {p.label}
                    </button>
                  ))}
                </div>
              </StyleField>
              <StyleField label="Page color">
                <Choice value={tweaks.page ?? null} options={[[null, "Default"], ["white", "White"]]} disabled={!editable} onPick={(v) => setTweak({ page: v })} />
              </StyleField>
              <StyleField label="Font">
                <Choice value={tweaks.font ?? null} options={[[null, "Default"], ["serif", "Serif"], ["mono", "Mono"]]} disabled={!editable} onPick={(v) => setTweak({ font: v })} />
              </StyleField>
              <StyleField label="Corners">
                <div className="dd-corners">
                  <input
                    type="range"
                    min={0}
                    max={32}
                    step={1}
                    disabled={!editable}
                    value={typeof tweaks.corners === "number" ? tweaks.corners : 10}
                    onChange={(e) => setTweak({ corners: Number(e.target.value) })}
                  />
                  <span className="dd-corners-value">{typeof tweaks.corners === "number" ? `${tweaks.corners}px` : "Default"}</span>
                </div>
              </StyleField>
              <StyleField label="Text size">
                <Choice value={tweaks.size ?? null} options={[["smaller", "Smaller"], [null, "Default"], ["larger", "Larger"]]} disabled={!editable} onPick={(v) => setTweak({ size: v })} />
              </StyleField>
              {editable && Object.keys(tweaks).length ? (
                <button type="button" className="dd-btn dd-btn-ghost" onClick={() => apply([{ op: "update", path: "dash/look", data: { tweaks: { __delete__: true } } }])}>
                  <ArrowCounterClockwise size={14} /> Reset all
                </button>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function StyleField({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div className="dd-field">
      <p className="dd-field-label">{label}</p>
      {children}
    </div>
  );
}

function Choice<T extends string | null>({ value, options, disabled, onPick }: { value: T | null; options: Array<[T | null, string]>; disabled?: boolean; onPick: (v: T | null) => void }): React.ReactElement {
  return (
    <div className="dd-seg dd-seg-wide" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={label} type="button" role="radio" aria-checked={value === v} data-on={value === v || undefined} disabled={disabled} onClick={() => onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function EmptyState({
  title,
  editable,
  datasets,
  sheets,
  onAttach,
  onLinkSheet,
  onBuild,
}: {
  title: string;
  editable: boolean;
  datasets: string[];
  sheets: Artifact[];
  onAttach: () => void;
  onLinkSheet: (s: Artifact) => void;
  onBuild: (shape: string, prompt: string) => void;
}): React.ReactElement {
  const [shape, setShape] = React.useState<string>(SHAPES[0].label);
  const [prompt, setPrompt] = React.useState("");
  const [sheetMenu, setSheetMenu] = React.useState(false);
  if (!editable) {
    return (
      <div className="dd-empty">
        <p className="dd-empty-title">{title}</p>
        <p className="dd-empty-sub">Nothing here yet.</p>
      </div>
    );
  }
  return (
    <div className="dd-empty">
      <p className="dd-empty-title">What should it show?</p>
      <div className="dd-shapes" role="radiogroup" aria-label="Form">
        {SHAPES.map(({ id, label, hint, Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={shape === label} className="dd-shape" data-on={shape === label || undefined} onClick={() => setShape(label)}>
            <Icon size={20} />
            <span className="dd-shape-label">{label}</span>
            <span className="dd-shape-hint">{hint}</span>
          </button>
        ))}
      </div>
      <textarea
        className="dd-prompt"
        rows={3}
        placeholder="Say what it should answer, e.g. “How are monthly sales doing against target, by region?”"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onBuild(shape, prompt.trim());
        }}
      />
      {datasets.length ? (
        <p className="dd-empty-data">
          <Paperclip size={13} /> {datasets.join(", ")}
        </p>
      ) : null}
      <div className="dd-empty-actions">
        <button type="button" className="dd-btn dd-btn-ghost" onClick={onAttach}>
          <Paperclip size={14} /> Attach data
        </button>
        {sheets.length ? (
          <div className="dd-add-sheet">
            <button type="button" className="dd-btn dd-btn-ghost" onClick={() => setSheetMenu((o) => !o)}>
              Link a Sheet
            </button>
            {sheetMenu ? (
              <div className="dd-sheet-menu" role="menu">
                {sheets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSheetMenu(false);
                      onLinkSheet(s);
                    }}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <span className="dd-grow" />
        <button type="button" className="dd-btn dd-btn-primary" onClick={() => onBuild(shape, prompt.trim())}>
          <KarliMark size={14} /> Ask Karli to build it
        </button>
      </div>
    </div>
  );
}
