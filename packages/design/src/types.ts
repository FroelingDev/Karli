/** Layout guide drawn by the canvas over an artboard (never exported into markup). */
export interface DesignGuide {
  kind: "columns" | "rows" | "grid";
  /** Column/row count for stretch/aligned guides (defaults to 12 for columns, 8 for rows). */
  count?: number;
  /** Gap between tracks in px (defaults to 24). */
  gutter?: number;
  /** Outer inset margin in px (defaults to 40 for columns, 0 for rows). */
  margin?: number;
  /** Cell size in px for `grid` guides (defaults to 8). */
  size?: number;
  /** Optional RGBA/hex color override (defaults to soft rose/emerald at 12% opacity). */
  color?: string;
  hidden?: boolean;
}

export interface DesignPage {
  id: string;
  name: string;
}

export interface DesignBoard {
  id: string;
  title: string;
  pageId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Live HTML markup rendered inside the artboard's sealed iframe. */
  html: string;
  /** Optional per-artboard CSS scoped to this artboard. */
  css?: string;
  /** Frame corner radius in px (e.g. 12 for cards, 36 for phones). */
  radius?: number;
  /** Artboard base background fill (defaults to var(--ds-bg) / #ffffff). */
  background?: string;
  /** `"fill"` marks a fluid web page that expands & scrolls in Play / Focused view. */
  expand?: "fill";
  /** Marks an interactive artboard (working controls/navigation) — shows interactive badge & Play CTA. */
  isInteractive?: boolean;
  /** When true, prevents moving or deleting the artboard until unlocked. */
  locked?: boolean;
  guides?: DesignGuide[];
}

export type DesignNoteKind = "sticky" | "title" | "text" | "rect" | "oval" | "arrow";

export interface DesignNote {
  id: string;
  pageId: string;
  kind: DesignNoteKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  color?: string;
  strokeColor?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  locked?: boolean;
  /** For `arrow` notes: world endpoints or optional semantic artboard connections. */
  fromX?: number;
  fromY?: number;
  toX?: number;
  toY?: number;
  fromBoardId?: string;
  toBoardId?: string;
}

/** Shared CSS custom properties injected into every artboard iframe. */
export interface DesignTokens {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accentInk: string;
  border: string;
  radius: number;
  fontDisplay: string;
  fontBody: string;
  fontMono: string;
}

export type DesignLaunch =
  | { view: "canvas"; pageId?: string }
  | { view: "focused"; boardId: string };

export interface DesignCanvas {
  v: 1;
  revision: number;
  title: string;
  pages: DesignPage[];
  activePageId: string;
  launch: DesignLaunch;
  boards: Record<string, DesignBoard>;
  /** Board ids back-to-front. */
  order: string[];
  notes: Record<string, DesignNote>;
  tokens: DesignTokens;
  sharedCss: string;
}

/** Runtime health & view report sent back from the open Design Studio. */
export interface DesignBoardCheck {
  boardId: string;
  title: string;
  status: "ok" | "error";
  errors: string[];
  overflowX?: boolean;
  overflowY?: boolean;
  navTargets?: string[];
  textPreview?: string;
}

export interface DesignCheck {
  revision: number;
  at: number;
  mode: "canvas" | "focused";
  activePageId: string;
  selectedBoardIds: string[];
  selectedElement?: {
    boardId: string;
    tag: string;
    text: string;
    selector: string;
  } | null;
  boards: Record<string, DesignBoardCheck>;
}

/** Atomic operations accepted by `applyDesignOps` / `karli_design_update`. */
export type DesignOp =
  | {
      op: "set_meta";
      title?: string;
      launch?: DesignLaunch;
      sharedCss?: string;
      tokens?: Partial<DesignTokens>;
      activePageId?: string;
    }
  | {
      op: "add_page";
      id?: string;
      name: string;
      activate?: boolean;
    }
  | {
      op: "rename_page";
      id: string;
      name: string;
    }
  | {
      op: "delete_page";
      id: string;
    }
  | {
      op: "set_board";
      id?: string;
      title: string;
      pageId?: string;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      html: string;
      css?: string;
      radius?: number;
      background?: string;
      expand?: "fill" | null;
      isInteractive?: boolean;
      locked?: boolean;
      guides?: DesignGuide[];
    }
  | {
      op: "update_board";
      id: string;
      title?: string;
      pageId?: string;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      html?: string;
      css?: string;
      radius?: number | null;
      background?: string | null;
      expand?: "fill" | null;
      isInteractive?: boolean;
      locked?: boolean;
      guides?: DesignGuide[];
    }
  | {
      op: "str_replace_board";
      id: string;
      field?: "html" | "css";
      old: string;
      new: string;
    }
  | {
      op: "delete_board";
      id: string;
    }
  | {
      op: "reorder_boards";
      order: string[];
    }
  | {
      op: "set_note";
      id?: string;
      pageId?: string;
      kind?: DesignNoteKind;
      x: number;
      y: number;
      w?: number;
      h?: number;
      text?: string;
      color?: string;
      strokeColor?: string;
      fontSize?: number;
      bold?: boolean;
      italic?: boolean;
      locked?: boolean;
      fromX?: number;
      fromY?: number;
      toX?: number;
      toY?: number;
      fromBoardId?: string;
      toBoardId?: string;
    }
  | {
      op: "update_note";
      id: string;
      pageId?: string;
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      text?: string;
      color?: string;
      strokeColor?: string;
      fontSize?: number;
      bold?: boolean;
      italic?: boolean;
      locked?: boolean;
      fromX?: number;
      fromY?: number;
      toX?: number;
      toY?: number;
      fromBoardId?: string | null;
      toBoardId?: string | null;
    }
  | {
      op: "delete_note";
      id: string;
    };

export interface ArtboardPreset {
  id: string;
  label: string;
  category: "web" | "mobile" | "social" | "print" | "component";
  w: number;
  h: number;
  radius?: number;
  expand?: "fill";
  hint: string;
}

export interface DetectedNavLink {
  fromBoardId: string;
  toBoardId: string;
  label: string;
}
