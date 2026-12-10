import { Extension, Mark, mergeAttributes, type Editor } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/* ------------------------------------------------------------------------------------------ */
/* Comment anchors: the yellow highlight under commented text (Claude Docs `commentAnchor`).   */
/* ------------------------------------------------------------------------------------------ */

declare module "@tiptap/react" {
  interface Commands<ReturnType> {
    commentAnchor: {
      setCommentAnchor: (commentId: string) => ReturnType;
      unsetCommentAnchor: (commentId: string) => ReturnType;
    };
    selectionHold: {
      holdSelection: (from: number, to: number) => ReturnType;
      releaseSelection: () => ReturnType;
    };
    findReplace: {
      setFindQuery: (query: string, caseSensitive?: boolean) => ReturnType;
      setFindIndex: (index: number) => ReturnType;
      clearFind: () => ReturnType;
    };
  }
}

export const CommentAnchor = Mark.create({
  name: "commentAnchor",
  inclusive: false,
  excludes: "",
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-id"),
        renderHTML: (attrs) => ({ "data-comment-id": attrs.commentId as string }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "karli-doc-anchor" }), 0];
  },
  addCommands() {
    return {
      setCommentAnchor:
        (commentId) =>
        ({ commands }) =>
          commands.setMark(this.name, { commentId }),
      unsetCommentAnchor:
        (commentId) =>
        ({ tr, state, dispatch }) => {
          const type = state.schema.marks[this.name];
          if (!type) return false;
          state.doc.descendants((node, pos) => {
            for (const mark of node.marks) {
              if (mark.type === type && mark.attrs.commentId === commentId) {
                tr.removeMark(pos, pos + node.nodeSize, mark);
              }
            }
          });
          if (dispatch) dispatch(tr);
          return true;
        },
    };
  },
});

/* ------------------------------------------------------------------------------------------ */
/* Find and replace (Claude Docs FindInDocBar): decorations for every match + current match.   */
/* ------------------------------------------------------------------------------------------ */

export interface FindMatch {
  from: number;
  to: number;
}

interface FindState {
  query: string;
  caseSensitive: boolean;
  index: number;
  matches: FindMatch[];
  decorations: DecorationSet;
}

export const findPluginKey = new PluginKey<FindState>("karliFindReplace");

export function collectMatches(doc: PMNode, query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: FindMatch[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // Join the textblock so matches can cross mark boundaries.
    let text = "";
    const offsets: number[] = [];
    node.forEach((child, childOffset) => {
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i += 1) offsets.push(pos + 1 + childOffset + i);
        text += child.text;
      } else {
        offsets.push(-1);
        text += "￼";
      }
    });
    const hay = caseSensitive ? text : text.toLowerCase();
    let at = hay.indexOf(needle);
    while (at !== -1) {
      const start = offsets[at];
      const end = offsets[at + needle.length - 1];
      if (start !== undefined && end !== undefined && start >= 0 && end >= 0) {
        out.push({ from: start, to: end + 1 });
      }
      at = hay.indexOf(needle, at + Math.max(1, needle.length));
    }
    return false;
  });
  return out;
}

function buildDecorations(doc: PMNode, matches: FindMatch[], index: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map((m, i) =>
      Decoration.inline(m.from, m.to, {
        class: i === index ? "karli-doc-find-hit karli-doc-find-current" : "karli-doc-find-hit",
      }),
    ),
  );
}

export const FindReplace = Extension.create({
  name: "findReplace",
  addCommands() {
    return {
      setFindQuery:
        (query, caseSensitive = false) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(findPluginKey, { query, caseSensitive, index: 0 }));
          return true;
        },
      setFindIndex:
        (index) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(findPluginKey, { index }));
          return true;
        },
      clearFind:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(findPluginKey, { query: "", index: 0 }));
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findPluginKey,
        state: {
          init: () => ({
            query: "",
            caseSensitive: false,
            index: 0,
            matches: [],
            decorations: DecorationSet.empty,
          }),
          apply(tr, prev, _old, newState) {
            const meta = tr.getMeta(findPluginKey) as Partial<FindState> | undefined;
            if (!meta && !tr.docChanged) return prev;
            const query = meta?.query ?? prev.query;
            const caseSensitive = meta?.caseSensitive ?? prev.caseSensitive;
            const matches = collectMatches(newState.doc, query, caseSensitive);
            const rawIndex = meta?.index ?? prev.index;
            const index = matches.length === 0 ? 0 : ((rawIndex % matches.length) + matches.length) % matches.length;
            return {
              query,
              caseSensitive,
              index,
              matches,
              decorations: buildDecorations(newState.doc, matches, index),
            };
          },
        },
        props: {
          decorations(state) {
            return findPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

/* ------------------------------------------------------------------------------------------ */
/* Held selection: keeps the quoted text visibly selected while Ask/Comment cards have focus.  */
/* ------------------------------------------------------------------------------------------ */

const holdKey = new PluginKey<DecorationSet>("karliSelectionHold");

export const SelectionHold = Extension.create({
  name: "selectionHold",
  addCommands() {
    return {
      holdSelection:
        (from, to) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(holdKey, { from, to }));
          return true;
        },
      releaseSelection:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(holdKey, null));
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: holdKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, prev) {
            const meta = tr.getMeta(holdKey) as { from: number; to: number } | null | undefined;
            if (meta === null) return DecorationSet.empty;
            if (meta && meta.to > meta.from) {
              return DecorationSet.create(tr.doc, [
                Decoration.inline(meta.from, meta.to, { class: "karli-doc-held" }),
              ]);
            }
            return prev.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => holdKey.getState(state) ?? DecorationSet.empty,
        },
      }),
    ];
  },
});

