/**
 * A Data artifact: `artifact.uiState.dashboard`. Plain JSON documents, the way Claude's Data
 * type keeps its store — a page (HTML files whose scripts draw), the datasets its numbers come
 * from, filter defaults and a look. Every number on the page names the dataset it came from.
 */

/** One row of data: cells by column. */
export type Row = Record<string, unknown>;

/** A file Karli or the person attached: its whole text is kept with the dashboard. */
export interface FileSource {
  kind: "file";
  /** The file's name as people know it (`signups.csv`). */
  name: string;
  format: "csv" | "tsv" | "json" | "text";
  text: string;
}

/** Read live from a Karli Sheets artifact: the first row of the range names the columns. */
export interface SheetSource {
  kind: "sheet";
  artifactId: string;
  /** Sheet name; the first sheet when left out. */
  sheet?: string;
  /** `A1:F200`; the sheet's filled range when left out. */
  range?: string;
}

/** Rows people save on the page (ticks, notes, targets), kept in `saved[path]`. */
export interface StoreSource {
  kind: "store";
  path: string;
}

export type Source = FileSource | SheetSource | StoreSource;

export interface Dataset {
  /** A few words that stand alone in the Sources list. */
  title: string;
  /** One short sentence on what the source is. */
  description?: string;
  /** https address of the source's own sheet, file or table. */
  link?: string;
  source: Source;
  /** When and by whom a file was last written (ISO time with hour and offset). */
  updated?: { at: string; by: string };
  /** A file that can't be live, or that people want kept as it is. */
  fixed?: boolean;
  /** Warn readers when the data is older than this. */
  staleAfterHours?: number;
}

export interface LookTheme {
  ground?: string;
  card?: string;
  text?: string;
  muted?: string;
  border?: string;
  good?: string;
  warning?: string;
  bad?: string;
  charts?: string[];
}

/** A person's own style changes, drawn over the look. */
export interface LookTweaks {
  /** Chart colours from a ready-made look; `own` keeps the look's own. */
  palette?: "Clay" | "Ocean" | "Meadow" | "own" | null;
  /** A white page in light mode. */
  page?: "white" | null;
  font?: "serif" | "mono" | null;
  /** Corner radius in px, 0–32. */
  corners?: number | null;
  size?: "smaller" | "larger" | null;
}

export interface Look {
  system?: { name: string; url?: string };
  light?: LookTheme;
  dark?: LookTheme;
  corners?: string;
  sizes?: { caption?: string; body?: string; heading?: string; title?: string };
  fonts?: { text?: string; display?: string };
  tweaks?: LookTweaks;
}

/** What the open page reported about itself the last time it ran. */
export interface DashCheck {
  /** ISO time. */
  at: string;
  /** Revision of the dashboard the page ran. */
  revision: number;
  status: "checking" | "still_loading" | "passed" | "failed";
  /** What threw or looks wrong, and where (nearest data-draw or id). */
  page: Array<{ problem: string; where?: string }>;
  /** Marks that match nothing, or numbers that differ from their cell or calc. */
  marks: Array<{ problem: string; source: string; field?: string; where?: string; shown?: string; value?: unknown }>;
  /** Each source's status as the page loaded it. */
  sources: Record<string, { status: string; rows?: number; message?: string }>;
  /** What the page shows, as text with ids and marks, scripts and styles left out. */
  shows?: string;
  width?: number;
  filters?: Record<string, unknown>;
}

export interface Dashboard {
  v: 1;
  /** Bumped by every change; a Karli update names the revision it read. */
  revision: number;
  meta: { title: string; lang?: string };
  /** Filter defaults: `{name: value}`. */
  params: Record<string, unknown>;
  look?: Look;
  datasets: Record<string, Dataset>;
  /** `index.html` is the page; other names are scripts and stylesheets it loads. */
  files: Record<string, { text: string }>;
  /** Saved rows for `store` sources: a row per document, keyed by its id. */
  saved: Record<string, Record<string, Row>>;
}

/** What a dataset loads as, for the page and for reads. */
export interface Loaded {
  status: "ok" | "error" | "missing" | "loading";
  /** Rows when the source is tabular, else whatever it holds. */
  data: unknown;
  columns: string[];
  message?: string;
  truncated?: boolean;
  /** `{rows, meta}` JSON files carry notes on how they were made. */
  meta?: unknown;
}
