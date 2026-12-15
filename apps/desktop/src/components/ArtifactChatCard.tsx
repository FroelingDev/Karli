import * as React from "react";
import type { Artifact, ArtifactCategory } from "@karli/protocol";
import { inferArtifactCategory } from "@karli/artifacts";
import { renderCategoryIcon } from "./ArtifactsPage.js";
import { MarkdownMessage } from "./MarkdownMessage.js";
import { SlideView } from "./studios/slidesDom.js";
import {
  createDefaultDeck,
  isLegacySlidesTemplate,
  migrateLegacySlides,
  parseDeck,
} from "./studios/slidesModel.js";
import {
  parseWhiteboardDocument,
  serializeWhiteboardPageToSvg,
} from "./studios/whiteboardTypes.js";

/**
 * Chat card for an artifact Karli created or updated: a live, read-only preview of the
 * artifact's content that fades out at the bottom, with a footer naming it. Clicking anywhere
 * on the card opens the artifact. The preview is inert (no scripts, no pointer events).
 */
export interface ArtifactChatCardProps {
  artifact: Artifact;
  /** Footer subtitle override, e.g. "Updated to v4". Defaults to the artifact type. */
  meta?: string;
  onOpen: (artifact: Artifact) => void;
}

export const ARTIFACT_CATEGORY_LABEL: Record<ArtifactCategory, string> = {
  docs: "Document",
  slides: "Slides",
  sheets: "Spreadsheet",
  design: "Design",
  "design-system": "Design system",
  data: "Data",
  whiteboard: "Whiteboard",
  "video-editing": "Video",
  app: "App",
};

export function ArtifactChatCard({ artifact, meta, onOpen }: ArtifactChatCardProps): React.ReactElement {
  const category = inferArtifactCategory(artifact);
  const typeLabel = ARTIFACT_CATEGORY_LABEL[category] ?? "Artifact";
  const title = displayTitle(artifact, category);
  const empty = isPreviewEmpty(artifact, category);
  const subtitle = meta
    ? title.toLowerCase() === typeLabel.toLowerCase()
      ? meta
      : `${typeLabel} · ${meta}`
    : title.toLowerCase() === typeLabel.toLowerCase()
      ? empty
        ? "Blank canvas"
        : "Interactive studio"
      : typeLabel;
  return (
    <button
      type="button"
      className="karli-acard-card"
      data-category={category}
      data-empty={empty ? "true" : undefined}
      onClick={() => onOpen(artifact)}
      aria-label={`Open ${title}`}
    >
      <div className="karli-acard-preview" data-empty={empty ? "true" : undefined} aria-hidden="true">
        <ArtifactPreviewBody artifact={artifact} category={category} />
      </div>
      <div className="karli-acard-footer">
        <span className="karli-acard-tile">{renderCategoryIcon(category, 19)}</span>
        <span className="karli-acard-text">
          <span className="karli-acard-title">{title}</span>
          <span className="karli-acard-meta">{subtitle}</span>
        </span>
        <span className="karli-acard-open-pill" aria-hidden="true">
          Open ↗
        </span>
      </div>
    </button>
  );
}

const UNTITLED = /^untitled( document| whiteboard)?$/i;

function activeDocTab(artifact: Artifact): DocTabLike | undefined {
  const rawTabs = artifact.uiState?.docTabs;
  const tabs = Array.isArray(rawTabs) ? (rawTabs as DocTabLike[]) : [];
  const activeId = artifact.uiState?.activeDocTabId;
  return tabs.find((t) => t.id === activeId) ?? tabs[0];
}

/** The doc's own heading beats a placeholder "Untitled" artifact name. */
function displayTitle(artifact: Artifact, category: ArtifactCategory): string {
  if (category === "docs" && UNTITLED.test(artifact.title.trim())) {
    const tabTitle = activeDocTab(artifact)?.title;
    if (typeof tabTitle === "string" && tabTitle.trim()) return tabTitle.trim();
  }
  return artifact.title;
}

function isPreviewEmpty(artifact: Artifact, category: ArtifactCategory): boolean {
  if (category === "whiteboard") {
    const doc = parseWhiteboardDocument(artifact.uiState);
    const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
    return !page || page.elements.length === 0;
  }
  return false;
}

