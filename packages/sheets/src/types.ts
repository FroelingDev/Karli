/**
 * The stored workbook: `artifact.uiState.workbook`. Plain JSON so it syncs like every other
 * studio's state. Values are what people typed (numbers, text, booleans, formulas); what
 * formulas come to is worked out on load by the calc engine and never stored.
 */

export type StandardHue = "gray" | "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "purple" | "magenta";
export type StandardShade = 100 | 200 | 300 | 400 | 600 | 800;

export type SheetColor =
  | { kind: "none" }
  | { kind: "standard"; hue: StandardHue; shade: StandardShade }
  | { kind: "rgb"; hex: string };

export type BorderStyle = "thin" | "medium" | "thick" | "dashed" | "dotted" | "double";
export type BorderLine = { kind: "none" } | { kind: "line"; style: BorderStyle; color: SheetColor };

export interface CellFont {
  bold?: boolean;
  italic?: boolean;
  underline?: "none" | "single" | "double";
  strikethrough?: boolean;
  size?: number;
  color?: SheetColor;
}

export interface CellAlignment {
  horizontal?: "general" | "left" | "center" | "right";
  vertical?: "top" | "center" | "bottom";
  wrap?: "overflow" | "wrap" | "clip";
}

export interface CellBorders {
  top?: BorderLine;
  right?: BorderLine;
  bottom?: BorderLine;
  left?: BorderLine;
}

/** How a cell looks. Only what differs from a never-formatted cell is stored. */
export interface CellFormat {
  font?: CellFont;
  alignment?: CellAlignment;
  fillColor?: SheetColor;
  numberFormat?: { pattern: string };
  border?: CellBorders;
}

/** One stored cell. */
export interface CellRecord {
  /** A typed value: number (dates and times are serial numbers), text or boolean. */
  v?: number | string | boolean;
  /** A formula, with its leading `=`. Wins over `v`. */
  f?: string;
  /** Rich text: words that look unlike the rest of their cell, as limited Markdown. */
  md?: string;
  /** Looks. */
  s?: CellFormat;
  /** Cell control: a dropdown id, or a checkbox. */
  dd?: string;
  cb?: true;
}

export interface DropdownOption {
  optionId: string;
  label: string;
  color: SheetColor;
}

export interface Dropdown {
  id: string;
  options: DropdownOption[];
  allowsSeveral?: boolean;
}

export interface CellTable {
  id: string;
  /** `A:G` */
  columns: string;
  /** `1` or `1:2` */
  headerRows: string;
  /** `9` or null */
  footerRows: string | null;
}

export interface RowColGroup {
  start: number;
  end: number;
  collapsed: boolean;
}

export type SheetChartType = "column" | "bar" | "line" | "area" | "pie" | "donut";

export interface SheetChart {
  id: string;
  type: SheetChartType;
  title?: string;
  /** A1 data range, e.g. `A1:C8`. First column is categories, remaining columns are numeric series. */
  range: string;
  /** Position & size in unzoomed grid px (defaults to auto-placed beside the data range). */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  stacked?: boolean;
  showLegend?: boolean;
}

export type ConditionalFormatKind =
  | "greaterThan"
  | "lessThan"
  | "between"
  | "equals"
  | "notEquals"
  | "contains"
  | "notContains"
  | "isEmpty"
  | "notEmpty"
  | "colorScale"
  | "dataBar";

export interface ConditionalFormatRule {
  id: string;
  /** One or more A1 ranges this rule applies to, e.g. `["B2:B20"]`. */
  ranges: string[];
  kind: ConditionalFormatKind;
  value?: number | string;
  value2?: number | string;
  fillColor?: SheetColor;
  textColor?: SheetColor;
  bold?: boolean;
  /** For `colorScale`: low -> high gradient colors. */
  minColor?: SheetColor;
  maxColor?: SheetColor;
  /** For `dataBar`: bar fill color. */
  barColor?: SheetColor;
}

export interface ColumnFilterCriteria {
  /** Display values hidden by this column filter. */
  hiddenValues?: string[];
  /** Optional case-insensitive substring match. */
  textContains?: string;
}

export interface SheetFilter {
  /** A1 range including header row, e.g. `A1:F40`. */
  range: string;
  /** Keyed by 0-based sheet column index (as string). */
  columns: Record<string, ColumnFilterCriteria>;
}

export interface SheetData {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  /** Keyed by `row:col`, 0-based. */
  cells: Record<string, CellRecord>;
  colWidths?: Record<string, number>;
  rowHeights?: Record<string, number>;
  /** A1 ranges, e.g. `A1:B2`. */
  merges?: string[];
  /** Number of frozen rows / columns from the top / left. */
  frozenRows?: number;
  frozenCols?: number;
  gridlinesHidden?: boolean;
  hidden?: boolean;
  tables?: CellTable[];
  rowGroups?: RowColGroup[];
  colGroups?: RowColGroup[];
  tabColor?: SheetColor;
  charts?: SheetChart[];
  conditionalFormats?: ConditionalFormatRule[];
  filter?: SheetFilter;
}

export interface NamedRange {
  name: string;
  /** `Q1!B2:B9` */
  range: string;
}

export interface Workbook {
  v: 1;
  revision: number;
  locale: string;
  timeZone: string | null;
  sheets: SheetData[];
  namedRanges?: NamedRange[];
  dropdowns?: Record<string, Dropdown>;
  /** Monotonic counter for ids. */
  seq?: number;
}

/* ------------------------------------------------------------------ values */

export type ErrorCode =
  | "#NULL!"
  | "#DIV/0!"
  | "#VALUE!"
  | "#REF!"
  | "#NAME?"
  | "#NUM!"
  | "#N/A"
  | "#ERROR!"
  | "#SPILL!"
  | "#CALC!"
  | "#TIMEOUT!";

export interface CellError {
  error: ErrorCode;
  /** Why, in a sentence, when known. */
  why?: string;
}

/** What a cell comes to: blank, a number, text, a boolean or an error. */
export type Scalar = number | string | boolean | null | CellError;

export function isError(v: unknown): v is CellError {
  return typeof v === "object" && v !== null && "error" in v && typeof (v as CellError).error === "string";
}

export function err(code: ErrorCode, why?: string): CellError {
  return why ? { error: code, why } : { error: code };
}