/* ------------------------------------------------------------------------------------------ */
/* Slash menu ("/"): Claude Docs block labels, in the label-list order (inferred).             */
/* ------------------------------------------------------------------------------------------ */

export interface SlashItem {
  id: string;
  label: string;
  group: "Karli" | "Turn into" | "Insert";
  /** One-line explanation shown under the label, Notion style. */
  description?: string;
  hint?: string;
  keywords: string[];
  run: (editor: Editor) => void;
}

function todayLabel(): string {
  return new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: "p", label: "Normal text", group: "Turn into", description: "Plain paragraph text", hint: "⌘⌥0", keywords: ["paragraph", "text", "body"], run: (e) => { e.chain().focus().setParagraph().run(); } },
  { id: "h1", label: "Heading 1", group: "Turn into", description: "Big section heading", hint: "#", keywords: ["title", "h1"], run: (e) => { e.chain().focus().setHeading({ level: 1 }).run(); } },
  { id: "h2", label: "Heading 2", group: "Turn into", description: "Medium section heading", hint: "##", keywords: ["subtitle", "h2"], run: (e) => { e.chain().focus().setHeading({ level: 2 }).run(); } },
  { id: "h3", label: "Heading 3", group: "Turn into", description: "Small section heading", hint: "###", keywords: ["h3"], run: (e) => { e.chain().focus().setHeading({ level: 3 }).run(); } },
  { id: "h4", label: "Heading 4", group: "Turn into", description: "Smallest heading", keywords: ["h4"], run: (e) => { e.chain().focus().setHeading({ level: 4 }).run(); } },
  { id: "ul", label: "Bulleted list", group: "Turn into", description: "A simple bulleted list", hint: "-", keywords: ["bullet", "unordered", "ul"], run: (e) => { e.chain().focus().toggleBulletList().run(); } },
  { id: "ol", label: "Numbered list", group: "Turn into", description: "A list with numbers", hint: "1.", keywords: ["ordered", "number", "ol"], run: (e) => { e.chain().focus().toggleOrderedList().run(); } },
  { id: "check", label: "Checklist", group: "Turn into", description: "Track tasks with checkboxes", hint: "[ ]", keywords: ["todo", "task", "checkbox"], run: (e) => { e.chain().focus().toggleTaskList().run(); } },
  { id: "quote", label: "Quote", group: "Turn into", description: "Call out a quotation", hint: ">", keywords: ["blockquote", "citation"], run: (e) => { e.chain().focus().toggleBlockquote().run(); } },
  { id: "code", label: "Code block", group: "Turn into", description: "Code with monospace text", hint: "```", keywords: ["code", "snippet", "pre"], run: (e) => { e.chain().focus().toggleCodeBlock().run(); } },
  { id: "table", label: "Table", group: "Insert", description: "Rows and columns", keywords: ["grid", "rows", "columns"], run: (e) => { e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); } },
  { id: "hr", label: "Divider", group: "Insert", description: "Separate sections", hint: "---", keywords: ["separator", "line", "rule", "hr"], run: (e) => { e.chain().focus().setHorizontalRule().run(); } },
  { id: "date", label: "Date", group: "Insert", description: "Insert today’s date", keywords: ["today", "time", "calendar"], run: (e) => { e.chain().focus().insertContent(todayLabel()).run(); } },
  { id: "br", label: "Line break", group: "Insert", description: "New line, same block", hint: "⇧↵", keywords: ["newline", "break"], run: (e) => { e.chain().focus().setHardBreak().run(); } },
];