function ArtifactPreviewBody({
  artifact,
  category,
}: {
  artifact: Artifact;
  category: ArtifactCategory;
}): React.ReactElement {
  switch (category) {
    case "docs":
      return <DocPreview artifact={artifact} />;
    case "whiteboard":
      return <WhiteboardPreview artifact={artifact} />;
    case "sheets":
      return <SheetPreview artifact={artifact} />;
    case "data":
      return <DataPreview artifact={artifact} />;
    case "slides":
      if (parseDeck(artifact.uiState) || !artifact.sourceCode.trim() || isLegacySlidesTemplate(artifact.sourceCode)) {
        return <SlidesPreview artifact={artifact} />;
      }
      return <HtmlPreview artifact={artifact} />;
    default:
      if (artifact.kind === "html" || artifact.kind === "svg") {
        return <HtmlPreview artifact={artifact} />;
      }
      if (artifact.kind === "markdown") {
        return (
          <div className="karli-acard-doc">
            <MarkdownMessage text={artifact.sourceCode.slice(0, 4000)} />
          </div>
        );
      }
      return <SnippetPreview artifact={artifact} category={category} />;
  }
}

/* ------------------------------------------------------------------ Docs */

interface DocTabLike {
  id?: unknown;
  title?: unknown;
  html?: unknown;
}

const ALLOWED_DOC_TAGS = new Set([
  "h1", "h2", "h3", "h4", "p", "ul", "ol", "li", "blockquote", "strong", "b", "em", "i",
  "u", "s", "code", "pre", "hr", "br", "table", "thead", "tbody", "tr", "th", "td", "a", "mark",
]);
const MAX_DOC_BLOCKS = 24;

/** Converts editor HTML into a tag-allow-listed React tree: no attributes, scripts or media. */
function htmlToSafeReact(html: string): React.ReactNode[] {
  if (typeof DOMParser === "undefined") return [];
  const body = new DOMParser().parseFromString(html, "text/html").body;
  let key = 0;
  const walk = (node: Node): React.ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const children = Array.from(el.childNodes).map(walk);
    if (!ALLOWED_DOC_TAGS.has(tag)) {
      return children.length ? <React.Fragment key={key++}>{children}</React.Fragment> : null;
    }
    if (tag === "hr" || tag === "br") return React.createElement(tag, { key: key++ });
    // Links render as plain styled text: the preview is not interactive.
    const rendered = tag === "a" ? "span" : tag;
    return React.createElement(rendered, { key: key++ }, ...children);
  };
  return Array.from(body.childNodes).slice(0, MAX_DOC_BLOCKS).map(walk);
}

function DocPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  const tab = activeDocTab(artifact);
  const html = typeof tab?.html === "string" ? tab.html : "";
  const title =
    typeof tab?.title === "string" && tab.title.trim() ? tab.title : artifact.title;
  const nodes = React.useMemo(() => (html ? htmlToSafeReact(html) : []), [html]);

  return (
    <div className="karli-acard-doc">
      <h1 className="karli-acard-doc-title">{title}</h1>
      {nodes.length > 0 ? (
        nodes
      ) : artifact.sourceCode.trim() ? (
        <MarkdownMessage text={artifact.sourceCode.slice(0, 4000)} />
      ) : (
        <p className="karli-acard-empty">Empty document</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ Whiteboard */

function useIsDarkTheme(): boolean {
  const read = () => {
    if (typeof document === "undefined") return true;
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light") return false;
    if (attr === "dark") return true;
    return !window.matchMedia?.("(prefers-color-scheme: light)").matches;
  };
  const [dark, setDark] = React.useState(read);
  React.useEffect(() => {
    const update = () => setDark(read());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    mq?.addEventListener?.("change", update);
    return () => {
      observer.disconnect();
      mq?.removeEventListener?.("change", update);
    };
  }, []);
  return dark;
}

function WhiteboardPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  const dark = useIsDarkTheme();
  const { src, empty } = React.useMemo(() => {
    const doc = parseWhiteboardDocument(artifact.uiState);
    const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
    if (!page || page.elements.length === 0) return { src: "", empty: true };
    const svg = serializeWhiteboardPageToSvg(page, dark);
    return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, empty: false };
  }, [artifact.uiState, dark]);

  return (
    <div className="karli-acard-board" data-empty={empty ? "true" : undefined}>
      {empty ? (
        <span className="karli-acard-empty-pill">Blank canvas · Click to sketch</span>
      ) : (
        <img src={src} alt="" draggable={false} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Sheets */

interface FortuneCell {
  r: number;
  c: number;
  v?: { v?: unknown; m?: unknown } | string | number | null;
}

function cellText(cell: FortuneCell): string {
  const v = cell.v;
  if (v === null || v === undefined) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (v.m !== undefined && v.m !== null) return String(v.m);
  if (v.v !== undefined && v.v !== null) return String(v.v);
  return "";
}

function SheetPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  const ROWS = 9;
  const COLS = 6;
  const grid = React.useMemo(() => {
    const sheets = artifact.uiState?.fortuneSheets;
    const first = Array.isArray(sheets) ? (sheets[0] as { celldata?: FortuneCell[] }) : undefined;
    const out: string[][] = Array.from({ length: ROWS }, () => Array<string>(COLS).fill(""));
    for (const cell of first?.celldata ?? []) {
      if (cell.r < ROWS && cell.c < COLS) out[cell.r]![cell.c] = cellText(cell);
    }
    return out;
  }, [artifact.uiState]);

  return (
    <table className="karli-acard-sheet">
      <thead>
        <tr>
          <th />
          {Array.from({ length: COLS }, (_, c) => (
            <th key={c}>{String.fromCharCode(65 + c)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.map((row, r) => (
          <tr key={r}>
            <th>{r + 1}</th>
            {row.map((text, c) => (
              <td key={c}>{text}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------------ Data */

interface DataPointLike {
  label?: unknown;
  actual?: unknown;
  target?: unknown;
}

function DataPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  const raw = artifact.uiState?.points;
  const points = (Array.isArray(raw) ? (raw as DataPointLike[]) : [])
    .map((p) => ({
      label: typeof p.label === "string" ? p.label : "",
      actual: typeof p.actual === "number" ? p.actual : 0,
      target: typeof p.target === "number" ? p.target : 0,
    }))
    .slice(0, 12);
  if (points.length === 0) return <SnippetPreview artifact={artifact} category="data" />;
  const max = Math.max(1, ...points.map((p) => Math.max(p.actual, p.target)));
  return (
    <div className="karli-acard-data">
      <div className="karli-acard-bars">
        {points.map((p, i) => (
          <div key={i} className="karli-acard-bar-col">
            <span className="karli-acard-bar" style={{ height: `${(p.actual / max) * 100}%` }} />
            <span
              className="karli-acard-bar"
              data-kind="target"
              style={{ height: `${(p.target / max) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="karli-acard-bar-labels">
        {points.map((p, i) => (
          <span key={i}>{p.label}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Slides */

function SlidesPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  const deck = React.useMemo(
    () =>
      parseDeck(artifact.uiState) ??
      migrateLegacySlides(artifact.uiState, artifact.title) ??
      createDefaultDeck(artifact.title),
    [artifact.uiState, artifact.title],
  );
  const first = deck.slides[0];
  return (
    <div className="karli-acard-slides">
      {first ? (
        <SlideView slideId={first.id} html={first.html} css={deck.css} size={deck.size} width={deck.size === "4:3" ? 300 : 400} mode="thumb" className="karli-acard-slide" />
      ) : (
        <p className="karli-acard-empty">Empty deck</p>
      )}
      {deck.slides.length > 1 ? <span className="karli-acard-slides-count">{deck.slides.length} slides</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------- HTML/SVG */

function HtmlPreview({ artifact }: { artifact: Artifact }): React.ReactElement {
  return (
    <div className="karli-acard-frame">
      {/* sandbox="" disables scripts, forms, popups and same-origin access. */}
      <iframe
        title=""
        sandbox=""
        srcDoc={artifact.sourceCode}
        tabIndex={-1}
        loading="lazy"
      />
    </div>
  );
}

/* --------------------------------------------------------------- Fallback */

function SnippetPreview({
  artifact,
  category,
}: {
  artifact: Artifact;
  category: ArtifactCategory;
}): React.ReactElement {
  const snippet = artifact.sourceCode
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
  return (
    <div className="karli-acard-snippet">
      <span className="karli-acard-snippet-icon">{renderCategoryIcon(category, 34)}</span>
      {snippet ? <p>{snippet}</p> : null}
    </div>
  );
}
