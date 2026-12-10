import * as React from "react";
import type { Artifact, ArtifactComment } from "@karli/protocol";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import {
  EditorContent,
  generateHTML,
  generateJSON,
  useEditor,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  ArrowDown,
  ArrowElbowDownLeft,
  ArrowUp,
  Article,
  CalendarBlank,
  CaretLeft,
  CheckSquare,
  CodeBlock,
  Lightbulb,
  ListBullets,
  ListChecks,
  ListNumbers,
  PenNib,
  Quotes,
  Table as TableIcon,
  TextHFour,
  TextHOne,
  TextHThree,
  TextHTwo,
  TextT,
  TreeStructure,
  ArrowsLeftRight,
  CaretDown,
  ChatCircle,
  Check,
  Code,
  DotsThree,
  FileText,
  HighlighterCircle,
  LinkSimple,
  MagnifyingGlass,
  Minus,
  Plus,
  SidebarSimple,
  TextAa,
  TextB,
  TextItalic,
  TextStrikethrough,
  TextUnderline,
  X,
} from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark.js";
import {
  CommentAnchor,
  DEFAULT_DOC_SETTINGS,
  DOC_FONT_OPTIONS,
  DOC_TEMPLATES,
  DOC_ZOOM_STEPS,
  FindReplace,
  countWords,
  filterSlashItems,
  findPluginKey,
  fontKind,
  fontStack,
  htmlToPlainText,
  readDocSettings,
  SelectionHold,
  SLASH_ITEMS,
  templateHtml,
  type DocFontId,
  type DocSettings,
  type SlashItem,
} from "./docsExtensions.js";

interface DocTabData {
  id: string;
  name: string;
  title: string;
  html: string;
}

/** Shell wiring for Claude-style text comments and the inline Ask Karli card. */
export interface DocsStudioShell {
  currentUserName: string;
  readOnly: boolean;
  comments: ArtifactComment[];
  isKarliWorking: boolean;
  chatOpen: boolean;
  createComment: (input: {
    quote: string;
    body: string;
    tabId: string;
    sendToKarli: boolean;
  }) => Promise<ArtifactComment | null>;
  replyToComment: (comment: ArtifactComment, body: string, sendToKarli: boolean) => Promise<void>;
  resolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  sendCommentToKarli: (comment: ArtifactComment) => void;
  /** Sends a prompt straight to Karli (no composer round-trip). */
  askKarli: (prompt: string) => void;
  openChat: () => void;
}

export interface TiptapDocsStudioProps {
  artifact: Artifact;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  onAddComment?: (quote: string, body: string) => Promise<void>;
  onTextSelect?: (selectedText: string) => void;
  shell?: DocsStudioShell;
}

function readDocTabs(artifact: Artifact): { tabs: DocTabData[]; activeTabId: string } {
  const rawTabs = artifact.uiState?.docTabs;
  if (Array.isArray(rawTabs) && rawTabs.length > 0) {
    const tabs = (rawTabs as Partial<DocTabData>[]).map((t, i) => ({
      id: typeof t.id === "string" && t.id ? t.id : `tab-${i + 1}`,
      name: typeof t.name === "string" && t.name ? t.name : `Tab ${i + 1}`,
      title: typeof t.title === "string" ? t.title : "",
      html: typeof t.html === "string" ? t.html : "",
    }));
    const activeTabId =
      typeof artifact.uiState?.activeDocTabId === "string" &&
      tabs.some((t) => t.id === artifact.uiState.activeDocTabId)
        ? (artifact.uiState.activeDocTabId as string)
        : tabs[0]!.id;
    return { tabs, activeTabId };
  }
  const initialTitle = artifact.title === "Untitled" || artifact.title === "Untitled document" ? "" : artifact.title;
  return {
    tabs: [{ id: "tab-1", name: "Tab 1", title: initialTitle, html: "" }],
    activeTabId: "tab-1",
  };
}

function parseInert(html: string): HTMLElement | null {
  if (typeof DOMParser === "undefined") return null;
  // DOMParser documents are inert: scripts never run and images never load.
  return new DOMParser().parseFromString(html, "text/html").body;
}

export function serializeHtmlToMarkdown(title: string, html: string): string {
  const root = parseInert(html);
  if (!root) return title ? `# ${title}\n\n${html}` : html;

  const walkInline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (!(node instanceof HTMLElement)) return "";
    const children = Array.from(node.childNodes).map(walkInline).join("");
    const tag = node.tagName.toLowerCase();
    if (tag === "strong" || tag === "b") return `**${children}**`;
    if (tag === "em" || tag === "i") return `*${children}*`;
    if (tag === "s" || tag === "del") return `~~${children}~~`;
    if (tag === "code") return `\`${children}\``;
    if (tag === "a") return `[${children}](${node.getAttribute("href") ?? ""})`;
    if (tag === "br") return "\n";
    return children;
  };

  const blocks: string[] = [];
  if (title.trim()) blocks.push(`# ${title.trim()}`);

  for (const child of Array.from(root.children)) {
    const tag = child.tagName.toLowerCase();
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) blocks.push(`${"#".repeat(Number(heading[1]))} ${walkInline(child).trim()}`);
    else if (tag === "blockquote") {
      const lines = walkInline(child).trim().split("\n");
      blocks.push(lines.map((l) => `> ${l}`).join("\n"));
    } else if (tag === "pre") {
      blocks.push(`\`\`\`\n${child.textContent ?? ""}\n\`\`\``);
    } else if (tag === "ul") {
      const isTask = child.getAttribute("data-type") === "taskList";
      const items = Array.from(child.children).map((li) => {
        if (isTask) {
          const checked = li.getAttribute("data-checked") === "true";
          return `- [${checked ? "x" : " "}] ${walkInline(li).trim()}`;
        }
        return `- ${walkInline(li).trim()}`;
      });
      blocks.push(items.join("\n"));
    } else if (tag === "ol") {
      const items = Array.from(child.children).map(
        (li, idx) => `${idx + 1}. ${walkInline(li).trim()}`,
      );
      blocks.push(items.join("\n"));
    } else if (tag === "table") {
      const rows = Array.from(child.querySelectorAll("tr")).map((tr) =>
        Array.from(tr.children).map((cell) => walkInline(cell).trim().replace(/\|/g, "\\|")),
      );
      if (rows.length > 0) {
        const header = `| ${rows[0]!.join(" | ")} |`;
        const sep = `| ${rows[0]!.map(() => "---").join(" | ")} |`;
        const rest = rows.slice(1).map((r) => `| ${r.join(" | ")} |`);
        blocks.push([header, sep, ...rest].join("\n"));
      }
    } else if (tag === "hr") {
      blocks.push("---");
    } else {
      const text = walkInline(child).trim();
      if (text) blocks.push(text);
    }
  }

  return blocks.join("\n\n");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SAFE_ID = /^[\w-]+$/;
const ASK_LIMIT = 4000;
const MEASURE_DEFAULT = 672;
const MEASURE_WIDE = 900;
const EDGE = 52;
const MARGIN_LANE = 288;
const RAIL_MIN = 224;
const RAIL_MAX = 480;
const KARLI_CLAY = "#d97757";

