// ===== Cell & Sheet Types =====

export type CellKey = string; // "row,col" format

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  fontFamily?: string;
  fontSize?: number;
  /** Axis label customization */
  axisLabelFontSize?: number;
  axisLabelColor?: string;
  xAxisLabelRotation?: number; // degrees
  yAxisLabelRotation?: number; // degrees
  textColor?: string;
  bgColor?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  numberFormat?: string; // e.g. "#,##0.00", "0%", "mm/dd/yyyy"
  borderTop?: BorderStyle;
  borderRight?: BorderStyle;
  borderBottom?: BorderStyle;
  borderLeft?: BorderStyle;
  wrap?: boolean;
  textRotation?: number; // degrees (-90 to 90)
  indent?: number; // indent level (0-15)
  shrinkToFit?: boolean; // shrink text to fit cell width
}

// ===== Cell Styles / Named Presets =====

export interface NamedCellStyle {
  name: string;
  style: CellStyle;
  builtIn: boolean;
}

export const BUILT_IN_CELL_STYLES: NamedCellStyle[] = [
  { name: 'Normal', style: {}, builtIn: true },
  { name: 'Heading 1', style: { bold: true, fontSize: 16, bgColor: '#4472C4', textColor: '#ffffff' }, builtIn: true },
  { name: 'Heading 2', style: { bold: true, fontSize: 14, bgColor: '#5B9BD5', textColor: '#ffffff' }, builtIn: true },
  { name: 'Heading 3', style: { bold: true, fontSize: 12, bgColor: '#9DC3E6', textColor: '#1F3864' }, builtIn: true },
  { name: 'Heading 4', style: { bold: true, italic: true, fontSize: 12 }, builtIn: true },
  { name: 'Title', style: { bold: true, fontSize: 20, textColor: '#4472C4' }, builtIn: true },
  { name: 'Total', style: { bold: true, borderTop: { width: 1, color: '#4472C4', style: 'solid' }, borderBottom: { width: 2, color: '#4472C4', style: 'solid' } }, builtIn: true },
  { name: 'Good', style: { bgColor: '#C6EFCE', textColor: '#006100' }, builtIn: true },
  { name: 'Bad', style: { bgColor: '#FFC7CE', textColor: '#9C0006' }, builtIn: true },
  { name: 'Neutral', style: { bgColor: '#FFEB9C', textColor: '#9C5700' }, builtIn: true },
  { name: 'Input', style: { bgColor: '#FFCC99', textColor: '#3F3F76', borderTop: { width: 1, color: '#7F7F7F', style: 'solid' }, borderBottom: { width: 1, color: '#7F7F7F', style: 'solid' }, borderLeft: { width: 1, color: '#7F7F7F', style: 'solid' }, borderRight: { width: 1, color: '#7F7F7F', style: 'solid' } }, builtIn: true },
  { name: 'Output', style: { bold: true, bgColor: '#F2F2F2', textColor: '#3F3F3F', borderTop: { width: 1, color: '#3F3F3F', style: 'solid' }, borderBottom: { width: 1, color: '#3F3F3F', style: 'solid' }, borderLeft: { width: 1, color: '#3F3F3F', style: 'solid' }, borderRight: { width: 1, color: '#3F3F3F', style: 'solid' } }, builtIn: true },
  { name: 'Calculation', style: { bold: true, italic: true, bgColor: '#F2F2F2', textColor: '#FA7D00', borderTop: { width: 1, color: '#7F7F7F', style: 'solid' }, borderBottom: { width: 1, color: '#7F7F7F', style: 'solid' }, borderLeft: { width: 1, color: '#7F7F7F', style: 'solid' }, borderRight: { width: 1, color: '#7F7F7F', style: 'solid' } }, builtIn: true },
  { name: 'Note', style: { bgColor: '#FFFFCC', textColor: '#000000' }, builtIn: true },
  { name: 'Accent 1', style: { bgColor: '#4472C4', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: 'Accent 2', style: { bgColor: '#ED7D31', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: 'Accent 3', style: { bgColor: '#A5A5A5', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: 'Accent 4', style: { bgColor: '#FFC000', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: 'Accent 5', style: { bgColor: '#5B9BD5', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: 'Accent 6', style: { bgColor: '#70AD47', textColor: '#FFFFFF', bold: true }, builtIn: true },
  { name: '20% - Accent 1', style: { bgColor: '#D6E4F0' }, builtIn: true },
  { name: '20% - Accent 2', style: { bgColor: '#FBE5D6' }, builtIn: true },
  { name: '20% - Accent 3', style: { bgColor: '#EDEDED' }, builtIn: true },
  { name: '40% - Accent 1', style: { bgColor: '#B4C9E7' }, builtIn: true },
  { name: '40% - Accent 2', style: { bgColor: '#F8CBAD' }, builtIn: true },
  { name: '40% - Accent 3', style: { bgColor: '#DBDBDB' }, builtIn: true },
  { name: 'Comma', style: { numberFormat: '#,##0.00' }, builtIn: true },
  { name: 'Currency', style: { numberFormat: '$#,##0.00' }, builtIn: true },
  { name: 'Percent', style: { numberFormat: '0%' }, builtIn: true },
];

// ===== Themes =====

export interface ThemeDefinition {
  name: string;
  colors: ThemeColors;
}

export interface ThemeColors {
  accent1: string;
  accent2: string;
  accent3: string;
  accent4: string;
  accent5: string;
  accent6: string;
  fontMajor: string;
  fontMinor: string;
}

export const BUILT_IN_THEMES: ThemeDefinition[] = [
  {
    name: 'Office',
    colors: { accent1: '#4472C4', accent2: '#ED7D31', accent3: '#A5A5A5', accent4: '#FFC000', accent5: '#5B9BD5', accent6: '#70AD47', fontMajor: 'Calibri Light', fontMinor: 'Calibri' },
  },
  {
    name: 'Facet',
    colors: { accent1: '#90C226', accent2: '#54A021', accent3: '#2A7F62', accent4: '#1B587C', accent5: '#4E8542', accent6: '#604878', fontMajor: 'Trebuchet MS', fontMinor: 'Trebuchet MS' },
  },
  {
    name: 'Ion',
    colors: { accent1: '#B01513', accent2: '#EA6312', accent3: '#E6B729', accent4: '#6AAC90', accent5: '#5F9EA0', accent6: '#BE5B25', fontMajor: 'Century Gothic', fontMinor: 'Century Gothic' },
  },
  {
    name: 'Organic',
    colors: { accent1: '#83992A', accent2: '#3C9770', accent3: '#44709D', accent4: '#A23C33', accent5: '#D97828', accent6: '#DEB340', fontMajor: 'Garamond', fontMinor: 'Garamond' },
  },
  {
    name: 'Retrospect',
    colors: { accent1: '#D34817', accent2: '#9B2D1F', accent3: '#A28E6A', accent4: '#956251', accent5: '#918485', accent6: '#855D5D', fontMajor: 'Calibri Light', fontMinor: 'Calibri' },
  },
  {
    name: 'Slice',
    colors: { accent1: '#052F61', accent2: '#A50E82', accent3: '#14967C', accent4: '#6A9B41', accent5: '#E87D37', accent6: '#C62324', fontMajor: 'Century Gothic', fontMinor: 'Century Gothic' },
  },
];

// ===== Tables (Structured References) =====

export interface TableDefinition {
  id: string;
  name: string;
  sheetId: string;
  /** Data range (includes header row) */
  range: Selection;
  /** Column names (from header row) */
  columns: string[];
  /** Show total row */
  showTotalRow: boolean;
  /** Total row aggregation per column: null = no total */
  totalFunctions: (string | null)[];
  /** Show banded rows */
  bandedRows: boolean;
  /** Show banded columns */
  bandedColumns: boolean;
  /** Show filter buttons */
  showFilterButtons: boolean;
  /** Table style name */
  styleName: string;
  /** Auto-expand when data entered in adjacent row */
  autoExpand: boolean;
}

export interface BorderStyle {
  width: number;
  color: string;
  style: "solid" | "dashed" | "dotted";
}

export interface Cell {
  value: CellValue;
  formula?: string; // raw formula string (without leading =)
  styleIndex?: number; // index into shared styles array
  computedValue?: CellValue; // cached formula result
  spilledFrom?: CellKey; // source cell key if this cell is part of an array spill
  comment?: string; // cell note/comment
  hyperlink?: string; // URL hyperlink
  imageUrl?: string; // URL or data-URI of an image displayed in the cell
  locked?: boolean; // cell lock state — default true when sheet is protected
}

import type { ImportQueryDefinition } from "../lib/dataImport";

export type CellValue = string | number | boolean | null;

export interface ColumnDef {
  width: number; // pixels
}

export interface RowDef {
  height: number; // pixels
}

export interface MergedRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface RowColGroup {
  start: number;
  end: number;
  collapsed: boolean;
}

export interface Sheet {
  id: string;
  name: string;
  cells: Map<string, Cell>;
  columns: Map<number, ColumnDef>;
  rows: Map<number, RowDef>;
  frozenRows: number;
  frozenCols: number;
  filterColumn?: number;
  filterValues?: Set<string>;
  hiddenRows?: Set<number>;
  charts: Map<string, ChartDefinition>;
  conditionalFormats?: ConditionalFormatRule[];
  validationRules?: DataValidationRule[];
  protection?: SheetProtection;
  protectedRanges?: ProtectedRange[];
  lockedCells?: Set<string>; // cell keys locked when sheet is protected (default: all)
  namedRanges?: Map<string, NamedRange>;
  mergedCells?: MergedRange[];
  /** Tab color for visual organization (CSS color string) */
  tabColor?: string;
  /** Row grouping: groups of {start, end, collapsed} */
  rowGroups?: RowColGroup[];
  /** Column grouping: groups of {start, end, collapsed} */
  colGroups?: RowColGroup[];
  /** Print page setup settings */
  pageSetup?: PageSetup;
  /** Manual page breaks for print */
  pageBreaks?: ManualPageBreaks;
}

export interface NamedRange {
  name: string;
  range: Selection;
  sheetId?: string; // if scoped to a specific sheet; undefined = workbook-level
  comment?: string;
  /**
   * Optional formula text that turns this name into a user-defined LAMBDA
   * function (Name Manager-style). When set, the formula MUST evaluate
   * to a LAMBDA(...) — typical shape: `=LAMBDA(x, x*2)`.
   *
   * Resolution rule (formulaEngine.ts:resolveNamedRange):
   * - If `formula` is set, the engine parses it to AST and returns a LAMBDA
   *   AST node, NOT a range AST. Function-call evaluator then binds call-site
   *   args to the LAMBDA params and evaluates the body.
   * - If `formula` is unset, the engine returns the cell/range AST as before
   *   (current behavior, unchanged).
   *
   * UI: the Named Ranges dialog renders a "type" toggle (range | function);
   * when "function", the formula text field replaces the range picker and
   * isValidName + isValidLambdaFormula gate the save action.
   */
  formula?: string;
}

/**
 * Validate that a string is a syntactically-acceptable LAMBDA formula for use
 * as a named user-defined function. Strict-enough to reject obvious garbage at
 * save time so the formula engine doesn't have to handle it later.
 *
 * Accepts (after trimming the leading '='):
 *   LAMBDA(x, x*2)
 *   =LAMBDA(a, b, a + b)
 *   LAMBDA(arr, MAP(arr, LAMBDA(v, v * 2)))
 *
 * Rejects:
 *   ""           — empty
 *   "A1+B1"      — no LAMBDA at top level
 *   "LAMBDA()"   — needs at least one body expression
 *   "=A1"        — no LAMBDA
 *
 * Does NOT exhaustively parse the body; that's the formula engine's job.
 * This is a lightweight gate, not a full parser.
 */
export function isValidLambdaFormula(formula: string | undefined | null): boolean {
  if (!formula) return false;
  const trimmed = formula.trim().replace(/^=/, "").trim();
  if (!trimmed) return false;
  // Top-level must be LAMBDA(...).
  if (!/^LAMBDA\s*\(/i.test(trimmed)) return false;
  // Need at least one comma inside the LAMBDA call (params + body separator).
  // LAMBDA() with zero args is meaningless; LAMBDA(body) with no params still
  // needs a single comma in our convention.
  const open = trimmed.indexOf("(");
  const close = trimmed.lastIndexOf(")");
  if (open < 0 || close < 0 || close <= open) return false;
  const inner = trimmed.slice(open + 1, close);
  // Must contain at least one comma at depth 0 (param,body).
  let depth = 0;
  let inString = false;
  let foundComma = false;
  for (const ch of inner) {
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) { foundComma = true; break; }
  }
  return foundComma;
}

// ===== Conditional Formatting =====

export type CFRuleType =
  | "greaterThan" | "lessThan" | "equalTo" | "between" | "notBetween"
  | "greaterThanOrEqual" | "lessThanOrEqual" | "notEqualTo"
  | "textContains" | "textNotContains" | "textStartsWith" | "textEndsWith"
  | "top10" | "bottom10" | "top10percent" | "bottom10percent"
  | "aboveAverage" | "belowAverage"
  | "isBlank" | "isNotBlank" | "isError" | "isNotError"
  | "duplicateValues" | "uniqueValues"
  | "colorScale" | "dataBar" | "iconSet"
  | "custom";

export interface ConditionalFormatRule {
  id: string;
  range: Selection;
  type: CFRuleType;
  /** Comparison values — meaning depends on type */
  value1?: string | number;
  value2?: string | number; // for "between"
  /** Style to apply when rule matches (for non-gradient rules) */
  style?: Partial<CellStyle>;
  /** Color scale config (2 or 3 stops) */
  colorScale?: { min: string; mid?: string; max: string };
  /** Data bar config */
  dataBar?: { color: string; maxPercent?: number };
  /** Icon set config */
  iconSet?: { icons: string[]; thresholds: number[] };
  /** Priority (lower = higher priority) */
  priority: number;
  enabled: boolean;
}

export interface FxsConditionalFormat {
  id: string;
  range: { sr: number; sc: number; er: number; ec: number };
  type: CFRuleType;
  value1?: string | number;
  value2?: string | number;
  style?: Partial<CellStyle>;
  colorScale?: { min: string; mid?: string; max: string };
  dataBar?: { color: string; maxPercent?: number };
  iconSet?: { icons: string[]; thresholds: number[] };
  priority: number;
  enabled: boolean;
}

// ===== Data Validation =====

export type ValidationRuleType = 'list' | 'number' | 'integer' | 'date' | 'textLength' | 'custom';
export type ValidationOperator = 'between' | 'notBetween' | 'equal' | 'notEqual' | 'greaterThan' | 'lessThan' | 'greaterOrEqual' | 'lessOrEqual';
export type ValidationErrorStyle = 'stop' | 'warning' | 'info';

export interface DataValidationRule {
  type: ValidationRuleType;
  operator?: ValidationOperator;
  value1?: string; // for list: comma-separated items; for number/date: min/value; for custom: formula
  value2?: string; // for 'between'/'notBetween': max value
  allowBlank: boolean;
  showDropdown: boolean; // show dropdown arrow for list type
  errorTitle?: string;
  errorMessage?: string;
  errorStyle?: ValidationErrorStyle; // 'stop' blocks entry, 'warning'/'info' show alert but allow
  inputTitle?: string; // tooltip title when cell is selected
  inputMessage?: string; // tooltip message when cell is selected
  range: Selection; // cells this rule applies to
}

export interface Selection {
  start: CellRef;
  end: CellRef;
}

export interface CellRef {
  row: number;
  col: number;
}

export interface SelectionState {
  active: CellRef;
  ranges: Selection[];
}

// ===== File Format =====

export interface FxsFile {
  version: 1;
  sheets: FxsSheet[];
  styles: CellStyle[];
  activeSheetIndex: number;
  pivotTables?: FxsPivotConfig[];
  slicers?: SlicerConfig[];
  scenarios?: Scenario[];
  importQueries?: ImportQueryDefinition[];
}

export interface FxsSheet {
  id: string;
  name: string;
  cells: Record<string, FxsCell>; // serialized from Map
  columns: Record<string, { width: number }>;
  rows: Record<string, { height: number }>;
  frozenRows: number;
  frozenCols: number;
  charts?: Record<string, FxsChart>;
  conditionalFormats?: FxsConditionalFormat[];
  validationRules?: DataValidationRule[];
  namedRanges?: Record<string, FxsNamedRange>;
  mergedCells?: MergedRange[];
  protection?: SheetProtection;
  lockedCells?: string[]; // cell keys that are locked (serialized from Set)
}

export interface FxsNamedRange {
  name: string;
  range: { sr: number; sc: number; er: number; ec: number };
  sheetId?: string;
  comment?: string;
  formula?: string;
}

export interface FxsCell {
  v?: CellValue; // value
  f?: string; // formula
  s?: number; // style index
  c?: string; // comment
  h?: string; // hyperlink URL
  img?: string; // image URL or data-URI
  l?: boolean; // locked (only serialized when explicitly set to false — default is true)
}

// ===== Undo/Redo =====

export interface UndoCommand {
  type: string;
  sheetId: string;
  before: Map<string, Cell | undefined>;
  after: Map<string, Cell | undefined>;
  // For structural changes
  meta?: {
    colsBefore?: Map<number, ColumnDef>;
    colsAfter?: Map<number, ColumnDef>;
    rowsBefore?: Map<number, RowDef>;
    rowsAfter?: Map<number, RowDef>;
    mergedCellsBefore?: MergedRange[];
    mergedCellsAfter?: MergedRange[];
  };
}

// ===== Chart Types =====

export type ChartType =
  | "bar"
  | "column"
  | "line"
  | "pie"
  | "scatter"
  | "area"
  | "radar"
  | "histogram"
  | "waterfall"
  | "bubble"
  | "funnel"
  | "combo"
  | "boxplot"
  | "stock"
  | "treemap"
  | "sunburst"
  | "heatmap"
  | "gauge"
  | "gantt"
  | "bar3d"
  | "pie3d"
  | "surface3d"
  | "donut"
  | "columnStacked"
  | "barStacked"
  | "radarFilled"
  | "column3d"
  | "line3d"
  | "filledMap";
export interface ChartDefinition {
  id: string;
  type: ChartType;
  title: string;
  /** Data range for labels (X axis) — e.g., {start:{row:0,col:0}, end:{row:9,col:0}} */
  labelRange?: Selection;
  /** Data ranges for series (Y values) */
  dataRanges: Selection[];
  /** Series names (optional — defaults to column headers) */
  seriesNames?: string[];
  /** Position in pixels relative to sheet grid */
  position: { x: number; y: number };
  /** Size in pixels */
  size: { width: number; height: number };
  /** Visual options */
  showLegend: boolean;
  showGridLines: boolean;
  /** Grid line style */
  gridLineStyle?: 'solid' | 'dashed' | 'none';
  colors?: string[];
  /** Advanced customization */
  subtitle?: string;
  footnote?: string;
  legendPosition?: 'top' | 'bottom' | 'left' | 'right' | 'none';
  showDataLabels?: boolean;
  colorTheme?: string;
  fontFamily?: string;
  fontSize?: number;
  /** Axis label customization */
  axisLabelFontSize?: number;
  axisLabelColor?: string;
  xAxisLabelRotation?: number; // degrees
  yAxisLabelRotation?: number; // degrees
  /** Gauge-specific: min/max/zones */
  gaugeMin?: number;
  gaugeMax?: number;
  gaugeZones?: { from: number; to: number; color: string }[];
  /** Axis title labels */
  xAxisTitle?: string;
  yAxisTitle?: string;
  /** Trend line: 'linear' | 'polynomial' | 'exponential' | 'moving-average' */
  trendLine?: string;
  /** Missing value handling: 'skip' | 'zero' | 'interpolate' */
  missingValues?: string;
}

export interface FxsChart {
  id: string;
  type: ChartType;
  title: string;
  labelRange?: { sr: number; sc: number; er: number; ec: number };
  dataRanges: { sr: number; sc: number; er: number; ec: number }[];
  seriesNames?: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  showLegend: boolean;
  showGridLines: boolean;
  /** Grid line style */
  gridLineStyle?: 'solid' | 'dashed' | 'none';
  colors?: string[];
}

// ===== App Settings =====

export interface RecentFileEntry {
  path: string;
  name: string;
  lastModified: number; // Unix ms timestamp
}

/**
 * Advanced-surface enablement flags. "Build everything, govern by defaults" — every heavy/
 * networked surface is built but OFF by default; a surface's UI is only reachable when its
 * flag is on. Nothing here is hardwired: the flags persist in settings and are the single
 * source of truth for whether a surface is exposed.
 */
export interface SurfaceFlags {
  /** Real-time collaboration UI (currently a local mock — hidden by default for v1). */
  realtimeCollab: boolean;
  /** AI command layer (AI Formula / AI Analysis / =AI()). Egress only when on + configured. */
  aiAssistant: boolean;
}

export interface AppSettings {
  theme: "dark" | "light";
  accentColor: AccentColor;
  gridLines: boolean;
  autoSave: boolean;
  autoSaveIntervalSec: number;
  recentFiles: RecentFileEntry[];
  /** Grid zoom level (0.5–2.0, default 1.0) */
  zoom?: number;
  /** Advanced-surface enablement — all default OFF. */
  surfaces: SurfaceFlags;
}

/** Every advanced surface OFF — the safe, private-by-default baseline. */
export const DEFAULT_SURFACES: SurfaceFlags = {
  realtimeCollab: false,
  aiAssistant: false,
};

export type AccentColor = "green" | "violet" | "blue" | "emerald" | "rose";

// The default "green" accent is intentionally omitted here so applyTheme leaves
// the theme-aware --fs-accent token (dark #16a06d / light #0f7a54) untouched.
// Every custom accent below is bright enough that black clears 4.5:1 against
// both its main and hover values (see globals.css [data-accent] comment).
export const ACCENT_HEX: Partial<Record<AccentColor, { main: string; hover: string; glow: string; foreground: string }>> = {
  violet: { main: "#8b5cf6", hover: "#a78bfa", glow: "#c4b5fd", foreground: "#000000" },
  blue: { main: "#3b82f6", hover: "#60a5fa", glow: "#93bbfd", foreground: "#000000" },
  emerald: { main: "#10b981", hover: "#34d399", glow: "#6ee7b7", foreground: "#000000" },
  rose: { main: "#f43f5e", hover: "#fb7185", glow: "#fda4af", foreground: "#000000" },
};

// ===== Grid Constants =====

export const DEFAULT_COL_WIDTH = 96;
export const DEFAULT_ROW_HEIGHT = 24;
export const ROW_HEADER_WIDTH = 50;
export const COL_HEADER_HEIGHT = 24;
export const MIN_COL_WIDTH = 30;
export const MIN_ROW_HEIGHT = 18;
export const MAX_ROWS = 1_000_000;
export const MAX_COLS = 702; // A-ZZ

// ===== Context Menu =====

export interface ContextMenuItem {
  label: string;
  action: string;
  shortcut?: string;
  divider?: boolean;
  disabled?: boolean;
}

// ===== Formula AST =====

export type ASTNode =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "cell"; row: number; col: number; absRow?: boolean; absCol?: boolean; sheetName?: string }
  | { type: "range"; start: { row: number; col: number }; end: { row: number; col: number }; sheetName?: string }
  | { type: "sheet3d"; firstSheet: string; lastSheet: string; ref: string; refKind: "cell" | "range" }
  | { type: "namedRange"; name: string }
  | { type: "function"; name: string; args: ASTNode[] }
  | { type: "binop"; op: string; left: ASTNode; right: ASTNode }
  | { type: "unary"; op: string; operand: ASTNode }
  | { type: "paren"; expr: ASTNode };

// ===== Pivot Table =====

export type PivotAggregation = 'sum' | 'count' | 'average' | 'min' | 'max' | 'countDistinct' | 'product' | 'stddev' | 'variance';

export type PivotSortOrder = 'asc' | 'desc' | 'none';

/** Show values as a derived calculation */
export type PivotShowValuesAs =
  | 'normal'          // raw aggregated value
  | 'percentOfGrandTotal'
  | 'percentOfColumnTotal'
  | 'percentOfRowTotal'
  | 'runningTotal'    // cumulative sum down rows
  | 'percentRunningTotal'
  | 'differenceFrom'; // delta from a reference value (requires baseField/baseItem)

/** Date grouping granularity for date-type row/column fields */
export type PivotDateGrouping = 'year' | 'quarter' | 'month' | 'week' | 'day' | 'none';

/** Visual layout mode of the pivot table output */
export type PivotLayoutMode = 'compact' | 'outline' | 'tabular';

export interface PivotField {
  field: string;
  sortOrder: PivotSortOrder;
  /** Date grouping applied to this field (only meaningful for date fields) */
  dateGrouping?: PivotDateGrouping;
}

export interface PivotValueField {
  field: string;
  aggregation: PivotAggregation;
  /** Display alias for the value column header */
  alias?: string;
  /** How to display this value (default: 'normal') */
  showValuesAs?: PivotShowValuesAs;
  /** For differenceFrom: the reference field name */
  baseField?: string;
  /** For differenceFrom: the reference item value */
  baseItem?: string;
}

export interface PivotFilter {
  field: string;
  values: string[];
}

export interface PivotSourceRange {
  sheet: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface PivotTableConfig {
  id: string;
  sourceRange: PivotSourceRange;
  rows: PivotField[];
  columns: PivotField[];
  values: PivotValueField[];
  filters: PivotFilter[];
  targetSheetId: string;
  /** Visual layout mode (default: 'compact') */
  layoutMode?: PivotLayoutMode;
  /** Calculated fields defined by user formulas */
  calculatedValues?: { name: string; formula: string }[];
  /** Calculated items within a specific row/column field */
  calculatedItems?: { field: string; name: string; formula: string }[];
  /** Whether to show grand totals row */
  showGrandTotal?: boolean;
  /** Whether to show subtotals for each row group */
  showSubtotals?: boolean;
}

export interface PivotResult {
  headers: string[];
  rows: (string | number)[][];
  totals: (string | number)[];
  rowFieldCount: number;
  columnTotals: (string | number)[];
  /** Optional source headers for drill-down tables */
  sourceHeaders?: string[];
  /** Mapping key -> source rows contributing to a summary cell */
  drillMap?: Record<string, (string | number | null)[][]>;
  /** Value field names used in keys (v.field) */
  valueFieldNames?: string[];
  /** Column combinations for mapping (each is array of labels) */
  colCombinations?: string[][];
}


// Serialized pivot config for .fxs format — extends PivotTableConfig
export type FxsPivotConfig = PivotTableConfig;

// ===== Slicers =====

export interface SlicerConfig {
  id: string;
  /** Column index in source data that this slicer filters */
  sourceColumn: number;
  /** Sheet ID containing the source data */
  sourceSheetId: string;
  /** Display label */
  label: string;
  /** Currently selected values (empty = all selected) */
  selectedValues: string[];
  /** All unique values discovered from source column */
  allValues: string[];
  /** Visual position on the sheet overlay */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Multi-select mode */
  multiSelect: boolean;
  /** Sort order for values */
  sortOrder: 'asc' | 'desc' | 'none';
  /** Style */
  accentColor: string;
}

export interface TimelineSlicerConfig {
  id: string;
  /** Column index containing date values */
  sourceColumn: number;
  sourceSheetId: string;
  label: string;
  /** Selected date range */
  startDate: string | null;
  endDate: string | null;
  /** Granularity */
  granularity: 'day' | 'month' | 'quarter' | 'year';
  x: number;
  y: number;
  width: number;
  height: number;
  accentColor: string;
}

// ===== Sheet Protection =====

export interface SheetProtection {
  enabled: boolean;
  passwordHash?: string; // SHA-256 hash
  /** Not enforced and no longer offered (FSD5, 0.3.0); kept optional so stored 0.2.x files still type. */
  allowSelectLocked?: boolean;
  /** Not enforced and no longer offered (FSD5, 0.3.0); kept optional so stored 0.2.x files still type. */
  allowSelectUnlocked?: boolean;
  allowFormatCells: boolean;
  /** Not enforced and no longer offered (FSD5, 0.3.0); kept optional so stored 0.2.x files still type. */
  allowFormatColumns?: boolean;
  /** Not enforced and no longer offered (FSD5, 0.3.0); kept optional so stored 0.2.x files still type. */
  allowFormatRows?: boolean;
  allowInsertColumns: boolean;
  allowInsertRows: boolean;
  allowDeleteColumns: boolean;
  allowDeleteRows: boolean;
  allowSort: boolean;
  allowFilter: boolean;
}

export interface ProtectedRange {
  id: string;
  range: Selection;
  description?: string;
  passwordHash?: string; // separate password for this range
}

// ===== Page Setup (Print) =====

export type PaperSize = 'letter' | 'a4' | 'legal' | 'a3' | 'a5' | 'b5' | 'tabloid';
export type PageOrientation = 'portrait' | 'landscape';

export interface HeaderFooterConfig {
  left: string;
  center: string;
  right: string;
}

export interface PageSetup {
  paperSize: PaperSize;
  orientation: PageOrientation;
  marginTop: number;    // inches
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  headerText: string;
  footerText: string;   // supports {page} and {pages} tokens
  header: HeaderFooterConfig;
  footer: HeaderFooterConfig;
  printGridlines: boolean;
  printRowColHeaders: boolean;
  scaling: number;      // percent, 100 = normal
  fitToWidth: boolean;  // fit content to page width
  fitToPagesWide: number;  // 0 = auto
  fitToPagesTall: number;  // 0 = auto
  repeatRows: [number, number] | null;  // [startRow, endRow] to repeat at top of each page
  repeatCols: [number, number] | null;  // [startCol, endCol] to repeat at left of each page
  printArea: Selection | null; // explicit print area, null = whole sheet
  centerHorizontally: boolean;
  centerVertically: boolean;
}

export interface ManualPageBreaks {
  rows: number[];  // row indices where page breaks are inserted
  cols: number[];  // col indices where page breaks are inserted
}

export const DEFAULT_PAGE_SETUP: PageSetup = {
  paperSize: 'letter',
  orientation: 'portrait',
  marginTop: 0.75,
  marginBottom: 0.75,
  marginLeft: 0.7,
  marginRight: 0.7,
  headerText: '',
  footerText: '',
  header: { left: '', center: '', right: '' },
  footer: { left: '', center: 'Page {page} of {pages}', right: '' },
  printGridlines: true,
  printRowColHeaders: true,
  scaling: 100,
  fitToWidth: false,
  fitToPagesWide: 0,
  fitToPagesTall: 0,
  repeatRows: null,
  repeatCols: null,
  printArea: null,
  centerHorizontally: false,
  centerVertically: false,
};

export const DEFAULT_PAGE_BREAKS: ManualPageBreaks = {
  rows: [],
  cols: [],
};

export const PAPER_SIZES: Record<PaperSize, { width: number; height: number; label: string }> = {
  letter:  { width: 8.5,   height: 11,    label: 'US Letter (8.5 x 11")' },
  a4:      { width: 8.27,  height: 11.69, label: 'A4 (8.27 x 11.69")' },
  legal:   { width: 8.5,   height: 14,    label: 'US Legal (8.5 x 14")' },
  a3:      { width: 11.69, height: 16.54, label: 'A3 (11.69 x 16.54")' },
  a5:      { width: 5.83,  height: 8.27,  label: 'A5 (5.83 x 8.27")' },
  b5:      { width: 6.93,  height: 9.84,  label: 'B5 (6.93 x 9.84")' },
  tabloid: { width: 11,    height: 17,    label: 'Tabloid (11 x 17")' },
};

// ===== Scenario Manager (What-If Analysis) =====

export interface Scenario {
  id: string;
  name: string;
  description: string;
  /** Cells that change in this scenario: "row,col" → value */
  changingCells: Record<CellKey, CellValue>;
  /** Result cells to observe: "row,col" → label */
  resultCells: CellKey[];
  createdAt: number;
}

export interface ScenarioSummary {
  /** scenario id → result cell key → computed value */
  results: Record<string, Record<CellKey, CellValue>>;
}

// ===== REST API =====

export interface ApiRequest {
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface ApiResponse {
  id: number;
  result?: unknown;
  error?: string;
}