export function filterSlashItems(query: string, items: SlashItem[] = SLASH_ITEMS): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  // Rank: label prefix, then a word in the label, then anywhere in the label, then keywords.
  const score = (item: SlashItem): number => {
    const label = item.label.toLowerCase();
    if (label.startsWith(q)) return 0;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (label.includes(q)) return 2;
    if (item.keywords.some((k) => k.startsWith(q))) return 3;
    return -1;
  };
  return items.map((item, i) => ({ item, i, s: score(item) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.item);
}

/* ------------------------------------------------------------------------------------------ */
/* "Start with a layout" templates (Claude Docs DocStartRow).                                  */
/* ------------------------------------------------------------------------------------------ */

export interface DocTemplate {
  id: string;
  label: string;
  sections: string[];
}

export const DOC_TEMPLATES: DocTemplate[] = [
  { id: "meeting", label: "Meeting notes", sections: ["Attendees", "Agenda", "Notes", "Decisions", "Action items"] },
  { id: "plan", label: "Project plan", sections: ["Goal", "Scope", "Milestones", "Risks", "Owners"] },
  { id: "report", label: "Report", sections: ["Summary", "Findings", "Analysis", "Recommendations"] },
  { id: "proposal", label: "Proposal", sections: ["Problem", "Proposal", "Alternatives considered", "Cost", "Next steps"] },
  { id: "status", label: "Status update", sections: ["Highlights", "Progress", "Blockers", "Next week"] },
  { id: "spec", label: "Spec", sections: ["Background", "Goals", "Non-goals", "Design", "Open questions"] },
  { id: "howto", label: "How-to guide", sections: ["Before you start", "Steps", "Troubleshooting"] },
  { id: "process", label: "Process doc", sections: ["Purpose", "Roles", "Process", "Exceptions"] },
  { id: "brief", label: "Project brief", sections: ["Context", "Objective", "Audience", "Deliverables", "Timeline"] },
  { id: "study", label: "Study guide", sections: ["Key concepts", "Definitions", "Examples", "Practice questions"] },
  { id: "resume", label: "Résumé", sections: ["Summary", "Experience", "Education", "Skills"] },
  { id: "recap", label: "Project recap", sections: ["What we shipped", "What went well", "What to improve", "Metrics"] },
];

export function templateHtml(template: DocTemplate): string {
  return template.sections
    .map((section) =>
      section === "Action items"
        ? `<h2>${section}</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>`
        : `<h2>${section}</h2><p></p>`,
    )
    .join("");
}

/* ------------------------------------------------------------------------------------------ */
/* Document settings (fonts + width apply to everyone, stored in uiState.docSettings).         */
/* ------------------------------------------------------------------------------------------ */

export type DocFontId =
  | "sans"
  | "serif"
  | "mono"
  | "Arial"
  | "Courier New"
  | "Georgia"
  | "Helvetica"
  | "Times New Roman"
  | "Verdana";

export const DOC_FONT_OPTIONS: Array<{ id: DocFontId; label: string; device?: boolean }> = [
  { id: "sans", label: "Sans" },
  { id: "serif", label: "Serif" },
  { id: "mono", label: "Mono" },
  { id: "Arial", label: "Arial", device: true },
  { id: "Courier New", label: "Courier New", device: true },
  { id: "Georgia", label: "Georgia", device: true },
  { id: "Helvetica", label: "Helvetica", device: true },
  { id: "Times New Roman", label: "Times New Roman", device: true },
  { id: "Verdana", label: "Verdana", device: true },
];

export function fontStack(id: DocFontId): string {
  if (id === "sans") return "var(--doc-font-sans)";
  if (id === "serif") return "var(--doc-font-serif)";
  if (id === "mono") return "var(--doc-font-mono)";
  return `"${id}", var(--doc-font-sans)`;
}

/** Which family a font behaves like, for size/weight rules (serif body is 17px, mono 15px). */
export function fontKind(id: DocFontId): "sans" | "serif" | "mono" {
  if (id === "serif" || id === "Georgia" || id === "Times New Roman") return "serif";
  if (id === "mono" || id === "Courier New") return "mono";
  return "sans";
}

export interface DocSettings {
  headingFont: DocFontId;
  bodyFont: DocFontId;
  width: "default" | "wide";
}

export const DEFAULT_DOC_SETTINGS: DocSettings = {
  headingFont: "serif",
  bodyFont: "sans",
  width: "default",
};

export function readDocSettings(raw: unknown): DocSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_DOC_SETTINGS;
  const r = raw as Partial<DocSettings>;
  const valid = (v: unknown): v is DocFontId => DOC_FONT_OPTIONS.some((o) => o.id === v);
  return {
    headingFont: valid(r.headingFont) ? r.headingFont : DEFAULT_DOC_SETTINGS.headingFont,
    bodyFont: valid(r.bodyFont) ? r.bodyFont : DEFAULT_DOC_SETTINGS.bodyFont,
    width: r.width === "wide" ? "wide" : "default",
  };
}

export const DOC_ZOOM_STEPS = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];

export function countWords(text: string): number {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]+>/g, " ");
  // DOMParser documents are inert: no scripts run and no images load.
  const parsed = new DOMParser().parseFromString(
    html.replace(/<\/(p|h[1-6]|li|blockquote|pre|tr)>/g, "</$1>\n"),
    "text/html",
  );
  return (parsed.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}