function readLocalNumber(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable; these are per-viewer conveniences only.
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function isKarliAuthor(name: string): boolean {
  return /^karli\b/i.test(name.trim());
}

type FloatingPos = { top: number; left: number };
type OpenMenu = "doc" | "font" | null;

interface SlashState extends FloatingPos {
  /** Top of the caret line, used to flip the menu above when there is no room below. */
  caretTop: number;
  query: string;
  from: number;
  to: number;
  index: number;
}

interface AskCardState extends FloatingPos {
  from: number;
  to: number;
  quote: string;
}

interface CommentDraftState {
  from: number;
  to: number;
  quote: string;
  top: number;
}

interface ToastState {
  id: number;
  text: string;
  busy?: boolean;
  undoTabs?: DocTabData[];
}

/**
 * Karli Docs, modeled on Claude's Docs artifact: chrome-less white page with floating pills,
 * 672px serif-headed column, selection bubble (Ask Karli · Comment · formatting), "/" insert
 * menu, inline Ask Karli card, yellow comment anchors with margin cards, find & replace,
 * tabs rail, document-wide fonts and width, zoom, and export.
 */
export function TiptapDocsStudio({
  artifact,
  onStateChange,
  onSendToKarli,
  onAddComment,
  onTextSelect,
  shell,
}: TiptapDocsStudioProps): React.ReactElement {
  const readOnly = shell?.readOnly ?? false;
  const initial = React.useMemo(() => readDocTabs(artifact), [artifact.id]);
  const [tabs, setTabs] = React.useState<DocTabData[]>(initial.tabs);
  const [activeTabId, setActiveTabId] = React.useState<string>(initial.activeTabId);
  const [settings, setSettings] = React.useState<DocSettings>(() =>
    readDocSettings(artifact.uiState?.docSettings),
  );
  const [mode, setMode] = React.useState<"editing" | "viewing">(readOnly ? "viewing" : "editing");
  const [zoom, setZoom] = React.useState(() => readLocalNumber("karli.docs.zoom", 1));
  const [railOpen, setRailOpen] = React.useState(() => readLocalNumber("karli.docs.rail", 0) === 1);
  const [railWidth, setRailWidth] = React.useState(() =>
    Math.min(RAIL_MAX, Math.max(RAIL_MIN, readLocalNumber("karli.docs.railWidth", 256))),
  );
  const [openMenu, setOpenMenu] = React.useState<OpenMenu>(null);
  const [exportScope, setExportScope] = React.useState<"tab" | "all">("tab");
  const [saveStatus, setSaveStatus] = React.useState<"saved" | "saving">("saved");
  const [copied, setCopied] = React.useState(false);
  const [stageWidth, setStageWidth] = React.useState(1200);
  const [renamingTabId, setRenamingTabId] = React.useState<string | null>(null);
  const [tabMenuId, setTabMenuId] = React.useState<string | null>(null);

  // Find & replace
  const [findOpen, setFindOpen] = React.useState(false);
  const [replaceOpen, setReplaceOpen] = React.useState(false);
  const [findQuery, setFindQuery] = React.useState("");
  const [replaceText, setReplaceText] = React.useState("");
  const [matchCase, setMatchCase] = React.useState(false);
  const [findInfo, setFindInfo] = React.useState({ index: 0, count: 0 });

  // Floating editor UI
  const [slash, setSlash] = React.useState<SlashState | null>(null);
  const [bubble, setBubble] = React.useState<FloatingPos | null>(null);
  const [linkDraft, setLinkDraft] = React.useState<string | null>(null);
  const [askCard, setAskCard] = React.useState<AskCardState | null>(null);
  const [askText, setAskText] = React.useState("");
  const [askWaiting, setAskWaiting] = React.useState<DocTabData[] | null>(null);
  const [toast, setToast] = React.useState<ToastState | null>(null);

  // Comments
  const [commentDraft, setCommentDraft] = React.useState<CommentDraftState | null>(null);
  const [commentText, setCommentText] = React.useState("");
  const [activeCommentId, setActiveCommentId] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState("");
  const [marginHidden, setMarginHidden] = React.useState(false);
  const [anchorIds, setAnchorIds] = React.useState<string[]>([]);
  const [cardTops, setCardTops] = React.useState<Record<string, number>>({});

  const stageRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const laneRef = React.useRef<HTMLDivElement>(null);
  const titleRef = React.useRef<HTMLTextAreaElement>(null);
  const findInputRef = React.useRef<HTMLInputElement>(null);
  const cardRefs = React.useRef(new Map<string, HTMLDivElement>());
  const bubbleRef = React.useRef<HTMLDivElement>(null);
  const slashMenuRef = React.useRef<HTMLDivElement>(null);
  const tabsRef = React.useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = React.useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const uiStateRef = React.useRef(artifact.uiState);
  uiStateRef.current = artifact.uiState;
  const slashRef = React.useRef(slash);
  slashRef.current = slash;
  const slashDismissedAt = React.useRef<number | null>(null);
  const mouseDownRef = React.useRef(false);
  const askWaitingRef = React.useRef(askWaiting);
  askWaitingRef.current = askWaiting;
  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRemoteJsonRef = React.useRef<string>("");
  /**
   * Every state this client recently saved. The daemon echoes each save back through
   * artifact.uiState; an echo of an older save must never overwrite words typed since.
   */
  const sentJsonRef = React.useRef<string[]>([]);
  const sentSettingsRef = React.useRef<string[]>([]);
  const handlersRef = React.useRef<{
    keyDown: (event: KeyboardEvent) => boolean;
    refresh: (ed: Editor) => void;
  }>({ keyDown: () => false, refresh: () => undefined });

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0]!;
  const editable = mode === "editing" && !readOnly;

  /* ------------------------------ persistence ------------------------------ */

  const flushSave = React.useCallback(() => {
    saveTimerRef.current = null;
    onStateChange(artifact.id, {
      ...uiStateRef.current,
      docTabs: tabsRef.current,
      activeDocTabId: activeTabIdRef.current,
      docSettings: settingsRef.current,
    });
    setSaveStatus("saved");
  }, [artifact.id, onStateChange]);

  const scheduleSave = React.useCallback(
    (nextTabs: DocTabData[], nextActiveId: string) => {
      const json = JSON.stringify({ nextTabs, nextActiveId });
      lastRemoteJsonRef.current = json;
      sentJsonRef.current = [...sentJsonRef.current.slice(-39), json];
      tabsRef.current = nextTabs;
      activeTabIdRef.current = nextActiveId;
      setSaveStatus("saving");
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSave, 280);
    },
    [flushSave],
  );

  const updateSettings = (patch: Partial<DocSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    sentSettingsRef.current = [...sentSettingsRef.current.slice(-9), JSON.stringify(next)];
    setSettings(next);
    scheduleSave(tabsRef.current, activeTabIdRef.current);
  };

  const showToast = React.useCallback((next: Omit<ToastState, "id">, ttl = 6000) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ ...next, id: Date.now() });
    if (ttl > 0) toastTimerRef.current = setTimeout(() => setToast(null), ttl);
  }, []);

  /* -------------------------------- editor -------------------------------- */

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer" } },
      }),
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      CommentAnchor,
      FindReplace,
      SelectionHold,
      Placeholder.configure({
        placeholder: ({ editor: ed, node }) => {
          if (node.type.name === "heading") return `Heading ${node.attrs.level as number}`;
          if (ed.isEmpty) return "Start typing, or press / for commands";
          return "Press / for commands";
        },
      }),
    ],
    content: activeTab.html,
    editable,
    editorProps: {
      attributes: { "aria-label": "Document body", spellcheck: "true" },
      handleKeyDown: (_view, event) => handlersRef.current.keyDown(event),
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      const next = tabsRef.current.map((t) =>
        t.id === activeTabIdRef.current ? { ...t, html } : t,
      );
      setTabs(next);
      scheduleSave(next, activeTabIdRef.current);
      handlersRef.current.refresh(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => handlersRef.current.refresh(ed),
    onTransaction: ({ editor: ed }) => {
      const st = findPluginKey.getState(ed.state);
      if (st) {
        setFindInfo((prev) =>
          prev.index === st.index && prev.count === st.matches.length
            ? prev
            : { index: st.index, count: st.matches.length },
        );
      }
    },
  });

  React.useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // Position helper: viewport rect → coordinates inside the scrolling lane.
  const toLane = React.useCallback((rect: { top: number; left: number }) => {
    const lane = laneRef.current?.getBoundingClientRect();
    return lane ? { top: rect.top - lane.top, left: rect.left - lane.left } : { top: rect.top, left: rect.left };
  }, []);

  const refreshFloating = React.useCallback(
    (ed: Editor) => {
      const { state, view } = ed;
      const sel = state.selection;
      // Anchor ids present in this tab (drives margin cards).
      const ids = new Set<string>();
      state.doc.descendants((node) => {
        for (const mark of node.marks) {
          if (mark.type.name === "commentAnchor" && typeof mark.attrs.commentId === "string") {
            ids.add(mark.attrs.commentId);
          }
        }
      });
      const idList = [...ids];
      setAnchorIds((prev) => (prev.join() === idList.join() ? prev : idList));

      // Slash menu
      let nextSlash: SlashState | null = null;
      if (sel.empty && ed.isEditable) {
        const $from = sel.$from;
        if ($from.parent.isTextblock && $from.parent.type.name !== "codeBlock") {
          const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
          const m = /(?:^|\s)\/([^\s/]{0,24})$/.exec(before);
          if (m) {
            const from = $from.pos - m[1]!.length - 1;
            if (slashDismissedAt.current !== from) {
              const c = view.coordsAtPos(from);
              const p = toLane({ top: c.bottom, left: c.left });
              const prev = slashRef.current;
              nextSlash = {
                caretTop: toLane({ top: c.top, left: c.left }).top,
                query: m[1]!,
                from,
                to: $from.pos,
                top: p.top + 6,
                left: p.left,
                index: prev && prev.from === from && prev.query === m[1] ? prev.index : 0,
              };
            }
          } else {
            slashDismissedAt.current = null;
          }
        }
      }
      setSlash(nextSlash);

      // Selection bubble
      if (!sel.empty && !mouseDownRef.current && view.hasFocus()) {
        const text = state.doc.textBetween(sel.from, sel.to, " ").trim();
        if (text.length > 0) {
          const a = view.coordsAtPos(sel.from);
          const b = view.coordsAtPos(sel.to);
          const top = Math.min(a.top, b.top);
          const left = a.top === b.top ? (a.left + b.right) / 2 : a.left;
          const p = toLane({ top, left });
          const scrollTop = scrollRef.current?.scrollTop ?? 0;
          // Flip below the selection when it would collide with the floating top pills.
          const below = p.top - 46 - scrollTop < 52;
          const bottom = toLane({ top: Math.max(a.bottom, b.bottom), left }).top;
          setBubble({ top: below ? bottom + 8 : p.top - 46, left: p.left });
          onTextSelect?.(text.slice(0, 600));
          return;
        }
      }
      if (sel.empty) setBubble(null);
    },
    [onTextSelect, toLane],
  );

  /* ---------------------------- tab switching ---------------------------- */

  React.useEffect(() => {
    if (!editor) return;
    const current = tabsRef.current.find((t) => t.id === activeTabId);
    if (current && editor.getHTML() !== current.html) {
      editor.commands.setContent(current.html || "", { emitUpdate: false });
    }
    setCommentDraft(null);
    setAskCard(null);
    setBubble(null);
    refreshFloating(editor);
    // Re-run find in the new tab.
    if (findOpen && findQuery) editor.commands.setFindQuery(findQuery, matchCase);
  }, [activeTabId, editor]);

  /* ------------------------ remote updates (Karli/team) ------------------------ */

  React.useEffect(() => {
    const incoming = readDocTabs(artifact);
    const json = JSON.stringify({ nextTabs: incoming.tabs, nextActiveId: incoming.activeTabId });
    if (json === lastRemoteJsonRef.current) return;
    if (sentJsonRef.current.includes(json)) return; // echo of our own earlier save
    lastRemoteJsonRef.current = json;
    setTabs(incoming.tabs);
    tabsRef.current = incoming.tabs;
    const target = incoming.tabs.find((t) => t.id === activeTabIdRef.current);
    if (!target) setActiveTabId(incoming.tabs[0]!.id);
    const shown = target ?? incoming.tabs[0]!;
    if (editor && editor.getHTML() !== shown.html) {
      editor.commands.setContent(shown.html || "", { emitUpdate: false });
      refreshFloating(editor);
    }
    if (askWaitingRef.current) {
      const snapshot = askWaitingRef.current;
      setAskWaiting(null);
      showToast({ text: "Karli made this edit.", undoTabs: snapshot }, 9000);
    }
  }, [artifact.uiState?.docTabs, editor]);

  React.useEffect(() => {
    const incoming = readDocSettings(artifact.uiState?.docSettings);
    const json = JSON.stringify(incoming);
    if (json === JSON.stringify(settingsRef.current)) return;
    if (sentSettingsRef.current.includes(json)) return;
    setSettings(incoming);
  }, [artifact.uiState?.docSettings]);

  React.useEffect(
    () => () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        flushSave();
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  /* ------------------------------- layout ------------------------------- */

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setStageWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [activeTab.title, zoom, settings.headingFont, stageWidth, railOpen]);

  const comments = shell?.comments ?? [];
  const commentsById = React.useMemo(() => new Map(comments.map((c) => [c.id, c])), [comments]);
  const marginComments = React.useMemo(
    () =>
      anchorIds
        .map((id) => commentsById.get(id))
        .filter((c): c is ArtifactComment => Boolean(c) && !c!.resolved),
    [anchorIds, commentsById],
  );
  const marginActive = Boolean(shell) && !marginHidden && stageWidth >= 760 &&
    (marginComments.length > 0 || commentDraft !== null);
  const measure = settings.width === "wide" ? MEASURE_WIDE : MEASURE_DEFAULT;

  // Lay out margin cards next to their anchors without overlapping.
  React.useLayoutEffect(() => {
    if (!marginActive) return;
    const lane = laneRef.current;
    if (!lane) return;
    const laneTop = lane.getBoundingClientRect().top;
    const wanted: Array<{ id: string; top: number }> = [];
    for (const c of marginComments) {
      if (!SAFE_ID.test(c.id)) continue;
      const anchor = lane.querySelector(`[data-comment-id="${c.id}"]`);
      if (anchor) wanted.push({ id: c.id, top: anchor.getBoundingClientRect().top - laneTop - 10 });
    }
    if (commentDraft) wanted.push({ id: "__draft__", top: commentDraft.top - 10 });
    wanted.sort((a, b) => a.top - b.top);
    // The active card keeps its anchor position; others flow around it.
    const next: Record<string, number> = {};
    let cursor = -Infinity;
    for (const w of wanted) {
      const h = cardRefs.current.get(w.id)?.offsetHeight ?? 96;
      const top = Math.max(w.top, cursor + 8);
      next[w.id] = top;
      cursor = top + h;
    }
    const activeKey = commentDraft ? "__draft__" : activeCommentId;
    if (activeKey && next[activeKey] !== undefined) {
      const target = wanted.find((w) => w.id === activeKey)?.top ?? next[activeKey]!;
      const shift = next[activeKey]! - target;
      if (shift > 0) for (const k of Object.keys(next)) next[k] = next[k]! - shift;
    }
    setCardTops((prev) => {
      const keys = Object.keys(next);
      if (keys.length === Object.keys(prev).length && keys.every((k) => Math.abs((prev[k] ?? -1) - next[k]!) < 1)) {
        return prev;
      }
      return next;
    });
  });

  // Keep the selection bubble and slash menu inside the page horizontally.
  React.useLayoutEffect(() => {
    const laneW = laneRef.current?.clientWidth ?? 0;
    const el = bubbleRef.current;
    if (el && bubble && laneW) {
      const half = el.offsetWidth / 2;
      const left = Math.min(Math.max(bubble.left, half + 8), laneW - half - 8);
      el.style.left = `${left}px`;
    }
    const menu = slashMenuRef.current;
    if (menu && slash && laneW) {
      menu.style.left = `${Math.min(Math.max(slash.left, 8), laneW - menu.offsetWidth - 8)}px`;
      const scroller = scrollRef.current;
      if (scroller) {
        const viewportBottom = scroller.scrollTop + scroller.clientHeight - 150; // keep clear of the message box
        const fitsBelow = slash.top + menu.offsetHeight <= viewportBottom;
        const aboveTop = slash.caretTop - menu.offsetHeight - 6;
        menu.style.top = `${fitsBelow || aboveTop < scroller.scrollTop + 8 ? slash.top : aboveTop}px`;
      }
    }
  });

  // Keep the quoted text visibly selected while the Ask or Comment card has focus.
  const heldRange = askCard && askCard.to > askCard.from ? askCard : commentDraft;
  React.useEffect(() => {
    if (!editor) return;
    if (heldRange && heldRange.to > heldRange.from) editor.commands.holdSelection(heldRange.from, heldRange.to);
    else editor.commands.releaseSelection();
  }, [editor, heldRange?.from, heldRange?.to]);

  /* ------------------------------ handlers ------------------------------ */

  const closeFloating = () => {
    setBubble(null);
    setLinkDraft(null);
  };

  const openAskCard = (mode: "selection" | "here") => {
    if (!editor) return;
    const { state, view } = editor;
    const sel = state.selection;
    const quote = mode === "selection" ? state.doc.textBetween(sel.from, sel.to, " ").trim() : "";
    const c = view.coordsAtPos(mode === "selection" ? sel.to : sel.from);
    const p = toLane({ top: c.bottom, left: c.left });
    const lane = laneRef.current?.getBoundingClientRect();
    const col = laneRef.current?.querySelector(".karli-doc-column")?.getBoundingClientRect();
    const left = col && lane ? col.left - lane.left + 24 * zoom : p.left;
    setAskCard({ from: sel.from, to: sel.to, quote, top: p.top + 8, left });
    setAskText("");
    closeFloating();
  };

  /** Sends an inline edit request to Karli for the selection, or for the cursor position. */
  const sendAsk = (rawRequest: string, range: { from: number; to: number; quote: string }) => {
    const request = rawRequest.trim().slice(0, ASK_LIMIT);
    if (!request) return;
    const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? activeTab;
    let where = "Write at the cursor position in this tab.";
    if (range.quote) {
      where = `Selected text:\n> "${range.quote.replace(/"/g, "'").slice(0, 1500)}"`;
    } else if (editor) {
      const pos = Math.min(range.from, editor.state.doc.content.size);
      const before = editor.state.doc.textBetween(Math.max(0, pos - 300), pos, "\n", " ").trim();
      where = before
        ? `Insert at the cursor, which is right after this text:\n> "${before.replace(/"/g, "'")}"`
        : "Insert at the start of this tab.";
    }
    const prompt = [
      `[Docs edit] "${artifact.title}" (artifact id: ${artifact.id}), tab "${tab.title || tab.name}" (tab id: ${tab.id}).`,
      where,
      `Request: ${request}`,
      "Call karli_artifact_get, edit ui_state.docTabs (HTML) for this tab in place — keep the other tabs, the title, and every <span data-comment-id> anchor — then call karli_artifact_update.",
    ].join("\n\n");
    if (shell) shell.askKarli(prompt);
    else onSendToKarli(prompt);
    setAskWaiting(tabsRef.current.map((t) => ({ ...t })));
    showToast({ text: "Asked Karli. Press Escape to stop waiting.", busy: true }, 0);
  };

  const submitAsk = () => {
    if (!askCard || !askText.trim()) return;
    sendAsk(askText, askCard);
    setAskCard(null);
    setAskText("");
  };

  const askAtCursor = (request: string) => {
    if (!editor) return;
    const { from } = editor.state.selection;
    sendAsk(request, { from, to: from, quote: "" });
  };

  const undoKarliEdit = (snapshot: DocTabData[]) => {
    setTabs(snapshot);
    const shown = snapshot.find((t) => t.id === activeTabIdRef.current) ?? snapshot[0]!;
    if (shown.id !== activeTabIdRef.current) setActiveTabId(shown.id);
    editor?.commands.setContent(shown.html || "", { emitUpdate: false });
    scheduleSave(snapshot, shown.id);
    setToast(null);
  };

  const startComment = () => {
    if (!editor || !shell) {
      if (editor && onAddComment) {
        const { from, to } = editor.state.selection;
        const quote = editor.state.doc.textBetween(from, to, " ").trim();
        if (quote) {
          setCommentDraft({ from, to, quote, top: 0 });
        }
      }
      return;
    }
    const { state, view } = editor;
    const { from, to } = state.selection;
    const quote = state.doc.textBetween(from, to, " ").trim();
    if (!quote) return;
    const c = view.coordsAtPos(from);
    setCommentDraft({ from, to, quote, top: toLane({ top: c.top, left: 0 }).top });
    setCommentText("");
    setMarginHidden(false);
    setActiveCommentId(null);
    closeFloating();
  };

  const submitComment = async () => {
    if (!commentDraft || !editor) return;
    const body = commentText.trim();
    if (!body) return;
    const draft = commentDraft;
    setCommentDraft(null);
    setCommentText("");
    if (!shell) {
      await onAddComment?.(draft.quote, body);
      return;
    }
    const saved = await shell.createComment({
      quote: draft.quote,
      body,
      tabId: activeTabIdRef.current,
      sendToKarli: /@karli\b/i.test(body),
    });
    if (saved && SAFE_ID.test(saved.id)) {
      const max = editor.state.doc.content.size;
      editor
        .chain()
        .setTextSelection({ from: Math.min(draft.from, max), to: Math.min(draft.to, max) })
        .setCommentAnchor(saved.id)
        .setTextSelection(Math.min(draft.to, max))
        .run();
      setActiveCommentId(saved.id);
    }
  };

  const focusComment = (id: string) => {
    setActiveCommentId(id);
    setReplyText("");
    const lane = laneRef.current;
    const scroller = scrollRef.current;
    if (!lane || !scroller || !SAFE_ID.test(id)) return;
    const anchor = lane.querySelector(`[data-comment-id="${id}"]`);
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    if (r.top < s.top + 60 || r.bottom > s.bottom - 80) {
      scroller.scrollBy({ top: r.top - s.top - s.height / 3, behavior: "smooth" });
    }
  };

  const karliSlashItems: SlashItem[] =
    shell && editable
      ? [
          { id: "ai-ask", label: "Ask Karli", group: "Karli", description: "Tell Karli what to write here", keywords: ["ai", "karli", "write", "generate", "draft"], run: () => requestAnimationFrame(() => openAskCard("here")) },
          { id: "ai-continue", label: "Continue writing", group: "Karli", description: "Karli picks up where you left off", keywords: ["ai", "more", "finish", "extend"], run: () => askAtCursor("Continue writing from the cursor in the same voice and style. Add one or two paragraphs.") },
          { id: "ai-summary", label: "Summarize", group: "Karli", description: "A short summary of this tab", keywords: ["ai", "summary", "tldr", "recap"], run: () => askAtCursor("Insert a short summary of this tab (3 to 5 bullet points) at the cursor.") },
          { id: "ai-actions", label: "Find action items", group: "Karli", description: "Pull tasks out as a checklist", keywords: ["ai", "todo", "tasks", "next steps"], run: () => askAtCursor("Insert a checklist of the action items mentioned in this tab at the cursor. Name an owner when the text says who.") },
          { id: "ai-brainstorm", label: "Brainstorm ideas", group: "Karli", description: "A list of ideas on this topic", keywords: ["ai", "ideas", "brainstorm"], run: () => askAtCursor("Brainstorm 5 to 8 ideas related to this document and insert them as a bulleted list at the cursor.") },
          { id: "ai-outline", label: "Draft an outline", group: "Karli", description: "Section headings for this doc", keywords: ["ai", "structure", "sections", "plan"], run: () => askAtCursor("Draft an outline for this document at the cursor: H2 section headings, each with a one-line note on what goes there.") },
        ]
      : [];
  const allSlashItems = [...karliSlashItems, ...SLASH_ITEMS];

  const applySlash = (item: SlashItem) => {
    if (!editor) return;
    const s = slashRef.current;
    if (s) editor.chain().focus().deleteRange({ from: s.from, to: s.to }).run();
    item.run(editor);
    setSlash(null);
    setOpenMenu(null);
  };

  const jumpToMatch = (index: number) => {
    if (!editor) return;
    editor.commands.setFindIndex(index);
    const st = findPluginKey.getState(editor.state);
    const m = st?.matches[st.index];
    const scroller = scrollRef.current;
    if (!m || !scroller) return;
    const c = editor.view.coordsAtPos(m.from);
    const s = scroller.getBoundingClientRect();
    if (c.top < s.top + 80 || c.bottom > s.bottom - 90) {
      scroller.scrollBy({ top: c.top - s.top - s.height / 2.5 });
    }
  };

  const openFind = (withReplace: boolean) => {
    setFindOpen(true);
    if (withReplace) setReplaceOpen(true);
    const selected = editor
      ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ")
      : "";
    const q = selected && selected.length < 80 ? selected : findQuery;
    setFindQuery(q);
    editor?.commands.setFindQuery(q, matchCase);
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  };

  const closeFind = () => {
    setFindOpen(false);
    setReplaceOpen(false);
    editor?.commands.clearFind();
    editor?.commands.focus();
  };

  const replaceCurrent = () => {
    if (!editor || !editable) return;
    const st = findPluginKey.getState(editor.state);
    const m = st?.matches[st.index];
    if (!m) return;
    editor.view.dispatch(editor.state.tr.insertText(replaceText, m.from, m.to));
    jumpToMatch(st.index);
  };

  const replaceAll = () => {
    if (!editor || !editable) return;
    const st = findPluginKey.getState(editor.state);
    if (!st || st.matches.length === 0) return;
    let tr = editor.state.tr;
    for (const m of [...st.matches].reverse()) tr = tr.insertText(replaceText, m.from, m.to);
    editor.view.dispatch(tr);
  };

  const setZoomClamped = (z: number) => {
    const next = Math.min(2, Math.max(0.5, Math.round(z * 100) / 100));
    setZoom(next);
    writeLocal("karli.docs.zoom", String(next));
  };

  const zoomStep = (dir: 1 | -1) => {
    const steps = DOC_ZOOM_STEPS;
    const next =
      dir > 0 ? steps.find((s) => s > zoom + 0.001) ?? steps[steps.length - 1]! : [...steps].reverse().find((s) => s < zoom - 0.001) ?? steps[0]!;
    setZoomClamped(next);
  };

  const fitZoom = () => {
    const available = stageWidth - 2 * EDGE - (railOpen ? railWidth : 0) - (marginActive ? MARGIN_LANE : 0) - 48;
    setZoomClamped(available / measure);
  };

  const toggleRail = () => {
    setRailOpen((open) => {
      writeLocal("karli.docs.rail", open ? "0" : "1");
      return !open;
    });
  };

  const handleTitleChange = (value: string) => {
    const next = tabs.map((t) => (t.id === activeTabId ? { ...t, title: value.replace(/\n/g, " ") } : t));
    setTabs(next);
    scheduleSave(next, activeTabId);
  };

  const switchTab = (id: string) => {
    if (id === activeTabIdRef.current) return;
    setActiveTabId(id);
    activeTabIdRef.current = id;
    scheduleSave(tabsRef.current, id);
  };

  const addTab = () => {
    const id = `tab-${Date.now()}`;
    const next = [...tabs, { id, name: `Tab ${tabs.length + 1}`, title: "", html: "" }];
    setTabs(next);
    tabsRef.current = next;
    setActiveTabId(id);
    scheduleSave(next, id);
    setRailOpen(true);
    writeLocal("karli.docs.rail", "1");
    requestAnimationFrame(() => titleRef.current?.focus());
  };

  const renameTab = (id: string, value: string) => {
    const next = tabs.map((t) => (t.id === id ? { ...t, title: value.trim() } : t));
    setTabs(next);
    scheduleSave(next, activeTabId);
  };

  const duplicateTab = (id: string) => {
    const src = tabs.find((t) => t.id === id);
    if (!src) return;
    const copy = { ...src, id: `tab-${Date.now()}`, name: `${src.name} copy`, title: src.title ? `${src.title} (copy)` : "" };
    const idx = tabs.findIndex((t) => t.id === id);
    const next = [...tabs.slice(0, idx + 1), copy, ...tabs.slice(idx + 1)];
    setTabs(next);
    scheduleSave(next, activeTabId);
  };

  const deleteTab = (id: string) => {
    if (tabs.length <= 1) return;
    const next = tabs.filter((t) => t.id !== id);
    const nextActive = id === activeTabId ? next[0]!.id : activeTabId;
    setTabs(next);
    tabsRef.current = next;
    if (nextActive !== activeTabId) setActiveTabId(nextActive);
    scheduleSave(next, nextActive);
  };

  const startRailResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = railWidth;
    const move = (ev: PointerEvent) => {
      setRailWidth(Math.min(RAIL_MAX, Math.max(RAIL_MIN, startW + ev.clientX - startX)));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const w = Math.min(RAIL_MAX, Math.max(RAIL_MIN, startW + ev.clientX - startX));
      writeLocal("karli.docs.railWidth", String(w));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ------------------------------- export ------------------------------- */

  const exportExtensions = editor?.extensionManager.extensions;
  const normalizeHtml = (html: string): string => {
    // Round-trip through the editor schema so exports only ever contain known, inert nodes.
    const asText = () => `<p>${escapeHtml(htmlToPlainText(html)).replace(/\n+/g, "</p><p>")}</p>`;
    if (!html) return "";
    if (!exportExtensions) return asText();
    try {
      return generateHTML(generateJSON(html, exportExtensions), exportExtensions);
    } catch {
      return asText();
    }
  };

  const exportTabs = exportScope === "all" ? tabs : [activeTab];
  const docTitle = activeTab.title || artifact.title || "Untitled";
  const fileSlug = docTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExport = (fmt: "pdf" | "doc" | "md" | "html" | "txt") => {
    setOpenMenu(null);
    if (fmt === "md") {
      const md = exportTabs
        .map((t) => serializeHtmlToMarkdown(t.title || (exportTabs.length > 1 ? t.name : docTitle), t.html))
        .join("\n\n---\n\n");
      downloadBlob(md, `${fileSlug}.md`, "text/markdown;charset=utf-8");
      return;
    }
    if (fmt === "txt") {
      const txt = exportTabs
        .map((t) => [t.title || t.name, htmlToPlainText(t.html)].filter(Boolean).join("\n\n"))
        .join("\n\n\n");
      downloadBlob(txt, `${fileSlug}.txt`, "text/plain;charset=utf-8");
      return;
    }
    const body = exportTabs
      .map((t) => `<h1>${escapeHtml(t.title || (exportTabs.length > 1 ? t.name : docTitle))}</h1>${normalizeHtml(t.html)}`)
      .join('<hr style="page-break-after:always;border:0">');
    const headingFamily = fontKind(settings.headingFont) === "serif" ? 'Georgia, "Times New Roman", serif' : fontKind(settings.headingFont) === "mono" ? "Menlo, monospace" : "-apple-system, Helvetica, Arial, sans-serif";
    const htmlDoc = `<!doctype html><html${fmt === "doc" ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"' : ""}><head><meta charset="utf-8"><title>${escapeHtml(docTitle)}</title><style>body{font:16px/1.5 -apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;max-width:672px;margin:56px auto;padding:0 24px;color:#1f1e1d}h1,h2,h3{font-family:${headingFamily};font-weight:400}h1{font-size:32px;line-height:1.2;margin:0 0 .25em}h2{font-size:22px;line-height:1.3;margin:1.6em 0 .5em}h3{font-size:18px;margin:1.4em 0 .4em}p{margin:.6em 0}table{border-collapse:collapse;width:100%;font-size:.94em}th,td{border:1px solid #e3e1dc;padding:6px 10px;text-align:left}th{background:#f3f3f3}blockquote{margin:.8em 0;padding:0 1em;border-left:3px solid #dbd9d4}pre{background:#f8f8f6;border-radius:6px;padding:.75rem .9rem;font:.875em/1.5 Menlo,monospace}code{font-family:Menlo,monospace}a{color:#1757ac}ul[data-type=taskList]{list-style:none;padding-left:0}</style></head><body>${body}</body></html>`;
    if (fmt === "html") {
      downloadBlob(htmlDoc, `${fileSlug}.html`, "text/html;charset=utf-8");
      return;
    }
    if (fmt === "doc") {
      downloadBlob(htmlDoc, `${fileSlug}.doc`, "application/msword;charset=utf-8");
      return;
    }
    const win = window.open("", "_blank", "width=860,height=720");
    if (win) {
      win.document.write(htmlDoc);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 200);
    }
  };

  const copyMarkdown = async () => {
    setOpenMenu(null);
    try {
      await navigator.clipboard.writeText(serializeHtmlToMarkdown(docTitle, activeTab.html));
      setCopied(true);
      showToast({ text: "Copied as Markdown." }, 2200);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({ text: "Couldn’t copy. Try again." }, 3000);
    }
  };

  /* ---------------------------- keyboard wiring ---------------------------- */

  handlersRef.current.refresh = refreshFloating;
  handlersRef.current.keyDown = (event: KeyboardEvent) => {
    const s = slashRef.current;
    if (s) {
      const items = filterSlashItems(s.query, allSlashItems);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (items.length === 0) return false;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setSlash({ ...s, index: (s.index + delta + items.length) % items.length });
        return true;
      }
      if ((event.key === "Enter" || event.key === "Tab") && items.length > 0) {
        applySlash(items[Math.min(s.index, items.length - 1)]!);
        return true;
      }
      if (event.key === "Escape") {
        slashDismissedAt.current = s.from;
        setSlash(null);
        return true;
      }
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey && event.key.toLowerCase() === "k") {
      if (editor && !editor.state.selection.empty) {
        setLinkDraft(editor.getAttributes("link").href ?? "");
        return true;
      }
    }
    if (mod && event.altKey && (event.key.toLowerCase() === "m" || event.code === "KeyM")) {
      startComment();
      return true;
    }
    if (event.key === "Tab" && event.shiftKey && editor) {
      const { from, empty } = editor.state.selection;
      if (empty && from <= 1 && !editor.isActive("listItem") && !editor.isActive("taskItem")) {
        titleRef.current?.focus();
        return true;
      }
    }
    return false;
  };

  // Document-level shortcuts while the studio is mounted.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && key === "f") {
        e.preventDefault();
        openFind(false);
      } else if (mod && e.shiftKey && key === "h") {
        e.preventDefault();
        openFind(true);
      } else if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomStep(1);
      } else if (mod && e.key === "-") {
        e.preventDefault();
        zoomStep(-1);
      } else if (mod && e.key === "0" && !e.altKey) {
        e.preventDefault();
        setZoomClamped(1);
      } else if (e.key === "Escape") {
        if (askWaitingRef.current) {
          setAskWaiting(null);
          setToast(null);
        } else if (openMenu) {
          setOpenMenu(null);
        } else if (findOpen && document.activeElement === findInputRef.current) {
          closeFind();
        } else if (bubble) {
          closeFloating();
        } else if (activeCommentId) {
          setActiveCommentId(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Close popovers when clicking elsewhere.
  React.useEffect(() => {
    if (!openMenu && !tabMenuId) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("[data-doc-popover], [data-doc-popover-trigger]")) return;
      setOpenMenu(null);
      setTabMenuId(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [openMenu, tabMenuId]);

  /* -------------------------------- derived -------------------------------- */

  const wordCount = React.useMemo(() => countWords(htmlToPlainText(activeTab.html)), [activeTab.html]);
  const isEmptyDoc = editor ? editor.isEmpty : !activeTab.html;
  const slashItems = slash ? filterSlashItems(slash.query, allSlashItems) : [];
  const tabCommentCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tabs) {
      let n = 0;
      for (const c of comments) {
        if (!c.resolved && SAFE_ID.test(c.id) && t.html.includes(`data-comment-id="${c.id}"`)) n += 1;
      }
      counts.set(t.id, n);
    }
    return counts;
  }, [tabs, comments]);

  const otherTabMatches = React.useMemo(() => {
    if (!findOpen || !findQuery) return [];
    const needle = matchCase ? findQuery : findQuery.toLowerCase();
    return tabs
      .filter((t) => t.id !== activeTabId)
      .map((t) => {
        const hay = matchCase ? htmlToPlainText(t.html) : htmlToPlainText(t.html).toLowerCase();
        let n = 0;
        let at = hay.indexOf(needle);
        while (at !== -1) {
          n += 1;
          at = hay.indexOf(needle, at + needle.length);
        }
        return { tab: t, count: n };
      })
      .filter((x) => x.count > 0);
  }, [findOpen, findQuery, matchCase, tabs, activeTabId]);

  const anchorCss = React.useMemo(() => {
    const rules: string[] = [];
    for (const c of comments) {
      if (!SAFE_ID.test(c.id)) continue;
      const sel = `.karli-doc-studio [data-comment-id="${c.id}"]`;
      if (c.resolved) rules.push(`${sel}{background:var(--doc-anchor-resolved)}`);
      else if (c.id === activeCommentId) rules.push(`${sel}{background:var(--doc-anchor-active);box-shadow:0 2px 0 var(--doc-anchor-edge)}`);
      else rules.push(`${sel}{background:var(--doc-anchor)}`);
    }
    return rules.join("\n");
  }, [comments, activeCommentId]);

  const columnStyle: React.CSSProperties = {
    ["--doc-zoom" as string]: String(zoom),
    ["--doc-measure" as string]: `${measure}px`,
    ["--doc-heading-font" as string]: fontStack(settings.headingFont),
    ["--doc-body-font" as string]: fontStack(settings.bodyFont),
  };

  const bubbleVisible = Boolean(bubble) && !askCard && !commentDraft && !slash;

  /* -------------------------------- render -------------------------------- */

  const renderCard = (c: ArtifactComment) => {
    const active = c.id === activeCommentId;
    const karli = isKarliAuthor(c.authorName);
    return (
      <div
        key={c.id}
        ref={(el) => {
          if (el) cardRefs.current.set(c.id, el);
          else cardRefs.current.delete(c.id);
        }}
        className="karli-doc-card"
        data-active={active ? "true" : "false"}
        style={{ top: cardTops[c.id] ?? 0, opacity: cardTops[c.id] === undefined ? 0 : 1 }}
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button, textarea, input")) return;
          focusComment(c.id);
        }}
      >
        <div className="karli-doc-card-head">
          <span className="karli-doc-avatar" style={{ background: karli ? KARLI_CLAY : c.authorColor }}>
            {karli ? <KarliMark size={20} /> : c.authorName.slice(0, 1).toUpperCase()}
          </span>
          <span className="karli-doc-card-name">{c.authorName}</span>
          <span className="karli-doc-card-time">{formatTime(c.createdAt)}</span>
          <span className="karli-doc-card-actions">
            {shell && !readOnly ? (
              <>
                <button
                  type="button"
                  className="karli-doc-icon-btn"
                  title="Ask Karli to edit"
                  aria-label="Ask Karli to edit"
                  disabled={shell.isKarliWorking}
                  onClick={() => shell.sendCommentToKarli(c)}
                >
                  <KarliMark size={16} />
                </button>
                <button
                  type="button"
                  className="karli-doc-icon-btn"
                  title="Resolve"
                  aria-label="Resolve comment"
                  onClick={() => {
                    shell.resolveComment(c.id, true).catch(() => showToast({ text: "Couldn’t resolve the comment. Try again." }));
                    if (active) setActiveCommentId(null);
                    showToast({ text: "Comment resolved." }, 2400);
                  }}
                >
                  <Check size={14} weight="bold" />
                </button>
              </>
            ) : null}
          </span>
        </div>
        <div className="karli-doc-card-body">{c.body}</div>
        {c.aiStatus === "working" || c.aiStatus === "queued" ? (
          <div className="karli-doc-card-working">
            <span className="karli-doc-pulse" /> Karli is working…
          </div>
        ) : null}
        {c.replies.length > 0 ? (
          <div className="karli-doc-card-replies">
            {c.replies.map((r) => (
              <div key={r.id} className="karli-doc-reply">
                <div className="karli-doc-card-head">
                  <span
                    className="karli-doc-avatar"
                    style={{ background: isKarliAuthor(r.authorName) ? KARLI_CLAY : r.authorColor }}
                  >
                    {isKarliAuthor(r.authorName) ? <KarliMark size={20} /> : r.authorName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="karli-doc-card-name">{r.authorName}</span>
                </div>
                <div className="karli-doc-card-body">{r.body}</div>
              </div>
            ))}
          </div>
        ) : null}
        {active && shell && !readOnly ? (
          <form
            className="karli-doc-card-reply"
            onSubmit={(e) => {
              e.preventDefault();
              const body = replyText.trim();
              if (!body) return;
              setReplyText("");
              shell
                .replyToComment(c, body, /@karli\b/i.test(body))
                .catch(() => showToast({ text: "Couldn’t send the reply. Try again." }));
            }}
          >
            <textarea
              rows={1}
              placeholder="Reply"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setActiveCommentId(null);
                }
              }}
            />
          </form>
        ) : null}
      </div>
    );
  };

  return (
    <div
      ref={stageRef}
      className="karli-native-studio karli-doc-studio"
      data-rail={railOpen ? "true" : "false"}
    >
      <style>{anchorCss}</style>

      {railOpen ? (
        <aside className="karli-doc-rail" style={{ width: railWidth }} aria-label="Tabs">
          <div className="karli-doc-rail-head">
            <span>Tabs</span>
            {editable ? (
              <button type="button" className="karli-doc-icon-btn" title="Add tab" aria-label="Add tab" onClick={addTab}>
                <Plus size={15} />
              </button>
            ) : null}
          </div>
          <div className="karli-doc-rail-list" role="listbox" aria-label="Document tabs">
            {tabs.map((t) => {
              const label = t.title || t.name;
              const count = tabCommentCounts.get(t.id) ?? 0;
              return (
                <div
                  key={t.id}
                  role="option"
                  aria-selected={t.id === activeTabId}
                  tabIndex={0}
                  className="karli-doc-rail-row"
                  data-active={t.id === activeTabId ? "true" : "false"}
                  onClick={() => switchTab(t.id)}
                  onDoubleClick={() => editable && setRenamingTabId(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === "F2" && editable) setRenamingTabId(t.id);
                    if (e.key === "Enter") switchTab(t.id);
                  }}
                >
                  {renamingTabId === t.id ? (
                    <input
                      autoFocus
                      className="karli-doc-rail-rename"
                      defaultValue={label}
                      aria-label="Tab name"
                      onClick={(e) => e.stopPropagation()}
                      onBlur={(e) => {
                        renameTab(t.id, e.target.value);
                        setRenamingTabId(null);
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") e.currentTarget.blur();
                        if (e.key === "Escape") setRenamingTabId(null);
                      }}
                    />
                  ) : (
                    <span className="karli-doc-rail-label">{label}</span>
                  )}
                  {count > 0 ? (
                    <span className="karli-doc-rail-badge" title={`${count} open comments`}>
                      {count}
                    </span>
                  ) : null}
                  {editable ? (
                    <span className="karli-doc-rail-more-wrap">
                      <button
                        type="button"
                        data-doc-popover-trigger
                        className="karli-doc-icon-btn karli-doc-rail-more"
                        aria-label={`More actions for ${label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setTabMenuId((id) => (id === t.id ? null : t.id));
                        }}
                      >
                        <DotsThree size={16} weight="bold" />
                      </button>
                      {tabMenuId === t.id ? (
                        <div className="karli-doc-menu karli-doc-tab-menu" data-doc-popover role="menu">
                          <button type="button" role="menuitem" onClick={(e) => { e.stopPropagation(); setTabMenuId(null); setRenamingTabId(t.id); }}>
                            Rename <kbd>F2</kbd>
                          </button>
                          <button type="button" role="menuitem" onClick={(e) => { e.stopPropagation(); setTabMenuId(null); duplicateTab(t.id); }}>
                            Duplicate
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={tabs.length <= 1}
                            className="karli-doc-menu-danger"
                            onClick={(e) => { e.stopPropagation(); setTabMenuId(null); deleteTab(t.id); }}
                          >
                            Delete
                          </button>
                        </div>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="karli-doc-rail-resize" role="separator" aria-label="Resize tabs" onPointerDown={startRailResize} />
        </aside>
      ) : null}

      <div className="karli-doc-stage">
        <div
          ref={scrollRef}
          className="karli-doc-scroll"
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest(".ProseMirror")) mouseDownRef.current = true;
          }}
          onMouseUp={(e) => {
            mouseDownRef.current = false;
            const anchor = (e.target as HTMLElement).closest("[data-comment-id]");
            const id = anchor?.getAttribute("data-comment-id");
            if (id && commentsById.has(id) && editor?.state.selection.empty) focusComment(id);
            if (editor) refreshFloating(editor);
          }}
          onScroll={() => {
            if (bubble && editor) refreshFloating(editor);
          }}
        >
          <div
            ref={laneRef}
            className="karli-doc-lane"
            data-margin={marginActive ? "true" : "false"}
          >
            <article
              className="karli-doc-column"
              style={columnStyle}
              data-heading-kind={fontKind(settings.headingFont)}
              data-body-kind={fontKind(settings.bodyFont)}
            >
              <textarea
                ref={titleRef}
                rows={1}
                className="karli-doc-title"
                placeholder="Title"
                aria-label="Document title"
                readOnly={!editable}
                value={activeTab.title}
                onChange={(e) => handleTitleChange(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.key === "Tab" && !e.shiftKey) || e.key === "Enter" || (e.key === "ArrowDown" && !e.shiftKey)) {
                    e.preventDefault();
                    editor?.commands.focus("start");
                  }
                }}
              />

              {isEmptyDoc && editable ? (
                <div className="karli-doc-start" aria-label="Start with a layout">
                  {shell ? (
                    <button type="button" className="karli-doc-chip karli-doc-chip-ask" onClick={() => {
                      editor?.commands.focus("start");
                      requestAnimationFrame(() => openAskCard("here"));
                    }}>
                      <KarliMark size={16} /> Ask Karli to write
                    </button>
                  ) : null}
                  <span className="karli-doc-start-label">Start with a layout</span>
                  {DOC_TEMPLATES.slice(0, 6).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="karli-doc-chip"
                      onClick={() => editor?.chain().focus().setContent(templateHtml(tpl)).focus("start").run()}
                    >
                      {tpl.label}
                    </button>
                  ))}
                  <TemplateMore onPick={(tpl) => editor?.chain().focus().setContent(templateHtml(tpl)).focus("start").run()} />
                </div>
              ) : null}

              <EditorContent editor={editor} className="karli-doc-editor" />
            </article>

            {/* Margin comment cards */}
            {marginActive ? (
              <div className="karli-doc-margin" aria-label="Comments">
                {commentDraft ? (
                  <div
                    ref={(el) => {
                      if (el) cardRefs.current.set("__draft__", el);
                      else cardRefs.current.delete("__draft__");
                    }}
                    className="karli-doc-card"
                    data-active="true"
                    style={{ top: cardTops.__draft__ ?? commentDraft.top }}
                  >
                    <div className="karli-doc-card-head">
                      <span className="karli-doc-avatar" style={{ background: "var(--doc-accent)" }}>
                        {(shell?.currentUserName ?? "Y").slice(0, 1).toUpperCase()}
                      </span>
                      <span className="karli-doc-card-name">{shell?.currentUserName ?? "You"}</span>
                    </div>
                    <form
                      className="karli-doc-card-reply karli-doc-card-compose"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitComment().catch(() => showToast({ text: "Couldn’t save the comment. Try again." }));
                      }}
                    >
                      <textarea
                        autoFocus
                        rows={2}
                        placeholder="Add a comment"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            e.currentTarget.form?.requestSubmit();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setCommentDraft(null);
                            editor?.commands.focus();
                          }
                        }}
                      />
                      <div className="karli-doc-card-hint">
                        <span>Type @Karli to talk to Karli</span>
                        <button type="submit" className="karli-doc-send" aria-label="Post comment" disabled={!commentText.trim()}>
                          <ArrowUp size={13} weight="bold" />
                        </button>
                      </div>
                    </form>
                  </div>
                ) : null}
                {marginComments.map(renderCard)}
              </div>
            ) : null}

            {/* Selection bubble */}
            {bubbleVisible && bubble ? (
              <div
                ref={bubbleRef}
                className="karli-doc-bubble"
                style={{ top: bubble.top, left: bubble.left }}
                onMouseDown={(e) => e.preventDefault()}
                role="toolbar"
                aria-label="Selection actions"
              >
                {linkDraft !== null ? (
                  <form
                    className="karli-doc-link-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const href = linkDraft.trim();
                      if (href) editor?.chain().focus().extendMarkRange("link").setLink({ href: /^[a-z]+:/i.test(href) ? href : `https://${href}` }).run();
                      else editor?.chain().focus().extendMarkRange("link").unsetLink().run();
                      setLinkDraft(null);
                    }}
                  >
                    <input
                      autoFocus
                      placeholder="Paste or type a link"
                      value={linkDraft}
                      onChange={(e) => setLinkDraft(e.target.value)}
                      onMouseDown={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setLinkDraft(null);
                          editor?.commands.focus();
                        }
                      }}
                    />
                    <button type="submit" className="karli-doc-bubble-btn">Apply</button>
                  </form>
                ) : (
                  <>
                    {shell ? (
                      <button type="button" className="karli-doc-bubble-btn karli-doc-bubble-ask" onClick={() => openAskCard("selection")}>
                        <KarliMark size={16} /> Ask Karli
                      </button>
                    ) : null}
                    {shell || onAddComment ? (
                      <button type="button" className="karli-doc-bubble-btn" onClick={startComment} title="Comment (⌘⌥M)">
                        <ChatCircle size={15} /> Comment
                      </button>
                    ) : null}
                    {editable && editor ? (
                      <>
                        <span className="karli-doc-sep" />
                        <BubbleMark editor={editor} mark="bold" label="Bold (⌘B)" onRun={() => editor.chain().focus().toggleBold().run()}><TextB size={15} weight="bold" /></BubbleMark>
                        <BubbleMark editor={editor} mark="italic" label="Italic (⌘I)" onRun={() => editor.chain().focus().toggleItalic().run()}><TextItalic size={15} /></BubbleMark>
                        <BubbleMark editor={editor} mark="underline" label="Underline (⌘U)" onRun={() => editor.chain().focus().toggleUnderline().run()}><TextUnderline size={15} /></BubbleMark>
                        <BubbleMark editor={editor} mark="strike" label="Strikethrough (⌘⇧S)" onRun={() => editor.chain().focus().toggleStrike().run()}><TextStrikethrough size={15} /></BubbleMark>
                        <BubbleMark editor={editor} mark="code" label="Code (⌘E)" onRun={() => editor.chain().focus().toggleCode().run()}><Code size={15} /></BubbleMark>
                        <BubbleMark editor={editor} mark="highlight" label="Highlight" onRun={() => editor.chain().focus().toggleHighlight().run()}><HighlighterCircle size={15} /></BubbleMark>
                        <BubbleMark editor={editor} mark="link" label="Link (⌘K)" onRun={() => setLinkDraft(editor.getAttributes("link").href ?? "")}><LinkSimple size={15} /></BubbleMark>
                      </>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {/* Slash menu */}
            {slash && slashItems.length > 0 ? (
              <SlashMenu
                menuRef={slashMenuRef}
                grouped={!slash.query}
                items={slashItems}
                index={Math.min(slash.index, slashItems.length - 1)}
                style={{ top: slash.top, left: slash.left }}
                onPick={applySlash}
                onHover={(i) => setSlash({ ...slash, index: i })}
              />
            ) : null}

            {/* Inline Ask Karli card */}
            {askCard ? (
              <form
                className="karli-doc-ask"
                style={{ top: askCard.top, left: askCard.left }}
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAsk();
                }}
              >
                <KarliMark size={20} />
                <textarea
                  autoFocus
                  rows={1}
                  maxLength={ASK_LIMIT}
                  placeholder={askCard.quote ? "Tell Karli what to write or edit" : "Tell Karli what to write here"}
                  value={askText}
                  onChange={(e) => {
                    setAskText(e.target.value);
                    e.target.style.height = "0px";
                    e.target.style.height = `${e.target.scrollHeight}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submitAsk();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setAskCard(null);
                      editor?.commands.focus();
                    }
                  }}
                />
                <button
                  type="submit"
                  className="karli-doc-send"
                  aria-label={askCard.quote ? "Ask Karli to write or edit here" : "Ask Karli to write"}
                  disabled={!askText.trim() || shell?.isKarliWorking}
                >
                  <ArrowUp size={14} weight="bold" />
                </button>
              </form>
            ) : null}
          </div>
        </div>

        {/* Top center: document pill (Grok-style title pill) with the document menu */}
        <div className="karli-doc-titlebar">
          <div className="karli-doc-pop-wrap">
            <div className="karli-doc-titlepill">
              <button
                type="button"
                className="karli-doc-round-btn"
                aria-label={railOpen ? "Hide tabs" : "Show tabs"}
                title={railOpen ? "Hide tabs" : "Show tabs"}
                aria-pressed={railOpen}
                onClick={toggleRail}
              >
                <SidebarSimple size={15} />
              </button>
              <button
                type="button"
                data-doc-popover-trigger
                className="karli-doc-titlepill-btn"
                aria-expanded={openMenu === "doc" || openMenu === "font"}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((m) => (m ? null : "doc"))}
              >
                <FileText size={15} className="karli-doc-titlepill-icon" />
                <span className="karli-doc-pill-name">{activeTab.title || artifact.title || activeTab.name}</span>
                {readOnly || mode === "viewing" ? <span className="karli-doc-badge">{readOnly ? "View only" : "Viewing"}</span> : null}
                <CaretDown size={11} weight="bold" />
              </button>
            </div>
            {openMenu === "font" ? (
              <div className="karli-doc-title-pop" data-doc-popover>
                <FontPanel settings={settings} onBack={() => setOpenMenu("doc")} onChange={(patch) => updateSettings(patch)} />
              </div>
            ) : null}
            {openMenu === "doc" ? (
              <div className="karli-doc-menu karli-doc-doc-menu" data-doc-popover role="menu">
                <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); openFind(false); }}>
                  <span className="karli-doc-menu-icon"><MagnifyingGlass size={15} /></span>
                  <span className="karli-doc-menu-text">Find and replace</span>
                  <kbd>⌘F</kbd>
                </button>
                {editable ? (
                  <button type="button" role="menuitem" onClick={() => setOpenMenu("font")}>
                    <span className="karli-doc-menu-icon"><TextAa size={15} /></span>
                    <span className="karli-doc-menu-text">Font</span>
                    <small>{DOC_FONT_OPTIONS.find((o) => o.id === settings.bodyFont)?.label ?? ""}</small>
                  </button>
                ) : null}
                <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); toggleRail(); }}>
                  <span className="karli-doc-menu-icon"><SidebarSimple size={15} /></span>
                  <span className="karli-doc-menu-text">{railOpen ? "Hide tabs" : "Show tabs"}</span>
                </button>
                {editable ? (
                  <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); addTab(); }}>
                    <span className="karli-doc-menu-icon"><Plus size={15} /></span>
                    <span className="karli-doc-menu-text">New tab</span>
                  </button>
                ) : null}
                {shell && (marginComments.length > 0 || marginHidden) ? (
                  <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); setMarginHidden((v) => !v); }}>
                    <span className="karli-doc-menu-icon"><ChatCircle size={15} /></span>
                    <span className="karli-doc-menu-text">{marginHidden ? "Show comments in margin" : "Hide comments in margin"}</span>
                  </button>
                ) : null}
                <div className="karli-doc-menu-sep" />
                <div className="karli-doc-menu-row karli-doc-zoom-row">
                  <span>Zoom</span>
                  <span className="karli-doc-zoom-ctrl">
                    <button type="button" className="karli-doc-round-btn" aria-label="Zoom out" title="Zoom out (⌘−)" onClick={() => zoomStep(-1)}>
                      <Minus size={13} weight="bold" />
                    </button>
                    <button type="button" className="karli-doc-zoom-val" title="Reset to 100% (⌘0)" onClick={() => setZoomClamped(1)}>
                      {Math.round(zoom * 100)}%
                    </button>
                    <button type="button" className="karli-doc-round-btn" aria-label="Zoom in" title="Zoom in (⌘+)" onClick={() => zoomStep(1)}>
                      <Plus size={13} weight="bold" />
                    </button>
                    <button type="button" className="karli-doc-zoom-fit" onClick={fitZoom}>Fit</button>
                  </span>
                </div>
                {editable ? (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={settings.width === "wide"}
                    onClick={() => {
                      const wide = settings.width !== "wide";
                      updateSettings({ width: wide ? "wide" : "default" });
                      showToast({ text: wide ? "Page is wide for everyone." : "Page is back to default width." }, 2400);
                    }}
                  >
                    <span className="karli-doc-menu-text">Wide page</span>
                    <span className="karli-doc-switch" data-on={settings.width === "wide" ? "true" : "false"} aria-hidden="true" />
                  </button>
                ) : null}
                <div className="karli-doc-menu-sep" />
                <button type="button" role="menuitem" onClick={() => { copyMarkdown().catch(() => undefined); }}>
                  <span className="karli-doc-menu-text">{copied ? "Copied" : "Copy as Markdown"}</span>
                </button>
                <div className="karli-doc-menu-label">
                  Export
                  {tabs.length > 1 ? (
                    <span className="karli-doc-seg" role="radiogroup" aria-label="Export scope">
                      <button type="button" role="radio" aria-checked={exportScope === "tab"} data-active={exportScope === "tab" ? "true" : "false"} onClick={() => setExportScope("tab")}>This tab</button>
                      <button type="button" role="radio" aria-checked={exportScope === "all"} data-active={exportScope === "all" ? "true" : "false"} onClick={() => setExportScope("all")}>All tabs</button>
                    </span>
                  ) : null}
                </div>
                <div className="karli-doc-export-chips">
                  <button type="button" onClick={() => handleExport("pdf")}>PDF</button>
                  <button type="button" onClick={() => handleExport("doc")}>Word</button>
                  <button type="button" onClick={() => handleExport("md")}>Markdown</button>
                  <button type="button" onClick={() => handleExport("html")}>HTML</button>
                  <button type="button" onClick={() => handleExport("txt")}>Text</button>
                </div>
                {!readOnly ? (
                  <>
                    <div className="karli-doc-menu-sep" />
                    <div className="karli-doc-menu-row karli-doc-mode-row">
                      <span>Mode</span>
                      <span className="karli-doc-seg" role="radiogroup" aria-label="Document mode">
                        <button type="button" role="radio" aria-checked={mode === "editing"} data-active={mode === "editing" ? "true" : "false"} onClick={() => setMode("editing")}>Editing</button>
                        <button type="button" role="radio" aria-checked={mode === "viewing"} data-active={mode === "viewing" ? "true" : "false"} onClick={() => setMode("viewing")}>Viewing</button>
                      </span>
                    </div>
                  </>
                ) : null}
                <div className="karli-doc-menu-sep" />
                <div className="karli-doc-menu-foot">
                  <span>{wordCount} {wordCount === 1 ? "word" : "words"}</span>
                  <span>{saveStatus === "saving" ? "Saving…" : "All edits saved"}</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Find bar */}
        {findOpen ? (
          <div className="karli-doc-find" role="search">
            <div className="karli-doc-find-row">
              <MagnifyingGlass size={15} className="karli-doc-find-icon" />
              <input
                ref={findInputRef}
                aria-label={replaceOpen ? "Find and replace" : "Find in document"}
                placeholder="Find in document"
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  editor?.commands.setFindQuery(e.target.value, matchCase);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    jumpToMatch(findInfo.index + (e.shiftKey ? -1 : 1));
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    closeFind();
                  }
                }}
              />
              <span className="karli-doc-find-count">
                {!findQuery ? "" : findInfo.count === 0 ? "No matches" : `${findInfo.index + 1} of ${findInfo.count}`}
              </span>
              <button type="button" className="karli-doc-icon-btn" aria-label="Previous match" disabled={findInfo.count === 0} onClick={() => jumpToMatch(findInfo.index - 1)}>
                <ArrowUp size={14} />
              </button>
              <button type="button" className="karli-doc-icon-btn" aria-label="Next match" disabled={findInfo.count === 0} onClick={() => jumpToMatch(findInfo.index + 1)}>
                <ArrowDown size={14} />
              </button>
              <button
                type="button"
                className="karli-doc-icon-btn karli-doc-case"
                aria-label="Match case"
                title="Match case"
                aria-pressed={matchCase}
                data-active={matchCase ? "true" : "false"}
                onClick={() => {
                  setMatchCase((v) => !v);
                  editor?.commands.setFindQuery(findQuery, !matchCase);
                }}
              >
                Aa
              </button>
              {editable ? (
                <button type="button" className="karli-doc-icon-btn" aria-label="Replace" title="Replace" aria-pressed={replaceOpen} data-active={replaceOpen ? "true" : "false"} onClick={() => setReplaceOpen((v) => !v)}>
                  <ArrowsLeftRight size={14} />
                </button>
              ) : null}
              <button type="button" className="karli-doc-icon-btn" aria-label="Close find" onClick={closeFind}>
                <X size={14} />
              </button>
            </div>
            {replaceOpen && editable ? (
              <div className="karli-doc-find-row">
                <span className="karli-doc-find-icon" />
                <input
                  aria-label="Replace with"
                  placeholder="Replace with"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      replaceCurrent();
                    }
                  }}
                />
                <button type="button" className="karli-doc-text-btn" disabled={findInfo.count === 0} onClick={replaceCurrent}>Replace</button>
                <button type="button" className="karli-doc-text-btn" disabled={findInfo.count === 0} onClick={replaceAll}>Replace all</button>
              </div>
            ) : null}
            {otherTabMatches.length > 0 ? (
              <div className="karli-doc-find-other">
                <span>Other tabs</span>
                {otherTabMatches.map(({ tab, count }) => (
                  <button key={tab.id} type="button" onClick={() => switchTab(tab.id)}>
                    {tab.title || tab.name} <small>{count}</small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Toast */}
        {toast ? (
          <div className="karli-doc-toast" key={toast.id} role="status">
            {toast.busy ? <span className="karli-doc-spinner" /> : null}
            <span>{toast.text}</span>
            {toast.undoTabs ? (
              <button type="button" onClick={() => undoKarliEdit(toast.undoTabs!)}>Undo</button>
            ) : null}
          </div>
        ) : null}

      </div>
    </div>
  );
}

/* ---------------------------------- pieces ---------------------------------- */

function BubbleMark({
  editor,
  mark,
  label,
  onRun,
  children,
}: {
  editor: Editor;
  mark: string;
  label: string;
  onRun: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="karli-doc-bubble-icon"
      title={label}
      aria-label={label}
      aria-pressed={editor.isActive(mark)}
      data-active={editor.isActive(mark) ? "true" : "false"}
      onClick={onRun}
    >
      {children}
    </button>
  );
}

function slashIcon(id: string): React.ReactNode {
  const size = 17;
  switch (id) {
    case "ai-ask": return <KarliMark size={20} />;
    case "ai-continue": return <PenNib size={size} />;
    case "ai-summary": return <Article size={size} />;
    case "ai-actions": return <ListChecks size={size} />;
    case "ai-brainstorm": return <Lightbulb size={size} />;
    case "ai-outline": return <TreeStructure size={size} />;
    case "p": return <TextT size={size} />;
    case "h1": return <TextHOne size={size} />;
    case "h2": return <TextHTwo size={size} />;
    case "h3": return <TextHThree size={size} />;
    case "h4": return <TextHFour size={size} />;
    case "ul": return <ListBullets size={size} />;
    case "ol": return <ListNumbers size={size} />;
    case "check": return <CheckSquare size={size} />;
    case "quote": return <Quotes size={size} />;
    case "code": return <CodeBlock size={size} />;
    case "table": return <TableIcon size={size} />;
    case "hr": return <Minus size={size} />;
    case "date": return <CalendarBlank size={size} />;
    case "br": return <ArrowElbowDownLeft size={size} />;
    default: return <TextT size={size} />;
  }
}

function SlashMenu({
  items,
  index,
  style,
  header,
  footer,
  onPick,
  onHover,
  menuRef,
  grouped = true,
}: {
  menuRef?: React.RefObject<HTMLDivElement | null>;
  grouped?: boolean;
  items: SlashItem[];
  index: number;
  style?: React.CSSProperties;
  header?: string;
  footer?: string;
  onPick: (item: SlashItem) => void;
  onHover?: (index: number) => void;
}): React.ReactElement {
  const ownRef = React.useRef<HTMLDivElement>(null);
  const listRef = menuRef ?? ownRef;
  React.useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);
  let lastGroup = "";
  return (
    <div className="karli-doc-menu karli-doc-slash" style={style} role="listbox" aria-label="Insert a block" onMouseDown={(e) => e.preventDefault()} ref={listRef}>
      {header ? <div className="karli-doc-menu-hint">{header}</div> : null}
      {items.map((item, i) => {
        const showGroup = grouped && item.group !== lastGroup;
        lastGroup = item.group;
        return (
          <React.Fragment key={item.id}>
            {showGroup ? <div className="karli-doc-menu-label">{item.group}</div> : null}
            <button
              type="button"
              role="option"
              className="karli-doc-slash-item"
              aria-selected={i === index}
              data-active={i === index ? "true" : "false"}
              data-group={item.group}
              onMouseEnter={() => onHover?.(i)}
              onClick={() => onPick(item)}
            >
              <span className="karli-doc-slash-tile" aria-hidden="true">{slashIcon(item.id)}</span>
              <span className="karli-doc-slash-text">
                <span className="karli-doc-slash-label">{item.label}</span>
                {item.description ? <span className="karli-doc-slash-desc">{item.description}</span> : null}
              </span>
              {item.hint ? <kbd>{item.hint}</kbd> : null}
            </button>
          </React.Fragment>
        );
      })}
      {footer ? <div className="karli-doc-menu-hint karli-doc-menu-hint-foot">{footer}</div> : null}
    </div>
  );
}

function TemplateMore({ onPick }: { onPick: (tpl: (typeof DOC_TEMPLATES)[number]) => void }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".karli-doc-more-wrap")) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  return (
    <span className="karli-doc-more-wrap">
      <button type="button" className="karli-doc-chip" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        More <CaretDown size={11} weight="bold" />
      </button>
      {open ? (
        <div className="karli-doc-menu karli-doc-more-menu" role="menu">
          {DOC_TEMPLATES.slice(6).map((tpl) => (
            <button key={tpl.id} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(tpl); }}>
              {tpl.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}

function FontPanel({
  settings,
  onChange,
  onBack,
}: {
  settings: DocSettings;
  onChange: (patch: Partial<DocSettings>) => void;
  onBack?: () => void;
}): React.ReactElement {
  const [target, setTarget] = React.useState<"all" | "headings" | "body">("all");
  const current =
    target === "body" ? settings.bodyFont : target === "headings" ? settings.headingFont : settings.headingFont === settings.bodyFont ? settings.headingFont : null;
  const pick = (id: DocFontId) => {
    if (target === "all") onChange({ headingFont: id, bodyFont: id });
    else if (target === "headings") onChange({ headingFont: id });
    else onChange({ bodyFont: id });
  };
  const isDefault =
    settings.headingFont === DEFAULT_DOC_SETTINGS.headingFont && settings.bodyFont === DEFAULT_DOC_SETTINGS.bodyFont;
  return (
    <div className="karli-doc-menu karli-doc-font" role="dialog" aria-label="Font">
      {onBack ? (
        <button type="button" className="karli-doc-font-back" onClick={onBack}>
          <CaretLeft size={12} weight="bold" /> Font
        </button>
      ) : null}
      <div className="karli-doc-seg karli-doc-seg-full" role="tablist">
        {(["all", "headings", "body"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={target === t} data-active={target === t ? "true" : "false"} onClick={() => setTarget(t)}>
            {t === "all" ? "All" : t === "headings" ? "Headings" : "Body"}
          </button>
        ))}
      </div>
      <div className="karli-doc-font-tiles">
        {DOC_FONT_OPTIONS.filter((o) => !o.device).map((o) => (
          <button
            key={o.id}
            type="button"
            className="karli-doc-font-tile"
            data-active={current === o.id ? "true" : "false"}
            style={{ fontFamily: fontStack(o.id) }}
            onClick={() => pick(o.id)}
          >
            <span>Aa</span>
            <small>{o.label}</small>
          </button>
        ))}
      </div>
      <div className="karli-doc-menu-label">Device fonts</div>
      {DOC_FONT_OPTIONS.filter((o) => o.device).map((o) => (
        <button key={o.id} type="button" role="menuitemradio" aria-checked={current === o.id} style={{ fontFamily: fontStack(o.id) }} onClick={() => pick(o.id)}>
          {o.label}
          {current === o.id ? <Check size={13} weight="bold" /> : null}
        </button>
      ))}
      <div className="karli-doc-menu-sep" />
      <div className="karli-doc-menu-foot">
        <span>Changes it for everyone</span>
        {!isDefault ? (
          <button type="button" className="karli-doc-text-btn" onClick={() => onChange({ headingFont: DEFAULT_DOC_SETTINGS.headingFont, bodyFont: DEFAULT_DOC_SETTINGS.bodyFont })}>
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}
