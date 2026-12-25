import { create } from "zustand";
import type { Cell, CellStyle, CellValue, SelectionState, Sheet, Selection, ChartDefinition, ConditionalFormatRule, DataValidationRule, PivotTableConfig, NamedRange, SlicerConfig, Scenario, ScenarioSummary, PageSetup, ManualPageBreaks, RowColGroup } from "../types";

/** Macro recording callback — set lazily to avoid circular import with appStore */
let _macroRecorder: ((action: string, params: Record<string, unknown>) => void) | null = null;

export function setMacroRecorder(fn: (action: string, params: Record<string, unknown>) => void): void {
  _macroRecorder = fn;
}

function recordMacro(action: string, params: Record<string, unknown>): void {
  _macroRecorder?.(action, params);
}
import { MIN_COL_WIDTH, MIN_ROW_HEIGHT } from "../types";
import { extractDataFromCells, buildPivotTable } from "../lib/pivotEngine";
import { cellKey, parseKey, normalizeRange, maxUsedRow, maxUsedCol, invalidatePrefixSums, clearPrefixSums, colToLetter } from "../lib/cellUtils";
import { evaluateFormula, recalcDirty, recalcSheet, adjustFormula, setNamedRangeResolver, setFormulaChecker, setSheetInfoResolver, parseFormula, getDependencies, buildDependencyGraph, clearFormulaCache, setImportDataHandler, setImportRangeHandler, setAICellHandler, setJsCellHandler, getCurrentRecalcSheetId, dependentsIndex, parseRangeDepKey, setUsedAreaProvider } from "../lib/formulaEngine";
import { LINKED_NOT_APPROVED } from "../lib/fileAccess";
import { configureAsyncCellEngine, getImport, getImportRange, getAI, getJS, primeImportCache, primeAICache, extractFxsRange, clearAsyncCellCaches } from "../lib/asyncCellEngine";
import { grantExternalContentTrust, markWorkbookTrusted, markWorkbookUntrusted } from "../lib/externalContentTrust";
import { fetchPublicText } from "../lib/publicFetch";
import { invoke } from "../lib/safeTauri";
import { parseInput, formatCellValue, dateInputFormat, dateEditText } from "../lib/numberFormat";
import { getValidationRule, validateValue } from "../lib/dataValidation";
import type { ValidationResult } from "../lib/dataValidation";
import { UndoManager } from "../lib/undoRedo";
import { copyToClipboard, parseTSV } from "../lib/clipboard";
import type { ClipboardData } from "../lib/clipboard";
import { autoFill } from "../lib/autoFill";
import { createSheet, generateSheetId, nextSheetName, saveToJson, loadFromJson } from "../lib/fileTypes";
import { saveWorkbookState, loadWorkbookState, saveRecoveryState } from "./persistence";
import { resolveDemoAICell, DEMO_SHEET_ID } from "../data/demoWorkbook";
import { isAIConfigured, loadAIConfig, queryAI } from "../lib/aiFormula";
import { goalSeek as goalSeekSolver } from "../lib/goalSeek";
import { solveCooperatively, parseA1 as parseSolverRef, SolverRequestError } from "../lib/solverOptimizer";
import type {
  SolverRequest,
  SolverResult,
  SolverEvaluation,
  SolverYieldEnvironment,
  SolverAbortSignal,
} from "../lib/solverOptimizer";
import type { GoalSeekResult as GoalSeekSolverResult } from "../lib/goalSeek";
import type { SolverMethod } from "../lib/goalSeek";
import { getFilteredRowIndices, toggleValue as slicerToggleValue } from "../lib/slicerEngine";
import { arrayFormulaEngine } from "../lib/arrayFormulas";
import { verifySecret } from "../utils/crypto";
import type { SpillRange } from "../lib/arrayFormulas";

const undoMgr = new UndoManager();
const pivotOutputBounds = new Map<string, { rows: number; cols: number }>();
const generatedSubtotalRows = new Map<string, Set<number>>();

/** Caller options for `solverRun`. */
export interface SolverRunOptions {
  /**
   * Cooperative cancellation. An `AbortController.signal` fits structurally.
   * Checked at every evaluation boundary; the run then stops, reports
   * `cancelled: true`, and writes nothing.
   */
  signal?: SolverAbortSignal;
  /**
   * Test seam for the clock, the yield mechanism and the work policy. Production
   * — both the dialog and `POST /api/solver` — leaves this undefined so there is
   * exactly one policy in force. `beforeYield`/`onResume` supplied here are
   * called IN ADDITION to the store's own isolation hooks, never instead of
   * them.
   */
  runtime?: SolverYieldEnvironment;
}

/**
 * Whether a solve is in flight, process-wide.
 *
 * `solverRun` yields the thread mid-search, so two overlapping runs are now
 * physically possible (the dialog and `POST /api/solver`, or two API calls).
 * They would share one workbook and one snapshot: the second run would snapshot
 * the FIRST run's probe values as if they were the user's, then restore them.
 * One at a time, refused loudly rather than corrupted quietly.
 */
let solverInFlight = false;

/** Check if a cell is editable (not locked by sheet protection) */
function isCellEditable(sheet: Sheet, row: number, col: number): boolean {
  if (!sheet.protection?.enabled) return true;
  const key = cellKey(row, col);
  const cell = sheet.cells.get(key);
  // Cell-level locked flag: undefined means locked (the spreadsheet default), explicit false means unlocked
  if (cell?.locked === false) return true;
  // If lockedCells set exists, only those cells are locked. Otherwise ALL cells are locked.
  if (sheet.lockedCells) {
    return !sheet.lockedCells.has(key);
  }
  // Check protected ranges
  if (sheet.protectedRanges) {
    for (const pr of sheet.protectedRanges) {
      const sr = Math.min(pr.range.start.row, pr.range.end.row);
      const er = Math.max(pr.range.start.row, pr.range.end.row);
      const sc = Math.min(pr.range.start.col, pr.range.end.col);
      const ec = Math.max(pr.range.start.col, pr.range.end.col);
      if (row >= sr && row <= er && col >= sc && col <= ec) return false;
    }
    return true; // not in any protected range
  }
  return false; // sheet protected, no lockedCells or protectedRanges → all locked
}

const columnIndexToName = colToLetter;

/** Check if a protection permission is granted */
function isProtectionAllowed(sheet: Sheet, permission: keyof import("../types").SheetProtection): boolean {
  if (!sheet.protection?.enabled) return true;
  return !!sheet.protection[permission];
}

interface SheetState {
  sheets: Sheet[];
  activeSheetId: string;
  selection: SelectionState;
  isEditing: boolean;
  editValue: string;
  styles: CellStyle[];
  internalClipboard: ClipboardData | null;
  findText: string;
  replaceText: string;
  findResults: { row: number; col: number; sheetId?: string }[];
  findIndex: number;
  pivotConfigs: PivotTableConfig[];
  slicers: SlicerConfig[];
  scenarios: Scenario[];

  // Spill / Dynamic Arrays
  spillRanges: Map<string, SpillRange>;

  // Print
  setPrintSettings: (patch: Partial<PageSetup>) => void;
  addPageBreak: (type: 'row' | 'col', index: number) => void;
  removePageBreak: (type: 'row' | 'col', index: number) => void;

  // Getters
  activeSheet: () => Sheet;
  activeCell: () => Cell | undefined;
  activeCellDisplay: () => string;
  selectionSummary: () => { sum: number; avg: number; min: number; max: number; count: number; numCount: number };

  // Cell operations
  setCellValue: (row: number, col: number, rawInput: string) => void;
  setCellFormula: (row: number, col: number, formula: string) => void;
  setMultipleCells: (entries: [string, Cell][]) => void;
  deleteCells: () => void;

  // Selection
  setActive: (row: number, col: number) => void;
  setSelection: (sel: SelectionState) => void;
  extendSelection: (row: number, col: number) => void;
  selectAll: () => void;
  moveActive: (dRow: number, dCol: number, extend?: boolean) => void;

  // Editing
  startEditing: (initialValue?: string) => void;
  setEditValue: (value: string) => void;
  commitEdit: () => void;
  cancelEdit: () => void;

  // Formatting
  applyStyle: (patch: Partial<CellStyle>) => void;
  applyOutsideBorders: (border: import("../types").BorderStyle) => void;
  clearFormat: () => void;

  // Protection
  setSheetProtection: (sheetId: string, protection: import("../types").SheetProtection) => void;
  unprotectSheet: (sheetId: string, password?: string) => Promise<boolean>;
  addProtectedRange: (sheetId: string, range: import("../types").ProtectedRange) => void;
  removeProtectedRange: (sheetId: string, rangeId: string) => void;
  toggleCellLock: (row: number, col: number) => void;
  toggleSelectionLock: () => void;
  isCellLocked: (row: number, col: number) => boolean;
  protectionMessage: string | null;

  // Sheets
  addSheet: () => void;
  addImportedSheet: (sheet: Sheet, formats?: Map<string, string>) => string;
  duplicateSheet: (id: string) => void;
  deleteSheet: (id: string) => void;
  renameSheet: (id: string, name: string) => void;
  setSheetTabColor: (id: string, color: string | undefined) => void;
  setSheetPageSetup: (id: string, pageSetup: import("../types").PageSetup) => void;
  setActiveSheet: (id: string) => void;
  reorderSheet: (fromIndex: number, toIndex: number) => void;

  // Structure
  insertRows: (at: number, count: number) => void;
  deleteRows: (from: number, count: number) => void;
  insertCols: (at: number, count: number) => void;
  deleteCols: (from: number, count: number) => void;
  resizeCol: (col: number, width: number) => void;
  autoFitCol: (col: number) => void;
  autoFitRow: (row: number) => void;
  resizeRow: (row: number, height: number) => void;

  // Freeze
  setFrozenRows: (count: number) => void;
  setFrozenCols: (count: number) => void;

  // Charts
  addChart: (chart: ChartDefinition) => void;
  deleteChart: (chartId: string) => void;
  updateChart: (chartId: string, patch: Partial<ChartDefinition>) => void;
  addConditionalFormat: (rule: ConditionalFormatRule) => void;
  deleteConditionalFormat: (ruleId: string) => void;
  updateConditionalFormat: (ruleId: string, patch: Partial<ConditionalFormatRule>) => void;

  // Data Validation
  addValidationRule: (rule: DataValidationRule) => void;
  deleteValidationRule: (index: number) => void;
  updateValidationRule: (index: number, patch: Partial<DataValidationRule>) => void;
  setValidation: (sheetId: string, row: number, col: number, validation: DataValidationRule) => void;
  clearValidation: (sheetId: string, row: number, col: number) => void;
  validateCellValue: (sheetId: string, row: number, col: number, value: import("../types").CellValue) => ValidationResult;
  /** Last validation warning (transient, cleared on next edit) */
  lastValidationWarning: string | null;

  // Clipboard
  copy: () => void;
  cut: () => void;
  paste: () => void;
  pasteValuesOnly: () => void;
  pasteFormatOnly: () => void;
  pasteTransposed: () => void;
  pasteFromSystem: (text: string) => void;
  textToColumns: (delimiter: string) => void;
  removeDuplicates: (columns?: number[]) => { removedCount: number; keptCount: number };

  // Auto-fill
  autoFillTo: (targetRange: Selection) => void;

  // Sort & Filter
  sortColumn: (col: number, ascending: boolean) => void;
  multiSort: (levels: { col: number; ascending: boolean }[]) => void;
  toggleFilter: (col: number) => void;
  setFilterValues: (values: Set<string>) => void;
  clearFilter: () => void;

  // Find & Replace
  setFindText: (text: string) => void;
  setReplaceText: (text: string) => void;
  findNext: () => void;
  findPrev: () => void;
  replaceCurrent: () => void;
  replaceAll: () => void;
  findCaseSensitive: boolean;
  findUseRegex: boolean;
  findInFormulas: boolean;
  findAcrossSheets: boolean;
  setFindCaseSensitive: (v: boolean) => void;
  setFindUseRegex: (v: boolean) => void;
  setFindInFormulas: (v: boolean) => void;
  setFindAcrossSheets: (v: boolean) => void;

  // Hide/Unhide
  hideRows: (rows: number[]) => void;
  unhideRows: (rows: number[]) => void;
  hideCols: (cols: number[]) => void;
  unhideCols: (cols: number[]) => void;
  hiddenCols: Set<number>;
  hideSheet: (id: string) => void;
  unhideSheet: (id: string) => void;
  hiddenSheetIds: Set<string>;

  // Format Painter
  formatPainterStyle: CellStyle | null;
  formatPainterActive: boolean;
  copyFormatPainter: () => void;
  applyFormatPainter: () => void;
  cancelFormatPainter: () => void;

  // Subtotals
  insertSubtotals: (groupByCol: number, subtotalCols: number[], fn: 'SUM' | 'AVERAGE' | 'COUNT' | 'MAX' | 'MIN') => void;
  removeSubtotals: () => void;

  // Undo/Redo
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Pivot
  addPivotSheet: (sheet: Sheet, config: PivotTableConfig) => void;
  updatePivotTable: (id: string, patch: Partial<PivotTableConfig>) => void;
  deletePivotTable: (id: string, deleteSheet?: boolean) => void;
  refreshPivotTable: (configId: string) => void;

  // Named Ranges
  defineNamedRange: (name: string, range: Selection, sheetId?: string, comment?: string, formula?: string) => void;
  updateNamedRange: (name: string, range: Selection, comment?: string, formula?: string) => void;
  removeNamedRange: (name: string) => void;
  getNamedRanges: () => Map<string, NamedRange>;
  getAllNamedRanges: () => { name: string; range: Selection; sheetId?: string; comment?: string; formula?: string; sheetName: string }[];

  // Comments
  setCellComment: (row: number, col: number, comment: string) => void;
  removeCellComment: (row: number, col: number) => void;

  // Merge cells
  mergeCells: () => void;
  unmergeCells: () => void;
  getMergeAt: (row: number, col: number) => import("../types").MergedRange | null;

  // Hyperlinks
  setCellHyperlink: (row: number, col: number, url: string) => void;
  removeCellHyperlink: (row: number, col: number) => void;

  // Cell Images
  setCellImage: (row: number, col: number, imageUrl: string) => void;
  removeCellImage: (row: number, col: number) => void;

  // Slicers
  addSlicer: (config: SlicerConfig) => void;
  removeSlicer: (id: string) => void;
  updateSlicerSelection: (id: string, selectedValues: string[]) => void;
  refreshSlicerValues: (id: string) => void;
  updateSlicerPosition: (id: string, patch: Partial<{ x: number; y: number; width: number; height: number }>) => void;
  toggleSlicerValue: (id: string, value: string) => void;
  selectAllSlicerValues: (id: string) => void;
  clearAllSlicerValues: (id: string) => void;
  applySlicerFilters: () => void;

  // Formula Auditing
  tracePrecedents: (row: number, col: number) => string[];
  traceDependents: (row: number, col: number) => string[];
  /** Full transitive dependent closure: cells that DIRECTLY read this cell vs. those that reach it indirectly (through other formulas). Both capped. */
  traceDependentsDeep: (row: number, col: number) => { direct: string[]; indirect: string[] };
  /** Precedent RANGE references (e.g. A1:A5 from SUM(A1:A5)) as normalized bounding boxes, read from the active cell's formula AST. */
  tracePrecedentRanges: (row: number, col: number) => { start: { row: number; col: number }; end: { row: number; col: number } }[];

  // Spill / Dynamic Array management
  updateSpillRange: (sourceKey: string, array: CellValue[][]) => void;
  clearSpillRange: (sourceKey: string) => void;
  getSpillRange: (sourceKey: string) => SpillRange | undefined;
  isSpilledCell: (key: string) => boolean;
  rebuildSpillTracking: () => void;

  // Scenarios (What-If Analysis)
  addScenario: (scenario: Scenario) => void;
  removeScenario: (id: string) => void;
  applyScenario: (id: string) => void;
  runScenarioSummary: (resultCells: string[]) => ScenarioSummary;

  // Goal Seek
  goalSeek: (
    targetRow: number,
    targetCol: number,
    inputRow: number,
    inputCol: number,
    targetValue: number,
    options?: Partial<{
      method: SolverMethod;
      tolerance: number;
      maxIterations: number;
      lowerBound: number;
      upperBound: number;
      initialGuess: number;
    }>,
  ) => GoalSeekSolverResult;

  // Solver (constrained optimization — the paid "solver" capability).
  // Asynchronous because the search yields the thread between slices; see the
  // implementation for why that is a correctness requirement and not a style.
  solverRun: (request: SolverRequest, options?: SolverRunOptions) => Promise<SolverResult>;

  // Row/Column Grouping
  groupRows: (start: number, end: number) => void;
  ungroupRows: (start: number, end: number) => void;
  toggleRowGroup: (start: number) => void;
  groupCols: (start: number, end: number) => void;
  ungroupCols: (start: number, end: number) => void;
  toggleColGroup: (start: number) => void;

  // Undo/Redo history
  getUndoHistory: () => { description: string; index: number }[];

  // Bulk
  loadSheets: (
    sheets: Sheet[],
    styles: CellStyle[],
    activeIndex: number,
    pivotConfigs?: PivotTableConfig[],
    slicers?: SlicerConfig[],
    scenarios?: Scenario[],
    options?: LoadSheetsOptions,
  ) => void;
  /**
   * The user's explicit opt-in to external content for the CURRENT workbook.
   * Clears the blocked async state and recalculates so the previously-blocked
   * cells actually resolve. Not persisted (see lib/externalContentTrust.ts).
   */
  enableExternalContent: () => void;
  recalcAll: () => void;
}

/**
 * How `loadSheets` should classify the content it is about to load, for the
 * external-content gate (lib/externalContentTrust.ts).
 *
 *  • "external" (THE DEFAULT — fail closed): the bytes came from outside this
 *    app — a .fxs off disk, an imported XLSX, a wizard dataset. Side-effecting
 *    formulas are blocked until the user opts in.
 *  • "trusted": content this app itself generated — a new blank workbook, the
 *    bundled demo, a bundled template. Only reachable from those call paths.
 *  • "inherit": same workbook, different revision (version-history restore).
 *    Keeps whatever the user already decided for this workbook instead of
 *    silently re-arming or silently re-trusting it.
 */
export type LoadSheetsTrust = "external" | "trusted" | "inherit";

export interface LoadSheetsOptions {
  trust?: LoadSheetsTrust;
}

function getOrCreateStyleIndex(styles: CellStyle[], style: CellStyle): number {
  // Find existing matching style
  const json = JSON.stringify(style);
  const idx = styles.findIndex(s => JSON.stringify(s) === json);
  if (idx >= 0) return idx;
  styles.push(style);
  return styles.length - 1;
}

function mergeStyle(existing: CellStyle | undefined, patch: Partial<CellStyle>): CellStyle {
  return { ...(existing ?? {}), ...patch };
}

const initialSheet = createSheet(generateSheetId(), "Sheet 1");

export const useSheetStore = create<SheetState>((set, get) => ({
  sheets: [initialSheet],
  activeSheetId: initialSheet.id,
  selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
  isEditing: false,
  editValue: "",
  styles: [],
  internalClipboard: null,
  findText: "",
  replaceText: "",
  findResults: [],
  findIndex: -1,
  pivotConfigs: [],
  slicers: [],
  scenarios: [],
  spillRanges: new Map<string, SpillRange>(),
  lastValidationWarning: null,
  protectionMessage: null,
  findCaseSensitive: false,
  findUseRegex: false,
  findInFormulas: false,
  findAcrossSheets: false,
  hiddenCols: new Set<number>(),
  hiddenSheetIds: new Set<string>(),
  formatPainterStyle: null,
  formatPainterActive: false,

  activeSheet: () => {
    const s = get();
    return s.sheets.find(sh => sh.id === s.activeSheetId) ?? s.sheets[0];
  },

  activeCell: () => {
    const s = get();
    const sheet = s.activeSheet();
    const { row, col } = s.selection.active;
    return sheet.cells.get(cellKey(row, col));
  },

  activeCellDisplay: () => {
    const cell = get().activeCell();
    if (!cell) return "";
    if (cell.formula) return `=${cell.formula}`;
    return formatCellValue(cell.value);
  },

  selectionSummary: () => {
    const s = get();
    const sheet = s.activeSheet();
    let sum = 0, count = 0, numCount = 0, min = Infinity, max = -Infinity;
    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const cell = sheet.cells.get(cellKey(r, c));
          if (!cell) continue;
          const val = cell.formula ? cell.computedValue : cell.value;
          if (val !== null && val !== undefined && val !== "") {
            count++;
            if (typeof val === "number") {
              sum += val;
              numCount++;
              if (val < min) min = val;
              if (val > max) max = val;
            }
          }
        }
      }
    }
    return { sum, avg: numCount > 0 ? sum / numCount : 0, min: numCount > 0 ? min : 0, max: numCount > 0 ? max : 0, count, numCount };
  },

  setCellValue: (row, col, rawInput) => {
    recordMacro("setCellValue", { row, col, value: rawInput });
    const s = get();
    const sheet = s.activeSheet();
    if (!isCellEditable(sheet, row, col)) return;
    const key = cellKey(row, col);
    const before = new Map<string, Cell | undefined>([[key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined]]);
    let newStyles: CellStyle[] | null = null;

    if (rawInput.startsWith("=")) {
      const formula = rawInput.substring(1);
      const result = evaluateFormula(formula, (r, c, sheetName?) => {
        const targetCells = sheetName
          ? (s.sheets.find(sh => sh.name === sheetName)?.cells ?? sheet.cells)
          : sheet.cells;
        const cc = targetCells.get(cellKey(r, c));
        if (!cc) return null;
        return cc.formula ? cc.computedValue ?? null : cc.value;
      });
      sheet.cells.set(key, { value: null, formula, computedValue: result.value });
    } else {
      const value = parseInput(rawInput);
      if (value === null && !sheet.cells.has(key)) return; // no-op
      if (value === null) {
        sheet.cells.delete(key);
      } else {
        const existing = sheet.cells.get(key);
        let styleIndex = existing?.styleIndex;
        const dateFmt = dateInputFormat(rawInput);
        if (dateFmt !== null && !(styleIndex != null && s.styles[styleIndex]?.numberFormat)) {
          newStyles = [...s.styles];
          const current = styleIndex != null ? newStyles[styleIndex] : undefined;
          styleIndex = getOrCreateStyleIndex(newStyles, mergeStyle(current, { numberFormat: dateFmt }));
        }
        sheet.cells.set(key, { value, styleIndex });
      }
    }

    const after = new Map<string, Cell | undefined>([[key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined]]);
    undoMgr.push({ type: "edit", sheetId: sheet.id, before, after });

    recalcDirty(sheet, new Set([key]), s.sheets);

    // Check data validation (warn but don't block)
    const valRule = getValidationRule(sheet, row, col);
    let warning: string | null = null;
    if (valRule) {
      const cellAfter = sheet.cells.get(key);
      const cellVal = cellAfter?.formula ? cellAfter.computedValue ?? null : cellAfter?.value ?? null;
      const result = validateValue(cellVal, valRule);
      if (!result.valid) {
        warning = result.message || 'Validation failed';
      }
    }
    set(newStyles
      ? { sheets: [...s.sheets], styles: newStyles, lastValidationWarning: warning }
      : { sheets: [...s.sheets], lastValidationWarning: warning });
  },

  setCellFormula: (row, col, formula) => {
    get().setCellValue(row, col, `=${formula}`);
  },

  setMultipleCells: (entries) => {
    const s = get();
    const sheet = s.activeSheet();
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    for (const [key, cell] of entries) {
      const { row, col } = parseKey(key);
      if (!isCellEditable(sheet, row, col)) continue;
      before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
      sheet.cells.set(key, cell);
      after.set(key, { ...cell });
      dirty.add(key);
    }

    undoMgr.push({ type: "multi-edit", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  deleteCells: () => {
    const s = get();
    const sheet = s.activeSheet();
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          if (!isCellEditable(sheet, r, c)) continue;
          const key = cellKey(r, c);
          const existing = sheet.cells.get(key);
          if (existing) {
            before.set(key, { ...existing });
            sheet.cells.delete(key);
            after.set(key, undefined);
            dirty.add(key);
          }
        }
      }
    }

    if (dirty.size > 0) {
      undoMgr.push({ type: "delete", sheetId: sheet.id, before, after });
      recalcDirty(sheet, dirty, s.sheets);
      set({ sheets: [...s.sheets] });
    }
  },

  setActive: (row, col) => {
    set({
      selection: {
        active: { row, col },
        ranges: [{ start: { row, col }, end: { row, col } }],
      },
      isEditing: false,
    });
  },

  setSelection: (sel) => set({ selection: sel }),

  extendSelection: (row, col) => {
    const s = get();
    const ranges = [...s.selection.ranges];
    if (ranges.length > 0) {
      ranges[ranges.length - 1] = { start: s.selection.active, end: { row, col } };
    }
    set({ selection: { ...s.selection, ranges } });
  },

  selectAll: () => {
    const sheet = get().activeSheet();
    const mr = maxUsedRow(sheet);
    const mc = maxUsedCol(sheet);
    set({
      selection: {
        active: { row: 0, col: 0 },
        ranges: [{ start: { row: 0, col: 0 }, end: { row: Math.max(mr, 50), col: Math.max(mc, 25) } }],
      },
    });
  },

  moveActive: (dRow, dCol, extend) => {
    const s = get();
    const newRow = Math.max(0, s.selection.active.row + dRow);
    const newCol = Math.max(0, s.selection.active.col + dCol);
    if (extend) {
      get().extendSelection(newRow, newCol);
    } else {
      get().setActive(newRow, newCol);
    }
  },

  startEditing: (initialValue) => {
    const s = get();
    const sheet = s.activeSheet();
    const { row, col } = s.selection.active;
    if (!isCellEditable(sheet, row, col)) {
      set({ protectionMessage: "This cell is on a protected sheet. To make changes, unprotect the sheet." });
      return;
    }
    const cell = s.activeCell();
    const style = cell?.styleIndex != null ? s.styles[cell.styleIndex] : undefined;
    const editValue = initialValue ?? (cell?.formula ? `=${cell.formula}` : dateEditText(cell?.value ?? null, style?.numberFormat) ?? formatCellValue(cell?.value ?? null));
    set({ isEditing: true, editValue, protectionMessage: null });
  },

  setEditValue: (value) => set({ editValue: value }),

  commitEdit: () => {
    const s = get();
    if (!s.isEditing) return;
    const { row, col } = s.selection.active;
    // Validate before commit
    const sheet = s.activeSheet();
    const rule = getValidationRule(sheet, row, col);
    if (rule) {
      const raw = s.editValue;
      const testVal = raw.startsWith('=') ? raw : (isNaN(Number(raw)) ? raw : Number(raw));
      const result = validateValue(testVal, rule);
      if (!result.valid) {
        if (result.errorStyle === 'stop') {
          // Block entry — keep editing, show error
          set({ lastValidationWarning: result.message || 'Invalid value' });
          return;
        }
        // Warning/info — allow but show message
        set({ lastValidationWarning: result.message || 'Warning: value may be invalid' });
      } else {
        set({ lastValidationWarning: null });
      }
    }
    s.setCellValue(row, col, s.editValue);
    set({ isEditing: false, editValue: "" });
  },

  cancelEdit: () => set({ isEditing: false, editValue: "" }),

  applyStyle: (patch) => {
    recordMacro("applyStyle", { style: patch });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowFormatCells")) {
      set({ protectionMessage: "Cannot format cells on a protected sheet" });
      return;
    }
    const styles = [...s.styles];
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();

    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          let cell = sheet.cells.get(key);
          before.set(key, cell ? { ...cell } : undefined);

          if (!cell) {
            cell = { value: null };
            sheet.cells.set(key, cell);
          }

          const currentStyle = cell.styleIndex != null ? styles[cell.styleIndex] : undefined;
          const newStyle = mergeStyle(currentStyle, patch);
          cell.styleIndex = getOrCreateStyleIndex(styles, newStyle);
          after.set(key, { ...cell });
        }
      }
    }

    undoMgr.push({ type: "format", sheetId: sheet.id, before, after });
    set({ sheets: [...s.sheets], styles });
  },

  applyOutsideBorders: (border) => {
    recordMacro("applyOutsideBorders", { border });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowFormatCells")) {
      set({ protectionMessage: "Cannot format cells on a protected sheet" });
      return;
    }
    const styles = [...s.styles];
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();

    // Only the outer edges of each selection rectangle get borders; interior
    // shared edges stay unbordered. Single-cell selections get all four sides.
    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          let cell = sheet.cells.get(key);
          before.set(key, cell ? { ...cell } : undefined);

          if (!cell) {
            cell = { value: null };
            sheet.cells.set(key, cell);
          }

          const patch: Partial<CellStyle> = {};
          if (r === n.start.row) patch.borderTop = border;
          if (r === n.end.row) patch.borderBottom = border;
          if (c === n.start.col) patch.borderLeft = border;
          if (c === n.end.col) patch.borderRight = border;
          if (Object.keys(patch).length === 0) continue;

          const currentStyle = cell.styleIndex != null ? styles[cell.styleIndex] : undefined;
          const newStyle = mergeStyle(currentStyle, patch);
          cell.styleIndex = getOrCreateStyleIndex(styles, newStyle);
          after.set(key, { ...cell });
        }
      }
    }

    if (before.size > 0) {
      undoMgr.push({ type: "format", sheetId: sheet.id, before, after });
      set({ sheets: [...s.sheets], styles });
    }
  },

  clearFormat: () => {
    recordMacro("clearFormat", {});
    const s = get();
    const sheet = s.activeSheet();
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();

    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          const cell = sheet.cells.get(key);
          if (cell && cell.styleIndex != null) {
            before.set(key, { ...cell });
            cell.styleIndex = undefined;
            after.set(key, { ...cell });
          }
        }
      }
    }

    if (before.size > 0) {
      undoMgr.push({ type: "clear-format", sheetId: sheet.id, before, after });
      set({ sheets: [...s.sheets] });
    }
  },

  setSheetProtection: (sheetId, protection) => {
    const s = get();
    const sheets = s.sheets.map(sh => sh.id === sheetId ? { ...sh, protection } : sh);
    set({ sheets });
  },

  unprotectSheet: async (sheetId, password?) => {
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === sheetId);
    if (!sheet || !sheet.protection?.enabled) return true;
    // A password-protected sheet requires the correct password to unprotect. This is the
    // single verification path shared by the dialog and the REST set_protection route.
    if (sheet.protection.passwordHash) {
      const ok = await verifySecret(password ?? "", sheet.protection.passwordHash);
      if (!ok) return false;
    }
    const sheets = get().sheets.map(sh => sh.id === sheetId ? { ...sh, protection: { ...sh.protection!, enabled: false } } : sh);
    set({ sheets });
    return true;
  },

  addProtectedRange: (sheetId, range) => {
    const s = get();
    const sheets = s.sheets.map(sh => {
      if (sh.id !== sheetId) return sh;
      const existing = sh.protectedRanges ?? [];
      return { ...sh, protectedRanges: [...existing, range] };
    });
    set({ sheets });
  },

  removeProtectedRange: (sheetId, rangeId) => {
    const s = get();
    const sheets = s.sheets.map(sh => {
      if (sh.id !== sheetId) return sh;
      return { ...sh, protectedRanges: (sh.protectedRanges ?? []).filter(r => r.id !== rangeId) };
    });
    set({ sheets });
  },

  toggleCellLock: (row, col) => {
    const s = get();
    const sheet = s.activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key);
    // Toggle cell-level locked flag (undefined/true -> false, false -> undefined)
    const isCurrentlyLocked = cell?.locked !== false;
    if (cell) {
      if (isCurrentlyLocked) {
        cell.locked = false;
      } else {
        delete cell.locked; // back to default (locked)
      }
    } else {
      // Create a cell just for the lock status
      sheet.cells.set(key, { value: null, locked: false });
    }
    set({ sheets: [...s.sheets] });
  },

  toggleSelectionLock: () => {
    const s = get();
    const sheet = s.activeSheet();
    // Determine if most selected cells are locked or unlocked
    let lockedCount = 0;
    let totalCount = 0;
    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          totalCount++;
          const cell = sheet.cells.get(cellKey(r, c));
          if (cell?.locked !== false) lockedCount++;
        }
      }
    }
    // If majority locked, unlock them. If majority unlocked, lock them.
    const shouldUnlock = lockedCount > totalCount / 2;
    for (const range of s.selection.ranges) {
      const n = normalizeRange(range);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          const cell = sheet.cells.get(key);
          if (shouldUnlock) {
            if (cell) {
              cell.locked = false;
            } else {
              sheet.cells.set(key, { value: null, locked: false });
            }
          } else {
            if (cell) {
              delete cell.locked; // back to default (locked)
            }
          }
        }
      }
    }
    set({ sheets: [...s.sheets] });
  },

  isCellLocked: (row, col) => {
    const s = get();
    const sheet = s.activeSheet();
    return !isCellEditable(sheet, row, col);
  },

  addSheet: () => {
    const s = get();
    const name = nextSheetName(s.sheets.map(sh => sh.name));
    const sheet = createSheet(generateSheetId(), name);
    set({
      sheets: [...s.sheets, sheet],
      activeSheetId: sheet.id,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      // `spillRanges` is the ACTIVE sheet's projection (see setActiveSheet), and
      // this changes the active sheet — so it has to be re-projected here too.
      // A brand-new sheet is blank, so its projection is empty; leaving the
      // previous sheet's ranges in the store instead meant the sheet the user
      // just left kept its spill cells drawn AND write-protected at the same
      // coordinates on the new blank one.
      spillRanges: arrayFormulaEngine.getSpillRanges(sheet.id),
    });
  },

  // Append an externally-built sheet (CSV / URL import) to the CURRENT workbook and
  // make it active. `lib/fileTypes.ts` documents importCSVToSheet as importing into a
  // new sheet, but both import paths used to call loadSheets([sheet], [], 0), which
  // replaces the workbook wholesale — every other sheet, the styles, pivots, slicers,
  // scenarios and the undo history were destroyed with no prompt and no undo. Returns
  // the (possibly disambiguated) sheet name so callers can report what was created.
  addImportedSheet: (sheet, formats) => {
    const s = get();
    const taken = new Set(s.sheets.map(sh => sh.name));
    let name = sheet.name;
    for (let n = 2; taken.has(name); n++) name = `${sheet.name} (${n})`;
    const added: Sheet = name === sheet.name ? sheet : { ...sheet, name };
    const sheets = [...s.sheets, added];
    // Trust is a property of the WHOLE workbook, and this operation only APPENDS
    // to a workbook the user already has open. Re-arming the gate here would
    // punish the wrong file: the CSV/URL/wizard paths that call this build their
    // cells through parseCSV/the wizard dataset, which produce `value`-only cells
    // (parseInput never yields a `formula`), and recalcSheet only evaluates
    // `cell.formula` — so appended content has NO way to reach a resolver. The
    // user would have lost the external-content decision they already made for
    // their own workbook, and every cached IMPORTRANGE/=AI result in it, in
    // exchange for nothing.
    //
    // The gate still fires for content that CAN act: if the appended sheet
    // carries even one formula, this is no longer a value-only append, so it is
    // treated as the workbook boundary it effectively is. That keeps the
    // decision tied to what the content can do rather than to which caller
    // happened to build it.
    const carriesFormulas = (() => {
      for (const cell of added.cells.values()) {
        if (typeof cell.formula === "string" && cell.formula.length > 0) return true;
      }
      return false;
    })();
    if (carriesFormulas) {
      markWorkbookUntrusted();
      clearAsyncCellCaches();
    }
    let styles = s.styles;
    if (formats && formats.size > 0) {
      styles = [...s.styles];
      for (const [key, fmt] of formats) {
        const cell = added.cells.get(key);
        if (cell) cell.styleIndex = getOrCreateStyleIndex(styles, { numberFormat: fmt });
      }
    }
    // Evaluate the appended sheet in the context of the whole workbook
    // (cross-sheet references resolve, which they could not when the import
    // replaced everything) and register any spills.
    recalcSheet(added, styles, sheets);
    // Workbook-wide rebuild: every sheet keeps its OWN partition, so the sheets
    // already open keep their spill protection while the new sheet gains its own.
    arrayFormulaEngine.rebuildFromSheets(sheets);
    set({
      sheets,
      ...(formats && formats.size > 0 ? { styles } : {}),
      activeSheetId: added.id,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      isEditing: false,
      spillRanges: arrayFormulaEngine.getSpillRanges(added.id),
    });
    return name;
  },

  duplicateSheet: (id) => {
    const s = get();
    const source = s.sheets.find(sh => sh.id === id);
    if (!source) return;
    const newId = generateSheetId();
    const newName = source.name + " (Copy)";
    const clone: Sheet = {
      ...source,
      id: newId,
      name: newName,
      cells: new Map(source.cells),
      columns: new Map(source.columns),
      rows: new Map(source.rows),
      charts: new Map(source.charts),
      conditionalFormats: source.conditionalFormats ? [...source.conditionalFormats] : undefined,
      validationRules: source.validationRules ? [...source.validationRules] : undefined,
      mergedCells: source.mergedCells ? [...source.mergedCells] : undefined,
      namedRanges: source.namedRanges ? new Map(source.namedRanges) : undefined,
      hiddenRows: source.hiddenRows ? new Set(source.hiddenRows) : undefined,
      lockedCells: source.lockedCells ? new Set(source.lockedCells) : undefined,
    };
    const idx = s.sheets.findIndex(sh => sh.id === id);
    const newSheets = [...s.sheets];
    newSheets.splice(idx + 1, 0, clone);
    // The clone's cells carry the source's `spilledFrom` markers, so it needs its
    // OWN copy of the source's spill state — deep, because clearing or re-spilling
    // on the copy must not reach into the original's tracked range.
    arrayFormulaEngine.copySheetState(id, newId);
    set({
      sheets: newSheets,
      activeSheetId: newId,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      spillRanges: arrayFormulaEngine.getSpillRanges(newId),
    });
  },

  deleteSheet: (id) => {
    const s = get();
    if (s.sheets.length <= 1) return;
    const idx = s.sheets.findIndex(sh => sh.id === id);
    const newSheets = s.sheets.filter(sh => sh.id !== id);
    const newActiveId = s.activeSheetId === id
      ? newSheets[Math.min(idx, newSheets.length - 1)].id
      : s.activeSheetId;
    // Drop the deleted sheet's partition (it can never be reached again) and
    // re-project the surviving active sheet's ranges for the grid.
    arrayFormulaEngine.dropSheet(id);
    set({
      sheets: newSheets,
      activeSheetId: newActiveId,
      spillRanges: arrayFormulaEngine.getSpillRanges(newActiveId),
    });
  },

  renameSheet: (id, name) => {
    const s = get();
    const sheets = s.sheets.map(sh => sh.id === id ? { ...sh, name } : sh);
    set({ sheets });
  },

  setSheetTabColor: (id, color) => {
    const s = get();
    const sheets = s.sheets.map(sh => sh.id === id ? { ...sh, tabColor: color } : sh);
    set({ sheets });
  },

  setSheetPageSetup: (id, pageSetup) => {
    const s = get();
    const sheets = s.sheets.map(sh => sh.id === id ? { ...sh, pageSetup } : sh);
    set({ sheets });
  },

  setActiveSheet: (id) => {
    set({
      activeSheetId: id,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      isEditing: false,
      // `spillRanges` is the ACTIVE sheet's slice, so switching sheets has to
      // re-project it — otherwise the grid keeps drawing (and protecting) the
      // previous sheet's spill cells at the same coordinates on this one.
      spillRanges: arrayFormulaEngine.getSpillRanges(id),
    });
  },

  reorderSheet: (fromIndex, toIndex) => {
    const s = get();
    const sheets = [...s.sheets];
    const [moved] = sheets.splice(fromIndex, 1);
    sheets.splice(toIndex, 0, moved);
    set({ sheets });
  },

  insertRows: (at, count) => {
    recordMacro("insertRows", { at, count });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowInsertRows")) {
      set({ protectionMessage: "Cannot insert rows on a protected sheet" });
      return;
    }
    const beforeSnap = snapshotCells(sheet.cells);
    const newCells = new Map<string, Cell>();

    for (const [key, cell] of sheet.cells) {
      const { row, col } = parseKey(key);
      if (row >= at) {
        newCells.set(cellKey(row + count, col), cell);
      } else {
        newCells.set(key, cell);
      }
      // Adjust formulas
      if (cell.formula) {
        cell.formula = adjustFormula(cell.formula, count, 0, at, 0);
      }
    }
    sheet.cells = newCells;
    pushCellsUndo(sheet.id, beforeSnap, newCells);

    // Adjust row heights
    const newRows = new Map<number, { height: number }>();
    for (const [row, def] of sheet.rows) {
      newRows.set(row >= at ? row + count : row, def);
    }
    sheet.rows = newRows;

    clearFormulaCache(sheet.id);
    invalidatePrefixSums(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  deleteRows: (from, count) => {
    recordMacro("deleteRows", { from, count });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowDeleteRows")) {
      set({ protectionMessage: "Cannot delete rows on a protected sheet" });
      return;
    }
    const beforeSnap = snapshotCells(sheet.cells);
    const newCells = new Map<string, Cell>();

    for (const [key, cell] of sheet.cells) {
      const { row, col } = parseKey(key);
      if (row >= from && row < from + count) continue; // deleted
      const newRow = row >= from + count ? row - count : row;
      newCells.set(cellKey(newRow, col), cell);
      if (cell.formula) {
        cell.formula = adjustFormula(cell.formula, -count, 0, from, 0);
      }
    }
    sheet.cells = newCells;
    pushCellsUndo(sheet.id, beforeSnap, newCells);

    clearFormulaCache(sheet.id);
    invalidatePrefixSums(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  insertCols: (at, count) => {
    recordMacro("insertCols", { at, count });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowInsertColumns")) {
      set({ protectionMessage: "Cannot insert columns on a protected sheet" });
      return;
    }
    const beforeSnap = snapshotCells(sheet.cells);
    const newCells = new Map<string, Cell>();

    for (const [key, cell] of sheet.cells) {
      const { row, col } = parseKey(key);
      if (col >= at) {
        newCells.set(cellKey(row, col + count), cell);
      } else {
        newCells.set(key, cell);
      }
      if (cell.formula) {
        cell.formula = adjustFormula(cell.formula, 0, count, 0, at);
      }
    }
    sheet.cells = newCells;
    pushCellsUndo(sheet.id, beforeSnap, newCells);

    const newCols = new Map<number, { width: number }>();
    for (const [col, def] of sheet.columns) {
      newCols.set(col >= at ? col + count : col, def);
    }
    sheet.columns = newCols;

    clearFormulaCache(sheet.id);
    invalidatePrefixSums(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  deleteCols: (from, count) => {
    recordMacro("deleteCols", { from, count });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowDeleteColumns")) {
      set({ protectionMessage: "Cannot delete columns on a protected sheet" });
      return;
    }
    const beforeSnap = snapshotCells(sheet.cells);
    const newCells = new Map<string, Cell>();

    for (const [key, cell] of sheet.cells) {
      const { row, col } = parseKey(key);
      if (col >= from && col < from + count) continue;
      const newCol = col >= from + count ? col - count : col;
      newCells.set(cellKey(row, newCol), cell);
      if (cell.formula) {
        cell.formula = adjustFormula(cell.formula, 0, -count, 0, from);
      }
    }
    sheet.cells = newCells;
    pushCellsUndo(sheet.id, beforeSnap, newCells);

    clearFormulaCache(sheet.id);
    invalidatePrefixSums(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  resizeCol: (col, width) => {
    recordMacro("resizeCol", { col, width });
    const s = get();
    const sheet = s.activeSheet();
    sheet.columns.set(col, { width: Math.max(MIN_COL_WIDTH, width) });
    invalidatePrefixSums(sheet.id, "col");
    set({ sheets: [...s.sheets] });
  },

  autoFitCol: (col) => {
    const s = get();
    const sheet = s.activeSheet();
    // Measure max content width in this column
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.font = "13px -apple-system, BlinkMacSystemFont, sans-serif";
    let maxW = 40; // minimum
    for (const [key, cell] of sheet.cells.entries()) {
      const [, c] = key.split(",").map(Number);
      if (c !== col) continue;
      const text = cell.computedValue?.toString() ?? cell.value?.toString() ?? "";
      const w = ctx.measureText(text).width + 16; // padding
      if (w > maxW) maxW = w;
    }
    sheet.columns.set(col, { width: Math.min(Math.max(maxW, 40), 400) });
    invalidatePrefixSums(sheet.id, "col");
    set({ sheets: [...s.sheets] });
  },

  autoFitRow: (row) => {
    const s = get();
    const sheet = s.activeSheet();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.font = "13px -apple-system, BlinkMacSystemFont, sans-serif";
    let maxH = MIN_ROW_HEIGHT;
    for (const [key, cell] of sheet.cells.entries()) {
      const [r] = key.split(",").map(Number);
      if (r !== row) continue;
      const text = cell.computedValue?.toString() ?? cell.value?.toString() ?? "";
      const lines = text.split("\n").length;
      const h = Math.max(lines * 20, 24); // ~20px per line
      if (h > maxH) maxH = h;
    }
    sheet.rows.set(row, { height: Math.min(Math.max(maxH, MIN_ROW_HEIGHT), 400) });
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  resizeRow: (row, height) => {
    recordMacro("resizeRow", { row, height });
    const s = get();
    const sheet = s.activeSheet();
    sheet.rows.set(row, { height: Math.max(MIN_ROW_HEIGHT, height) });
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  setFrozenRows: (count) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.frozenRows = count;
    set({ sheets: [...s.sheets] });
  },

  setFrozenCols: (count) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.frozenCols = count;
    set({ sheets: [...s.sheets] });
  },

  addChart: (chart) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.charts.set(chart.id, chart);
    set({ sheets: [...s.sheets] });
  },

  deleteChart: (chartId) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.charts.delete(chartId);
    set({ sheets: [...s.sheets] });
  },

  updateChart: (chartId, patch) => {
    const s = get();
    const sheet = s.activeSheet();
    const chart = sheet.charts.get(chartId);
    if (!chart) return;
    sheet.charts.set(chartId, { ...chart, ...patch });
    set({ sheets: [...s.sheets] });
  },

  addConditionalFormat: (rule) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.conditionalFormats) sheet.conditionalFormats = [];
    sheet.conditionalFormats.push(rule);
    set({ sheets: [...s.sheets] });
  },

  deleteConditionalFormat: (ruleId) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.conditionalFormats) return;
    sheet.conditionalFormats = sheet.conditionalFormats.filter(r => r.id !== ruleId);
    set({ sheets: [...s.sheets] });
  },

  updateConditionalFormat: (ruleId, patch) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.conditionalFormats) return;
    const idx = sheet.conditionalFormats.findIndex(r => r.id === ruleId);
    if (idx < 0) return;
    sheet.conditionalFormats[idx] = { ...sheet.conditionalFormats[idx], ...patch };
    set({ sheets: [...s.sheets] });
  },

  addValidationRule: (rule) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.validationRules) sheet.validationRules = [];
    sheet.validationRules.push(rule);
    set({ sheets: [...s.sheets] });
  },

  deleteValidationRule: (index) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.validationRules) return;
    sheet.validationRules.splice(index, 1);
    set({ sheets: [...s.sheets] });
  },

  updateValidationRule: (index, patch) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.validationRules || !sheet.validationRules[index]) return;
    sheet.validationRules[index] = { ...sheet.validationRules[index], ...patch };
    set({ sheets: [...s.sheets] });
  },

  setValidation: (sheetId, row, col, validation) => {
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === sheetId);
    if (!sheet) return;
    // Replace or add rule for a single cell
    const cellRange = { start: { row, col }, end: { row, col } };
    const rule = { ...validation, range: cellRange };
    if (!sheet.validationRules) sheet.validationRules = [];
    // Remove any existing rule that covers exactly this cell range
    sheet.validationRules = sheet.validationRules.filter(r =>
      !(r.range.start.row === row && r.range.start.col === col && r.range.end.row === row && r.range.end.col === col)
    );
    sheet.validationRules.push(rule);
    set({ sheets: [...s.sheets] });
  },

  clearValidation: (sheetId, row, col) => {
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === sheetId);
    if (!sheet || !sheet.validationRules) return;
    sheet.validationRules = sheet.validationRules.filter(r => {
      const { start, end } = r.range;
      const r0 = Math.min(start.row, end.row);
      const r1 = Math.max(start.row, end.row);
      const c0 = Math.min(start.col, end.col);
      const c1 = Math.max(start.col, end.col);
      // Remove rules that include this cell
      return !(row >= r0 && row <= r1 && col >= c0 && col <= c1);
    });
    set({ sheets: [...s.sheets] });
  },

  validateCellValue: (sheetId, row, col, value) => {
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === sheetId);
    if (!sheet) return { valid: true };
    const rule = getValidationRule(sheet, row, col);
    if (!rule) return { valid: true };
    return validateValue(value, rule);
  },

  copy: () => {
    const s = get();
    const sheet = s.activeSheet();
    const range = s.selection.ranges[0];
    if (!range) return;
    const clip = copyToClipboard(sheet, range, s.styles, false);
    set({ internalClipboard: clip });
  },

  cut: () => {
    const s = get();
    const sheet = s.activeSheet();
    const range = s.selection.ranges[0];
    if (!range) return;
    const clip = copyToClipboard(sheet, range, s.styles, true);
    set({ internalClipboard: clip });
  },

  paste: () => {
    const s = get();
    const clip = s.internalClipboard;
    if (!clip) {
      // Try system clipboard
      navigator.clipboard.readText().then(text => {
        if (text) get().pasteFromSystem(text);
      }).catch(() => {});
      return;
    }

    const sheet = s.activeSheet();
    const { row: startRow, col: startCol } = s.selection.active;
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    const srcSheet = clip.isCut ? s.sheets.find(sh => sh.id === clip.sourceSheetId) : undefined;
    if (srcSheet) {
      const n = normalizeRange(clip.sourceRange);
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          const cell = srcSheet.cells.get(key);
          const undoKey = srcSheet.id === sheet.id ? key : `${srcSheet.id}|${key}`;
          if (!before.has(undoKey)) before.set(undoKey, cell ? { ...cell } : undefined);
          srcSheet.cells.delete(key);
          after.set(undoKey, undefined);
        }
      }
    }

    for (const [relKey, cell] of clip.cells) {
      const { row: rr, col: rc } = parseKey(relKey);
      const key = cellKey(startRow + rr, startCol + rc);
      if (!before.has(key)) before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
      sheet.cells.set(key, { ...cell });
      after.set(key, { ...cell });
      dirty.add(key);
    }

    if (clip.isCut) {
      set({ internalClipboard: null });
    }

    undoMgr.push({ type: "paste", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  pasteValuesOnly: () => {
    const s = get();
    const clip = s.internalClipboard;
    if (!clip) return;
    const sheet = s.activeSheet();
    const { row: startRow, col: startCol } = s.selection.active;
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();
    for (const [relKey, cell] of clip.cells) {
      const { row: rr, col: rc } = parseKey(relKey);
      const key = cellKey(startRow + rr, startCol + rc);
      const existing = sheet.cells.get(key);
      before.set(key, existing ? { ...existing } : undefined);
      const valOnly: Cell = { value: cell.formula ? cell.computedValue ?? cell.value : cell.value };
      if (existing?.styleIndex !== undefined) valOnly.styleIndex = existing.styleIndex;
      sheet.cells.set(key, valOnly);
      after.set(key, { ...valOnly });
      dirty.add(key);
    }
    undoMgr.push({ type: "paste", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  pasteFormatOnly: () => {
    const s = get();
    const clip = s.internalClipboard;
    if (!clip) return;
    const sheet = s.activeSheet();
    const { row: startRow, col: startCol } = s.selection.active;
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    for (const [relKey, cell] of clip.cells) {
      const { row: rr, col: rc } = parseKey(relKey);
      const key = cellKey(startRow + rr, startCol + rc);
      const existing = sheet.cells.get(key);
      if (!existing) continue;
      before.set(key, { ...existing });
      const updated = { ...existing, styleIndex: cell.styleIndex };
      sheet.cells.set(key, updated);
      after.set(key, { ...updated });
    }
    undoMgr.push({ type: "paste", sheetId: sheet.id, before, after });
    set({ sheets: [...s.sheets] });
  },

  pasteTransposed: () => {
    const s = get();
    const clip = s.internalClipboard;
    if (!clip) return;
    const sheet = s.activeSheet();
    const { row: startRow, col: startCol } = s.selection.active;
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    for (const [relKey, cell] of clip.cells) {
      const { row: rr, col: rc } = parseKey(relKey);
      // Swap row/col for transpose
      const key = cellKey(startRow + rc, startCol + rr);
      before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
      sheet.cells.set(key, { ...cell });
      after.set(key, { ...cell });
      dirty.add(key);
    }

    undoMgr.push({ type: "paste", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  textToColumns: (delimiter: string) => {
    const s = get();
    const sheet = s.activeSheet();
    const range = s.selection.ranges[0];
    if (!range) return;
    const n = normalizeRange(range);
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    for (let r = n.start.row; r <= n.end.row; r++) {
      const srcKey = cellKey(r, n.start.col);
      const srcCell = sheet.cells.get(srcKey);
      if (!srcCell || srcCell.value == null) continue;
      const text = String(srcCell.value);
      const parts = delimiter === "\\t" ? text.split("\t") : text.split(delimiter);

      for (let ci = 0; ci < parts.length; ci++) {
        const key = cellKey(r, n.start.col + ci);
        before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
        const val = parts[ci].trim();
        const parsed = parseInput(val);
        const cell: Cell = { value: parsed };
        sheet.cells.set(key, cell);
        after.set(key, { ...cell });
        dirty.add(key);
      }
    }

    undoMgr.push({ type: "text-to-columns", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  removeDuplicates: (columns?: number[]) => {
    const s = get();
    const sheet = s.activeSheet();
    const range = s.selection.ranges[0];
    if (!range) return { removedCount: 0, keptCount: 0 };
    const n = normalizeRange(range);
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();

    // Determine which columns to compare
    const checkCols = columns ?? Array.from({ length: n.end.col - n.start.col + 1 }, (_, i) => n.start.col + i);

    // Build row fingerprints
    const seen = new Set<string>();
    const duplicateRows: number[] = [];

    for (let r = n.start.row; r <= n.end.row; r++) {
      const fingerprint = checkCols.map(c => {
        const cell = sheet.cells.get(cellKey(r, c));
        return cell?.value?.toString() ?? "";
      }).join("\x00");

      if (seen.has(fingerprint)) {
        duplicateRows.push(r);
      } else {
        seen.add(fingerprint);
      }
    }

    // Remove duplicate rows by clearing their cells and shifting data up
    if (duplicateRows.length > 0) {
      // Collect all non-duplicate rows in order
      const keptRows: number[] = [];
      for (let r = n.start.row; r <= n.end.row; r++) {
        if (!duplicateRows.includes(r)) keptRows.push(r);
      }

      // Snapshot before state for all rows in range
      for (let r = n.start.row; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
        }
      }

      // Rewrite: place kept rows starting at n.start.row
      for (let i = 0; i < keptRows.length; i++) {
        const srcRow = keptRows[i];
        const destRow = n.start.row + i;
        for (let c = n.start.col; c <= n.end.col; c++) {
          const destKey = cellKey(destRow, c);
          const srcKey = cellKey(srcRow, c);
          const srcCell = sheet.cells.get(srcKey);
          if (srcCell) {
            sheet.cells.set(destKey, { ...srcCell });
            after.set(destKey, { ...srcCell });
          } else {
            sheet.cells.delete(destKey);
            after.set(destKey, undefined);
          }
          dirty.add(destKey);
        }
      }

      // Clear remaining rows
      for (let r = n.start.row + keptRows.length; r <= n.end.row; r++) {
        for (let c = n.start.col; c <= n.end.col; c++) {
          const key = cellKey(r, c);
          sheet.cells.delete(key);
          after.set(key, undefined);
          dirty.add(key);
        }
      }

      undoMgr.push({ type: "remove-duplicates", sheetId: sheet.id, before, after });
      recalcDirty(sheet, dirty, s.sheets);
      set({ sheets: [...s.sheets] });
    }

    return { removedCount: duplicateRows.length, keptCount: seen.size };
  },

  pasteFromSystem: (text) => {
    const { values, rows, cols } = parseTSV(text);
    void rows;
    void cols;
    const s = get();
    const sheet = s.activeSheet();
    const { row: startRow, col: startCol } = s.selection.active;
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const dirty = new Set<string>();
    const styles = [...s.styles];

    for (let r = 0; r < values.length; r++) {
      for (let c = 0; c < values[r].length; c++) {
        const key = cellKey(startRow + r, startCol + c);
        const val = values[r][c];
        before.set(key, sheet.cells.get(key) ? { ...sheet.cells.get(key)! } : undefined);
        if (val === null) {
          sheet.cells.delete(key);
          after.set(key, undefined);
        } else {
          const parsed = parseInput(val);
          const existing = sheet.cells.get(key);
          let styleIndex = existing?.styleIndex;
          const dateFmt = dateInputFormat(val);
          if (dateFmt !== null && !(styleIndex != null && styles[styleIndex]?.numberFormat)) {
            const current = styleIndex != null ? styles[styleIndex] : undefined;
            styleIndex = getOrCreateStyleIndex(styles, mergeStyle(current, { numberFormat: dateFmt }));
          }
          const cell: Cell = styleIndex === undefined ? { value: parsed } : { value: parsed, styleIndex };
          sheet.cells.set(key, cell);
          after.set(key, { ...cell });
        }
        dirty.add(key);
      }
    }

    undoMgr.push({ type: "paste-system", sheetId: sheet.id, before, after });
    recalcDirty(sheet, dirty, s.sheets);
    set({ sheets: [...s.sheets], styles });
  },

  autoFillTo: (targetRange) => {
    const s = get();
    const sheet = s.activeSheet();
    const srcRange = s.selection.ranges[0];
    if (!srcRange) return;

    const newCells = autoFill(sheet, srcRange, targetRange);
    const entries: [string, Cell][] = Array.from(newCells.entries());
    get().setMultipleCells(entries);
  },

  sortColumn: (col, ascending) => {
    recordMacro("sortColumn", { col, ascending });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowSort")) {
      set({ protectionMessage: "Cannot sort on a protected sheet" });
      return;
    }
    const mr = maxUsedRow(sheet);

    // Collect row data
    const rowData: { row: number; sortVal: CellValue }[] = [];
    for (let r = 0; r <= mr; r++) {
      const cell = sheet.cells.get(cellKey(r, col));
      rowData.push({ row: r, sortVal: cell?.formula ? cell.computedValue ?? null : cell?.value ?? null });
    }

    rowData.sort((a, b) => {
      const av = a.sortVal, bv = b.sortVal;
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === "number" && typeof bv === "number") return ascending ? av - bv : bv - av;
      const sa = String(av).toLowerCase(), sb = String(bv).toLowerCase();
      return ascending ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });

    // Rebuild cells with new row order
    const mc = maxUsedCol(sheet);
    const oldCells = sheet.cells;
    const newCells = new Map<string, Cell>();
    for (let newRow = 0; newRow < rowData.length; newRow++) {
      const oldRow = rowData[newRow].row;
      for (let c = 0; c <= mc; c++) {
        const cell = oldCells.get(cellKey(oldRow, c));
        if (cell) newCells.set(cellKey(newRow, c), cell);
      }
    }
    sheet.cells = newCells;

    // Record a reversible undo entry so Ctrl+Z after a sort restores the
    // original order instead of popping the previous edit and corrupting data.
    pushCellsUndo(sheet.id, snapshotCells(oldCells), newCells);

    clearFormulaCache(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  multiSort: (levels) => {
    if (levels.length === 0) return;
    recordMacro("multiSort", { levels });
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowSort")) {
      set({ protectionMessage: "Cannot sort on a protected sheet" });
      return;
    }
    const mr = maxUsedRow(sheet);
    const mc = maxUsedCol(sheet);

    // Build row index array
    const rowIndices: number[] = [];
    for (let r = 0; r <= mr; r++) rowIndices.push(r);

    // Sort using all levels
    rowIndices.sort((a, b) => {
      for (const level of levels) {
        const cellA = sheet.cells.get(cellKey(a, level.col));
        const cellB = sheet.cells.get(cellKey(b, level.col));
        const av: CellValue = cellA?.formula ? cellA.computedValue ?? null : cellA?.value ?? null;
        const bv: CellValue = cellB?.formula ? cellB.computedValue ?? null : cellB?.value ?? null;
        if (av === bv) continue;
        if (av === null) return 1;
        if (bv === null) return -1;
        let cmp = 0;
        if (typeof av === "number" && typeof bv === "number") {
          cmp = av - bv;
        } else {
          cmp = String(av).toLowerCase().localeCompare(String(bv).toLowerCase());
        }
        if (cmp !== 0) return level.ascending ? cmp : -cmp;
      }
      return 0;
    });

    // Rebuild cells with new row order
    const beforeSnap = snapshotCells(sheet.cells);
    const newCells = new Map<string, Cell>();
    for (let newRow = 0; newRow < rowIndices.length; newRow++) {
      const oldRow = rowIndices[newRow];
      for (let c = 0; c <= mc; c++) {
        const cell = sheet.cells.get(cellKey(oldRow, c));
        if (cell) newCells.set(cellKey(newRow, c), cell);
      }
    }
    sheet.cells = newCells;
    pushCellsUndo(sheet.id, beforeSnap, newCells);

    clearFormulaCache(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  toggleFilter: (col) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!isProtectionAllowed(sheet, "allowFilter")) {
      set({ protectionMessage: "Cannot use filters on a protected sheet" });
      return;
    }
    if (sheet.filterColumn === col) {
      sheet.filterColumn = undefined;
      sheet.filterValues = undefined;
      sheet.hiddenRows = undefined;
      invalidatePrefixSums(sheet.id, "row");
    } else {
      sheet.filterColumn = col;
      // Collect unique values
      const values = new Set<string>();
      const mr = maxUsedRow(sheet);
      for (let r = 0; r <= mr; r++) {
        const cell = sheet.cells.get(cellKey(r, col));
        const val = cell?.formula ? cell.computedValue : cell?.value;
        values.add(val !== null && val !== undefined ? String(val) : "");
      }
      sheet.filterValues = values;
      sheet.hiddenRows = undefined;
      invalidatePrefixSums(sheet.id, "row");
    }
    set({ sheets: [...s.sheets] });
  },

  setFilterValues: (values) => {
    const s = get();
    const sheet = s.activeSheet();
    if (sheet.filterColumn === undefined) return;
    sheet.filterValues = values;

    // Apply filter — hide rows whose filter column value is not in values
    const hidden = new Set<number>();
    const mr = maxUsedRow(sheet);
    for (let r = 0; r <= mr; r++) {
      const cell = sheet.cells.get(cellKey(r, sheet.filterColumn));
      const val = cell?.formula ? cell.computedValue : cell?.value;
      const str = val !== null && val !== undefined ? String(val) : "";
      if (!values.has(str)) hidden.add(r);
    }
    sheet.hiddenRows = hidden;
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  clearFilter: () => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.filterColumn = undefined;
    sheet.filterValues = undefined;
    sheet.hiddenRows = undefined;
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  setFindText: (text) => {
    const s = get();
    const results: { row: number; col: number; sheetId?: string }[] = [];
    if (text) {
      const caseSensitive = s.findCaseSensitive;
      const useRegex = s.findUseRegex;
      const inFormulas = s.findInFormulas;
      const acrossSheets = s.findAcrossSheets;

      const sheetsToSearch = acrossSheets ? s.sheets : [s.activeSheet()];
      let regex: RegExp | null = null;
      if (useRegex) {
        try { regex = new RegExp(text, caseSensitive ? "g" : "gi"); }
        catch { /* invalid regex — no results */ }
      }

      for (const sheet of sheetsToSearch) {
        for (const [key, cell] of sheet.cells) {
          const formulaStr = cell.formula ? `=${cell.formula}` : "";
          const valueStr = String(cell.computedValue ?? cell.value ?? "");
          const searchTarget = inFormulas ? formulaStr || valueStr : valueStr;

          let match = false;
          if (regex) {
            regex.lastIndex = 0;
            match = regex.test(searchTarget);
          } else if (caseSensitive) {
            match = searchTarget.includes(text);
          } else {
            match = searchTarget.toLowerCase().includes(text.toLowerCase());
          }

          if (match) {
            const { row, col } = parseKey(key);
            results.push({ row, col, sheetId: sheet.id });
          }
        }
      }
      results.sort((a, b) => {
        if (a.sheetId !== b.sheetId) {
          const ai = s.sheets.findIndex(sh => sh.id === a.sheetId);
          const bi = s.sheets.findIndex(sh => sh.id === b.sheetId);
          return ai - bi;
        }
        return a.row === b.row ? a.col - b.col : a.row - b.row;
      });
    }
    set({ findText: text, findResults: results, findIndex: results.length > 0 ? 0 : -1 });
    if (results.length > 0) {
      get().setActive(results[0].row, results[0].col);
    }
  },

  setReplaceText: (text) => set({ replaceText: text }),
  setFindCaseSensitive: (v) => { set({ findCaseSensitive: v }); const s = get(); if (s.findText) get().setFindText(s.findText); },
  setFindUseRegex: (v) => { set({ findUseRegex: v }); const s = get(); if (s.findText) get().setFindText(s.findText); },
  setFindInFormulas: (v) => { set({ findInFormulas: v }); const s = get(); if (s.findText) get().setFindText(s.findText); },
  setFindAcrossSheets: (v) => { set({ findAcrossSheets: v }); const s = get(); if (s.findText) get().setFindText(s.findText); },

  findNext: () => {
    const s = get();
    if (s.findResults.length === 0) return;
    const next = (s.findIndex + 1) % s.findResults.length;
    set({ findIndex: next });
    const r = s.findResults[next];
    if (r.sheetId && r.sheetId !== s.activeSheetId) {
      set({ activeSheetId: r.sheetId });
    }
    get().setActive(r.row, r.col);
  },

  findPrev: () => {
    const s = get();
    if (s.findResults.length === 0) return;
    const prev = (s.findIndex - 1 + s.findResults.length) % s.findResults.length;
    set({ findIndex: prev });
    const r = s.findResults[prev];
    if (r.sheetId && r.sheetId !== s.activeSheetId) {
      set({ activeSheetId: r.sheetId });
    }
    get().setActive(r.row, r.col);
  },

  replaceCurrent: () => {
    const s = get();
    if (s.findIndex < 0 || s.findIndex >= s.findResults.length) return;
    const { row, col, sheetId } = s.findResults[s.findIndex];
    const targetSheet = sheetId ? (s.sheets.find(sh => sh.id === sheetId) ?? s.activeSheet()) : s.activeSheet();
    const cell = targetSheet.cells.get(cellKey(row, col));
    if (!cell) return;
    const val = cell.formula ? `=${cell.formula}` : String(cell.value ?? "");
    const newVal = val.replace(new RegExp(escapeRegex(s.findText), "gi"), s.replaceText);
    // Switch to target sheet then replace
    if (sheetId && sheetId !== s.activeSheetId) set({ activeSheetId: sheetId });
    get().setCellValue(row, col, newVal);
    get().setFindText(s.findText); // refresh results
  },

  replaceAll: () => {
    const s = get();
    // Group replacements by sheet to avoid repeated setCellValue across sheet switches
    const bySheet = new Map<string, { row: number; col: number }[]>();
    for (const { row, col, sheetId } of s.findResults) {
      const sid = sheetId ?? s.activeSheetId;
      const arr = bySheet.get(sid) ?? [];
      arr.push({ row, col });
      bySheet.set(sid, arr);
    }
    const flags = s.findCaseSensitive ? "g" : "gi";
    const pattern = s.findUseRegex ? s.findText : escapeRegex(s.findText);
    const savedSheetId = s.activeSheetId;
    for (const [sid, cells] of bySheet) {
      if (sid !== get().activeSheetId) set({ activeSheetId: sid });
      for (const { row, col } of cells) {
        const cell = get().activeSheet().cells.get(cellKey(row, col));
        if (!cell) continue;
        const val = cell.formula ? `=${cell.formula}` : String(cell.value ?? "");
        try {
          const newVal = val.replace(new RegExp(pattern, flags), s.replaceText);
          get().setCellValue(row, col, newVal);
        } catch { /* invalid regex */ }
      }
    }
    // Restore original active sheet
    if (get().activeSheetId !== savedSheetId) set({ activeSheetId: savedSheetId });
    get().setFindText(s.findText);
  },

  // ─── Hide/Unhide Rows ─────────────────────────────
  hideRows: (rows) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.hiddenRows) sheet.hiddenRows = new Set<number>();
    for (const r of rows) sheet.hiddenRows.add(r);
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  unhideRows: (rows) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.hiddenRows) return;
    for (const r of rows) sheet.hiddenRows.delete(r);
    if (sheet.hiddenRows.size === 0) sheet.hiddenRows = undefined;
    invalidatePrefixSums(sheet.id, "row");
    set({ sheets: [...s.sheets] });
  },

  hideCols: (cols) => {
    const s = get();
    const newHidden = new Set(s.hiddenCols);
    for (const c of cols) newHidden.add(c);
    invalidatePrefixSums(s.activeSheetId, "col");
    set({ hiddenCols: newHidden });
  },

  unhideCols: (cols) => {
    const s = get();
    const newHidden = new Set(s.hiddenCols);
    for (const c of cols) newHidden.delete(c);
    invalidatePrefixSums(s.activeSheetId, "col");
    set({ hiddenCols: newHidden });
  },

  hideSheet: (id) => {
    const s = get();
    // Don't hide if it's the only visible sheet
    const visibleCount = s.sheets.filter(sh => !s.hiddenSheetIds.has(sh.id)).length;
    if (visibleCount <= 1) return;
    const newHidden = new Set(s.hiddenSheetIds);
    newHidden.add(id);
    // If hiding active sheet, switch to first visible
    let newActiveId = s.activeSheetId;
    if (id === s.activeSheetId) {
      const firstVisible = s.sheets.find(sh => !newHidden.has(sh.id));
      if (firstVisible) newActiveId = firstVisible.id;
    }
    set({ hiddenSheetIds: newHidden, activeSheetId: newActiveId });
  },

  unhideSheet: (id) => {
    const s = get();
    const newHidden = new Set(s.hiddenSheetIds);
    newHidden.delete(id);
    set({ hiddenSheetIds: newHidden });
  },

  // ── Format Painter ───────────────────────────────────────
  copyFormatPainter: () => {
    const s = get();
    const sheet = s.activeSheet();
    const { row, col } = s.selection.active;
    const cell = sheet.cells.get(cellKey(row, col));
    const style = cell?.styleIndex != null ? { ...s.styles[cell.styleIndex] } : {};
    set({ formatPainterStyle: style, formatPainterActive: true });
  },

  applyFormatPainter: () => {
    const s = get();
    if (!s.formatPainterStyle) return;
    const sheet = s.activeSheet();
    const sel = s.selection.ranges[0];
    const sr = Math.min(sel.start.row, sel.end.row);
    const er = Math.max(sel.start.row, sel.end.row);
    const sc = Math.min(sel.start.col, sel.end.col);
    const ec = Math.max(sel.start.col, sel.end.col);
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    const newStyles = [...s.styles];
    const styleIdx = getOrCreateStyleIndex(newStyles, s.formatPainterStyle);
    for (let r = sr; r <= er; r++) {
      for (let c = sc; c <= ec; c++) {
        const key = cellKey(r, c);
        const existing = sheet.cells.get(key);
        before.set(key, existing ? { ...existing } : undefined);
        const updated = existing ? { ...existing, styleIndex: styleIdx } : { value: null, styleIndex: styleIdx };
        sheet.cells.set(key, updated);
        after.set(key, { ...updated });
      }
    }
    undoMgr.push({ type: "formatPainter", sheetId: sheet.id, before, after });
    set({ sheets: [...s.sheets], styles: newStyles, formatPainterStyle: null, formatPainterActive: false });
  },

  cancelFormatPainter: () => {
    set({ formatPainterStyle: null, formatPainterActive: false });
  },

  // ── Subtotals ────────────────────────────────────────────
  insertSubtotals: (groupByCol, subtotalCols, fn) => {
    const s = get();
    const sheet = s.activeSheet();
    const sel = s.selection.ranges[0];
    const sr = Math.min(sel.start.row, sel.end.row);
    const er = Math.max(sel.start.row, sel.end.row);
    // Group by values in groupByCol
    const groups: { startRow: number; endRow: number; value: string }[] = [];
    let currentValue: string | null = null;
    let groupStart = sr;
    for (let r = sr; r <= er; r++) {
      const cell = sheet.cells.get(cellKey(r, groupByCol));
      const val = cell?.value != null ? String(cell.value) : "";
      if (currentValue !== null && val !== currentValue) {
        groups.push({ startRow: groupStart, endRow: r - 1, value: currentValue });
        groupStart = r;
      }
      currentValue = val;
    }
    if (currentValue !== null) {
      groups.push({ startRow: groupStart, endRow: er, value: currentValue });
    }
    // Insert subtotal rows after each group (bottom-up to preserve row indices)
    const beforeSnap = snapshotCells(sheet.cells);
    let offset = 0;
    const generatedRows = new Set<number>();
    for (const group of groups) {
      const insertRow = group.endRow + 1 + offset;
      generatedRows.add(insertRow);
      // Shift cells down
      const maxR = maxUsedRow(sheet);
      for (let r = maxR; r >= insertRow; r--) {
        for (let c = 0; c <= maxUsedCol(sheet); c++) {
          const fromKey = cellKey(r, c);
          const toKey = cellKey(r + 1, c);
          const cell = sheet.cells.get(fromKey);
          if (cell) {
            sheet.cells.set(toKey, cell);
            sheet.cells.delete(fromKey);
          }
        }
      }
      // Insert subtotal label
      const labelKey = cellKey(insertRow, groupByCol);
      const labelCell: Cell = { value: `${group.value} ${fn}`, styleIndex: undefined };
      sheet.cells.set(labelKey, labelCell);


      // Insert SUBTOTAL formulas for each subtotalCol
      const fnNum = fn === 'SUM' ? 9 : fn === 'AVERAGE' ? 1 : fn === 'COUNT' ? 2 : fn === 'MAX' ? 4 : 5;
      for (const col of subtotalCols) {
        const colLetter = columnIndexToName(col);
        // Stored formulas carry no leading "=" (the engine would not parse it, so subtotals never had a value).
        const formula = `SUBTOTAL(${fnNum},${colLetter}${group.startRow + offset + 1}:${colLetter}${group.endRow + offset + 1})`;
        const subKey = cellKey(insertRow, col);
        const subCell: Cell = { value: null, formula, styleIndex: undefined };
        sheet.cells.set(subKey, subCell);


      }
      offset++;
    }
    generatedSubtotalRows.set(sheet.id, generatedRows);
    const afterSnap = snapshotCells(sheet.cells);
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();
    for (const key of new Set([...beforeSnap.keys(), ...afterSnap.keys()])) {
      const beforeCell = beforeSnap.get(key);
      const afterCell = afterSnap.get(key);
      before.set(key, beforeCell ? { ...beforeCell } : undefined);
      after.set(key, afterCell ? { ...afterCell } : undefined);
    }
    undoMgr.push({ type: "subtotals", sheetId: sheet.id, before, after });
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  removeSubtotals: () => {
    const s = get();
    const sheet = s.activeSheet();
    // Remove the rows insertSubtotals inserted in this session, but only while every one of them
    // still holds a SUBTOTAL formula (rows inserted or deleted since would make the indices point at
    // user data). Otherwise (after a reload, or stale indices) fall back to rows with a SUBTOTAL formula.
    const rowHasSubtotal = (row: number) => [...sheet.cells].some(([key, cell]) =>
      parseKey(key).row === row && !!cell.formula && cell.formula.toUpperCase().includes("SUBTOTAL("));
    const remembered = [...(generatedSubtotalRows.get(sheet.id) ?? [])];
    const subtotalRows = remembered.length > 0 && remembered.every(rowHasSubtotal)
      ? remembered
      : [...new Set([...sheet.cells].filter(([, cell]) => cell.formula && cell.formula.toUpperCase().includes("SUBTOTAL(")).map(([key]) => parseKey(key).row))];
    subtotalRows.sort((a, b) => b - a); // Remove from bottom up
    for (const row of subtotalRows) {
      // Delete all cells in this row
      for (let c = 0; c <= maxUsedCol(sheet); c++) {
        sheet.cells.delete(cellKey(row, c));
      }
      // Shift remaining rows up
      const maxR = maxUsedRow(sheet);
      for (let r = row + 1; r <= maxR + 1; r++) {
        for (let c = 0; c <= maxUsedCol(sheet); c++) {
          const fromKey = cellKey(r, c);
          const toKey = cellKey(r - 1, c);
          const cell = sheet.cells.get(fromKey);
          if (cell) {
            sheet.cells.set(toKey, cell);
            sheet.cells.delete(fromKey);
          }
        }
      }
    }
    generatedSubtotalRows.delete(sheet.id);
    recalcSheet(sheet, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  undo: () => {
    const cmd = undoMgr.undo();
    if (!cmd) return;
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === cmd.sheetId);
    if (!sheet) return;

    for (const [key, cellBefore] of cmd.before) {
      const split = key.indexOf("|");
      const target: Sheet | undefined = split > 0 ? s.sheets.find(sh => sh.id === key.slice(0, split)) : sheet;
      const cellKeyValue = split > 0 ? key.slice(split + 1) : key;
      if (!target) continue;
      if (cellBefore) {
        target.cells.set(cellKeyValue, { ...cellBefore });
      } else {
        target.cells.delete(cellKeyValue);
      }
      if (target !== sheet) recalcSheet(target, s.styles, s.sheets);
    }

    // Restore mergedCells if this was a merge/unmerge operation
    if (cmd.meta?.mergedCellsBefore !== undefined) {
      sheet.mergedCells = cmd.meta.mergedCellsBefore.length > 0 ? [...cmd.meta.mergedCellsBefore] : undefined;
    }

    clearFormulaCache(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  redo: () => {
    const cmd = undoMgr.redo();
    if (!cmd) return;
    const s = get();
    const sheet = s.sheets.find(sh => sh.id === cmd.sheetId);
    if (!sheet) return;

    for (const [key, cellAfter] of cmd.after) {
      const split = key.indexOf("|");
      const target: Sheet | undefined = split > 0 ? s.sheets.find(sh => sh.id === key.slice(0, split)) : sheet;
      const cellKeyValue = split > 0 ? key.slice(split + 1) : key;
      if (!target) continue;
      if (cellAfter) {
        target.cells.set(cellKeyValue, { ...cellAfter });
      } else {
        target.cells.delete(cellKeyValue);
      }
      if (target !== sheet) recalcSheet(target, s.styles, s.sheets);
    }

    // Restore mergedCells if this was a merge/unmerge operation
    if (cmd.meta?.mergedCellsAfter !== undefined) {
      sheet.mergedCells = cmd.meta.mergedCellsAfter.length > 0 ? [...cmd.meta.mergedCellsAfter] : undefined;
    }

    clearFormulaCache(sheet.id);
    recalcSheet(sheet, s.styles, s.sheets);
    set({ sheets: [...s.sheets] });
  },

  canUndo: () => undoMgr.canUndo(),
  canRedo: () => undoMgr.canRedo(),

  addPivotSheet: (sheet, config) => {
    const s = get();
    set({
      sheets: [...s.sheets, sheet],
      activeSheetId: sheet.id,
      pivotConfigs: [...s.pivotConfigs, config],
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
    });
  },

  updatePivotTable: (id, patch) => {
    const s = get();
    const pivotConfigs = s.pivotConfigs.map(c =>
      c.id === id ? { ...c, ...patch } : c
    );
    set({ pivotConfigs });
    // Re-generate the pivot table with updated config
    get().refreshPivotTable(id);
  },

  deletePivotTable: (id, deleteSheet) => {
    const s = get();
    const config = s.pivotConfigs.find(c => c.id === id);
    const pivotConfigs = s.pivotConfigs.filter(c => c.id !== id);
    let sheets = s.sheets;
    let activeSheetId = s.activeSheetId;
    if (deleteSheet && config && sheets.length > 1) {
      const idx = sheets.findIndex(sh => sh.id === config.targetSheetId);
      sheets = sheets.filter(sh => sh.id !== config.targetSheetId);
      if (activeSheetId === config.targetSheetId) {
        activeSheetId = sheets[Math.min(idx, sheets.length - 1)]?.id ?? sheets[0].id;
      }
    }
    set({ pivotConfigs, sheets, activeSheetId });
  },

  refreshPivotTable: (configId) => {
    const s = get();
    const config = s.pivotConfigs.find(c => c.id === configId);
    if (!config) return;

    const sourceSheet = s.sheets.find(sh => sh.name === config.sourceRange.sheet);
    if (!sourceSheet) return;

    const targetSheet = s.sheets.find(sh => sh.id === config.targetSheetId);
    if (!targetSheet) return;
    if (targetSheet.id === sourceSheet.id) return;

    const data = extractDataFromCells(
      sourceSheet.cells,
      config.sourceRange.startRow,
      config.sourceRange.startCol,
      config.sourceRange.endRow,
      config.sourceRange.endCol,
    );

    const result = buildPivotTable(data, config);
    if (result.headers.length === 0) return;

    // Clear only the previous pivot output, preserving cells outside it.
    const previousBounds = pivotOutputBounds.get(configId);
    if (previousBounds) {
      for (let r = 0; r < previousBounds.rows; r++) {
        for (let c = 0; c < previousBounds.cols; c++) {
          targetSheet.cells.delete(cellKey(r, c));
        }
      }
    }

    // Re-populate
    for (let c = 0; c < result.headers.length; c++) {
      targetSheet.cells.set(cellKey(0, c), { value: result.headers[c] });
    }
    for (let r = 0; r < result.rows.length; r++) {
      for (let c = 0; c < result.rows[r].length; c++) {
        const val = result.rows[r][c];
        if (val !== null && val !== undefined && val !== "" && val !== 0) {
          targetSheet.cells.set(cellKey(r + 1, c), { value: val });
        }
      }
    }
    const totalsRow = result.rows.length + 1;
    for (let c = 0; c < result.totals.length; c++) {
      const val = result.totals[c];
      if (val !== null && val !== undefined && val !== "") {
        targetSheet.cells.set(cellKey(totalsRow, c), { value: val });
      }
    }

    pivotOutputBounds.set(configId, {
      rows: result.rows.length + 2,
      cols: Math.max(result.headers.length, ...result.rows.map(row => row.length), result.totals.length),
    });

    set({ sheets: [...s.sheets] });
  },

  defineNamedRange: (name, range, sheetId?, comment?, formula?) => {
    const s = get();
    const sheet = s.activeSheet();
    const namedRanges = new Map(sheet.namedRanges ?? []);
    namedRanges.set(name.toUpperCase(), { name, range, sheetId, comment, formula });
    const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, namedRanges } : sh);
    set({ sheets });
    // Recalc to pick up any formulas that reference this name
    clearFormulaCache(sheet.id);
    recalcSheet(sheets.find(sh => sh.id === sheet.id)!, s.styles, sheets);
    set({ sheets: [...sheets] });
    recordMacro("defineNamedRange", { name, range, sheetId, comment, formula });
  },

  updateNamedRange: (name, range, comment?, formula?) => {
    const s = get();
    const key = name.toUpperCase();
    // Find the sheet containing this named range
    for (const sheet of s.sheets) {
      if (sheet.namedRanges?.has(key)) {
        const namedRanges = new Map(sheet.namedRanges);
        const existing = namedRanges.get(key)!;
        namedRanges.set(key, { ...existing, range, comment, formula });
        const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, namedRanges } : sh);
        set({ sheets });
        clearFormulaCache(sheet.id);
        recalcSheet(sheets.find(sh => sh.id === sheet.id)!, s.styles, sheets);
        set({ sheets: [...sheets] });
        recordMacro("updateNamedRange", { name, range, comment, formula });
        return;
      }
    }
  },

  removeNamedRange: (name) => {
    const s = get();
    const key = name.toUpperCase();
    // Search all sheets to find and remove
    for (const sheet of s.sheets) {
      if (sheet.namedRanges?.has(key)) {
        const namedRanges = new Map(sheet.namedRanges);
        namedRanges.delete(key);
        const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, namedRanges: namedRanges.size > 0 ? namedRanges : undefined } : sh);
        set({ sheets });
        recordMacro("removeNamedRange", { name });
        return;
      }
    }
  },

  getNamedRanges: () => {
    const s = get();
    const sheet = s.activeSheet();
    return sheet.namedRanges ?? new Map();
  },

  getAllNamedRanges: () => {
    const s = get();
    const result: { name: string; range: Selection; sheetId?: string; comment?: string; formula?: string; sheetName: string }[] = [];
    for (const sheet of s.sheets) {
      if (sheet.namedRanges) {
        for (const nr of sheet.namedRanges.values()) {
          result.push({ ...nr, sheetName: sheet.name });
        }
      }
    }
    return result;
  },

  // ─── Slicers ────────────────────────────────────────────
  addSlicer: (config) => {
    set((s) => ({ slicers: [...s.slicers, config] }));
    // Auto-apply filters after adding
    get().applySlicerFilters();
  },
  removeSlicer: (id) => {
    set((s) => ({ slicers: s.slicers.filter((sl) => sl.id !== id) }));
    // Re-apply filters after removal
    get().applySlicerFilters();
  },
  updateSlicerSelection: (id, selectedValues) => {
    set((s) => ({
      slicers: s.slicers.map((sl) => sl.id === id ? { ...sl, selectedValues } : sl),
    }));
    // Auto-apply filters after selection change
    get().applySlicerFilters();
  },
  refreshSlicerValues: (id) => {
    const s = get();
    const slicer = s.slicers.find((sl) => sl.id === id);
    if (!slicer) return;
    const sheet = s.sheets.find((sh) => sh.id === slicer.sourceSheetId);
    if (!sheet) return;
    const valuesSet = new Set<string>();
    const mr = maxUsedRow(sheet);
    for (let r = 1; r <= mr; r++) {
      const cell = sheet.cells.get(cellKey(r, slicer.sourceColumn));
      const val = cell?.formula ? cell.computedValue : cell?.value;
      if (val != null && val !== '') {
        valuesSet.add(String(val));
      }
    }
    const allValues = Array.from(valuesSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );
    set((st) => ({
      slicers: st.slicers.map((sl) => sl.id === id ? { ...sl, allValues } : sl),
    }));
  },
  updateSlicerPosition: (id, patch) => {
    set((s) => ({
      slicers: s.slicers.map((sl) => sl.id === id ? { ...sl, ...patch } : sl),
    }));
  },
  toggleSlicerValue: (id, value) => {
    const s = get();
    const slicer = s.slicers.find((sl) => sl.id === id);
    if (!slicer) return;
    const newSelected = slicerToggleValue(slicer, value);
    set((st) => ({
      slicers: st.slicers.map((sl) => sl.id === id ? { ...sl, selectedValues: newSelected } : sl),
    }));
    get().applySlicerFilters();
  },
  selectAllSlicerValues: (id) => {
    set((s) => ({
      slicers: s.slicers.map((sl) => sl.id === id ? { ...sl, selectedValues: [] } : sl),
    }));
    get().applySlicerFilters();
  },
  clearAllSlicerValues: (id) => {
    set((s) => ({
      slicers: s.slicers.map((sl) => sl.id === id ? { ...sl, selectedValues: ["__fs_none__"] } : sl),
    }));
    get().applySlicerFilters();
  },
  applySlicerFilters: () => {
    const s = get();
    const sheets = [...s.sheets];
    const pivotConfigs = s.pivotConfigs.map((config) => ({ ...config, filters: [...config.filters] }));

    for (const sheet of sheets) {
      const sheetSlicers = s.slicers.filter((sl) => sl.sourceSheetId === sheet.id);
      if (sheetSlicers.length === 0) continue;
      const activeSlicers = sheetSlicers.filter((sl) => sl.selectedValues.length > 0);
      if (activeSlicers.length === 0) {
        if (sheet.filterColumn === undefined) {
          sheet.hiddenRows = undefined;
          invalidatePrefixSums(sheet.id, "row");
        }
      } else {
        const hidden = getFilteredRowIndices(s.slicers, sheet, sheet.id);
        sheet.hiddenRows = hidden.size > 0 ? hidden : undefined;
        invalidatePrefixSums(sheet.id, "row");
      }

      const headerByColumn = new Map<number, string>();
      for (const slicer of sheetSlicers) {
        const headerCell = sheet.cells.get(cellKey(0, slicer.sourceColumn));
        const headerValue = headerCell?.formula ? headerCell.computedValue : headerCell?.value;
        if (headerValue !== null && headerValue !== undefined && headerValue !== "") {
          headerByColumn.set(slicer.sourceColumn, String(headerValue));
        }
      }

      for (let index = 0; index < pivotConfigs.length; index++) {
        const config = pivotConfigs[index];
        if (config.sourceRange.sheet !== sheet.name) continue;
        const slicerFields = new Set<string>();
        const slicerFilters = sheetSlicers
          .map((slicer) => {
            const field = headerByColumn.get(slicer.sourceColumn);
            if (!field) return null;
            slicerFields.add(field);
            return slicer.selectedValues.length > 0
              ? { field, values: slicer.selectedValues.filter((value) => value !== "__fs_none__") }
              : null;
          })
          .filter((filter): filter is { field: string; values: string[] } => filter !== null);
        pivotConfigs[index] = {
          ...config,
          filters: [
            ...config.filters.filter((filter) => !slicerFields.has(filter.field)),
            ...slicerFilters,
          ],
        };
      }
    }

    set({ sheets, pivotConfigs });

    for (const config of pivotConfigs) {
      get().refreshPivotTable(config.id);
    }
  },

  // ─── Scenarios (What-If Analysis) ──────────────────────
  addScenario: (scenario) => set((s) => ({ scenarios: [...s.scenarios, scenario] })),
  removeScenario: (id) => set((s) => ({ scenarios: s.scenarios.filter((sc) => sc.id !== id) })),
  applyScenario: (id) => {
    const s = get();
    const scenario = s.scenarios.find((sc) => sc.id === id);
    if (!scenario) return;
    // Apply changing cells to current sheet
    for (const [key, value] of Object.entries(scenario.changingCells)) {
      const [rStr, cStr] = key.split(',');
      const row = parseInt(rStr, 10);
      const col = parseInt(cStr, 10);
      s.setCellValue(row, col, String(value ?? ''));
    }
  },
  runScenarioSummary: (resultCellKeys) => {
    const s = get();
    const sheet = s.activeSheet();
    const summary: ScenarioSummary = { results: {} };
    // Save current values
    const saved = new Map<string, CellValue>();
    for (const scenario of s.scenarios) {
      for (const key of Object.keys(scenario.changingCells)) {
        if (!saved.has(key)) {
          saved.set(key, sheet.cells.get(key)?.value ?? null);
        }
      }
    }
    // Run each scenario
    for (const scenario of s.scenarios) {
      // Apply scenario values
      for (const [key, value] of Object.entries(scenario.changingCells)) {
        const cell = sheet.cells.get(key);
        if (cell) {
          sheet.cells.set(key, { ...cell, value });
        } else {
          sheet.cells.set(key, { value, styleIndex: 0 });
        }
      }
      recalcSheet(sheet, s.styles, s.sheets);
      // Read result cells
      summary.results[scenario.id] = {};
      for (const rKey of resultCellKeys) {
        const resultCell = sheet.cells.get(rKey);
        summary.results[scenario.id][rKey] = resultCell?.formula
          ? (resultCell.computedValue ?? null)
          : (resultCell?.value ?? null);
      }
      // Restore saved values
      for (const [key, value] of saved.entries()) {
        const cell = sheet.cells.get(key);
        if (cell) {
          sheet.cells.set(key, { ...cell, value });
        }
      }
    }
    // Recalc to restore original state
    recalcSheet(sheet, s.styles, s.sheets);
    return summary;
  },

  // ─── Formula Auditing ──────────────────────────────────
  tracePrecedents: (row, col) => {
    const sheet = get().activeSheet();
    const cell = sheet.cells.get(cellKey(row, col));
    if (!cell?.formula) return [];
    try {
      const ast = parseFormula(cell.formula);
      // Interval keys (large ranges) are shown as their cells up to 2,000, else as their two corners.
      const out: string[] = [];
      for (const k of getDependencies(ast)) {
        const r = parseRangeDepKey(k);
        if (!r) { out.push(k); continue; }
        if ((r.bottom - r.top + 1) * (r.right - r.left + 1) <= 2000) {
          for (let row = r.top; row <= r.bottom; row++) for (let col = r.left; col <= r.right; col++) out.push(cellKey(row, col));
        } else out.push(cellKey(r.top, r.left), cellKey(r.bottom, r.right));
      }
      return out;
    } catch {
      return [];
    }
  },
  traceDependents: (row, col) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    return [...dependentsIndex(buildDependencyGraph(sheet))(key)];
  },
  traceDependentsDeep: (row, col) => {
    const sheet = get().activeSheet();
    const startKey = cellKey(row, col);
    // Reads the SAME live dependency graph the recalculator uses (formulaCell → Set<precedent keys>).
    // We invert it once into a reverse adjacency (cell → formulaCells that read it), then BFS
    // outward from the selected cell to build the full transitive dependent closure.
    const lookup = dependentsIndex(buildDependencyGraph(sheet));
    const reverse = { get: (k: string) => lookup(k) };
    const CAP = 400;
    const direct = new Set<string>(reverse.get(startKey) ?? []);
    direct.delete(startKey);
    const indirect = new Set<string>();
    const visited = new Set<string>([startKey, ...direct]);
    let frontier = [...direct];
    while (frontier.length && direct.size + indirect.size < CAP) {
      const next: string[] = [];
      for (const f of frontier) {
        for (const d of reverse.get(f) ?? []) {
          if (visited.has(d)) continue;
          visited.add(d);
          if (direct.size + indirect.size >= CAP) break;
          indirect.add(d);
          next.push(d);
        }
      }
      frontier = next;
    }
    return { direct: [...direct], indirect: [...indirect] };
  },
  tracePrecedentRanges: (row, col) => {
    const sheet = get().activeSheet();
    const cell = sheet.cells.get(cellKey(row, col));
    if (!cell?.formula) return [];
    try {
      // Walk the active cell's parsed AST (the same parse tracePrecedents uses) and collect
      // multi-cell RANGE nodes as normalized bounding boxes — so a 200-cell SUM range draws
      // as ONE crisp outline instead of 200 fills.
      const ast = parseFormula(cell.formula);
      const ranges: { start: { row: number; col: number }; end: { row: number; col: number } }[] = [];
      const seen = new Set<string>();
      const push = (r1: number, c1: number, r2: number, c2: number) => {
        const sr = Math.min(r1, r2), er = Math.max(r1, r2);
        const sc = Math.min(c1, c2), ec = Math.max(c1, c2);
        if (sr === er && sc === ec) return; // single cell → not a bounding range
        const sig = `${sr},${sc},${er},${ec}`;
        if (seen.has(sig)) return;
        seen.add(sig);
        ranges.push({ start: { row: sr, col: sc }, end: { row: er, col: ec } });
      };
      const walk = (node: import("../types").ASTNode) => {
        switch (node.type) {
          case "range":
            push(node.start.row, node.start.col, node.end.row, node.end.col);
            break;
          case "function":
            node.args.forEach(walk);
            break;
          case "binop":
            walk(node.left); walk(node.right);
            break;
          case "unary":
            walk(node.operand);
            break;
          case "paren":
            walk(node.expr);
            break;
        }
      };
      walk(ast);
      return ranges;
    } catch {
      return [];
    }
  },

  // ─── Spill / Dynamic Array management ──────────────────
  // Every one of these is scoped to the ACTIVE sheet. `spillRanges` in store
  // state is what the grid renders, so it holds the active sheet's ranges only —
  // the engine keeps the other sheets' state, it is just not on screen.
  updateSpillRange: (sourceKey, array) => {
    const s = get();
    const sheet = s.activeSheet();
    const success = arrayFormulaEngine.applySpill(sheet.id, sourceKey, array, sheet.cells);
    if (!success) {
      // Mark source cell with #SPILL! error
      const sourceCell = sheet.cells.get(sourceKey);
      if (sourceCell) sourceCell.computedValue = "#SPILL!";
    }
    set({ sheets: [...s.sheets], spillRanges: arrayFormulaEngine.getSpillRanges(sheet.id) });
  },

  clearSpillRange: (sourceKey) => {
    const s = get();
    const sheet = s.activeSheet();
    const cleared = arrayFormulaEngine.clearSpillRange(sheet.id, sourceKey);
    for (const key of cleared) {
      const cell = sheet.cells.get(key);
      if (cell?.spilledFrom === sourceKey) {
        sheet.cells.delete(key);
      }
    }
    set({ sheets: [...s.sheets], spillRanges: arrayFormulaEngine.getSpillRanges(sheet.id) });
  },

  getSpillRange: (sourceKey) => {
    return arrayFormulaEngine.getSpillRange(get().activeSheet().id, sourceKey);
  },

  isSpilledCell: (key) => {
    return arrayFormulaEngine.isSpilledCell(get().activeSheet().id, key);
  },

  rebuildSpillTracking: () => {
    const s = get();
    const sheet = s.activeSheet();
    arrayFormulaEngine.rebuildFromSheet(sheet);
    set({ spillRanges: arrayFormulaEngine.getSpillRanges(sheet.id) });
  },

  goalSeek: (targetRow, targetCol, inputRow, inputCol, targetValue, options) => {
    const s = get();
    const sheet = s.activeSheet();
    const inputKey = cellKey(inputRow, inputCol);
    const targetKey = cellKey(targetRow, targetCol);
    const existingInput = sheet.cells.get(inputKey);
    const currentValue = typeof existingInput?.value === "number" ? existingInput.value : 0;

    // Build evaluator: sets the input cell to a value, recalcs, reads the target cell
    const evaluator = (val: number): number => {
      const existing = sheet.cells.get(inputKey);
      sheet.cells.set(inputKey, { ...existing, value: val, formula: undefined, computedValue: undefined });
      recalcDirty(sheet, new Set([inputKey]), s.sheets);
      const target = sheet.cells.get(targetKey);
      const cv = target?.computedValue ?? target?.value;
      return typeof cv === "number" ? cv : parseFloat(String(cv)) || 0;
    };

    const result = goalSeekSolver({
      targetCell: targetKey,
      targetValue,
      changingCell: inputKey,
      initialGuess: options?.initialGuess ?? currentValue,
      tolerance: options?.tolerance ?? 0.00001,
      maxIterations: options?.maxIterations ?? 200,
      method: options?.method ?? "newton-raphson",
      lowerBound: options?.lowerBound ?? -1e12,
      upperBound: options?.upperBound ?? 1e12,
    }, evaluator);

    // Restore original cell value after solving (caller decides whether to apply)
    if (existingInput) {
      sheet.cells.set(inputKey, { ...existingInput });
    } else {
      sheet.cells.delete(inputKey);
    }
    recalcDirty(sheet, new Set([inputKey]), s.sheets);

    return result;
  },

  // ── Solver ────────────────────────────────────────────────────────────────
  //
  // Binds the PURE optimizer in lib/solverOptimizer.ts to this workbook. Both
  // callers — the SolverTool dialog and the `solver_run` API bridge method —
  // come through here, so there is exactly one implementation of "solve against
  // the active sheet" and the REST route can no longer be a stub.
  //
  // State safety is the contract. The search has to probe hundreds of candidate
  // points, and each probe means writing the variable cells and recalculating.
  // Every one of those writes goes to a SNAPSHOT that is unconditionally rolled
  // back before this function returns — including when the optimizer throws, and
  // including when it finds nothing. Only a FEASIBLE result is then applied, and
  // it is applied through `setCellValue` so it lands as one ordinary, undoable
  // edit rather than as the residue of the search.
  //
  // ASYNCHRONOUS, and that is the point. One probe is a whole-workbook recalc
  // (0.24–41.8 ms measured), so a synchronous search at the 2,000-evaluation
  // ceiling froze the window for 9.6–83.6 s. The optimizer now runs as a
  // generator paced by `solveCooperatively`, which hands the thread back every
  // ~25 ms. That creates one new obligation, discharged by `quiesce` below: the
  // gap between slices is a moment when React can render and another API request
  // can read the workbook, so the probe values MUST NOT be visible in it. Before
  // every pause the variable cells go back to the user's own values and the
  // sheet is recalculated, so anything that looks during the gap sees the
  // workbook exactly as it was before Solve was pressed.
  solverRun: async (request, options = {}) => {
    const s = get();
    const sheet = s.activeSheet();

    const resolve = (reference: string, label: string) => {
      const rc = parseSolverRef(reference);
      if (!rc) throw new SolverRequestError(`${label} is not a valid cell reference: ${reference}`);
      return cellKey(rc.row, rc.col);
    };

    // Refused before the snapshot is taken, so a rejected second run cannot
    // disturb the first one's rollback in any way.
    if (solverInFlight) {
      throw new SolverRequestError(
        "a solve is already running on this workbook; wait for it to finish or cancel it",
      );
    }

    const objectiveKey = resolve(request.objective.cell, "objective.cell");
    const variableKeys = request.variables.map((v, i) => resolve(v.cell, `variables[${i}].cell`));
    const constraintKeys = request.constraints.map((c, i) => resolve(c.cell, `constraints[${i}].cell`));
    const dirtyKeys = new Set(variableKeys);

    // Reject up front any variable cell the active sheet will not let us change.
    // If even one variable is locked by sheet protection, refuse the whole
    // request BEFORE touching anything — so protection can never turn a feasible
    // solve into a partial application (some cells written, the locked ones
    // silently skipped). Client fault → SolverRequestError, which the bridge
    // tags so the REST route answers HTTP 400 rather than 500.
    request.variables.forEach((v, i) => {
      const rc = parseSolverRef(v.cell);
      if (rc && !isCellEditable(sheet, rc.row, rc.col)) {
        throw new SolverRequestError(
          `variables[${i}] cell ${v.cell} cannot be changed: it is locked by sheet protection`,
        );
      }
    });

    // Exact snapshot: `undefined` records a cell that did not exist, so restore
    // deletes it rather than leaving a 0 behind.
    const snapshot = new Map<string, Cell | undefined>(
      variableKeys.map((key) => [key, sheet.cells.get(key)]),
    );
    // Two halves, deliberately. `restoreValues` is nothing but Map writes, so it
    // cannot throw — after it runs the workbook's CONTENT is already correct.
    // The recalc that refreshes dependent `computedValue`s is a separate step
    // because it CAN throw, and when it did (inside the old `finally`) it both
    // replaced the real solve error with its own and left the sheet carrying a
    // stale computed value from the last probe.
    const restoreValues = () => {
      for (const [key, cell] of snapshot) {
        if (cell) sheet.cells.set(key, { ...cell });
        else sheet.cells.delete(key);
      }
    };
    const restore = () => {
      restoreValues();
      recalcDirty(sheet, dirtyKeys, s.sheets);
    };

    const numericAt = (key: string): number => {
      const cell = sheet.cells.get(key);
      const raw = cell?.formula ? cell.computedValue : cell?.value;
      if (typeof raw === "number") return raw;
      const parsed = parseFloat(String(raw ?? ""));
      // NaN is passed through deliberately: the optimizer treats a non-finite
      // reading as an infeasible probe, which is more honest than pretending a
      // blank or text cell is 0.
      return parsed;
    };

    const evaluate = (point: number[]): SolverEvaluation => {
      for (let i = 0; i < point.length; i += 1) {
        const key = variableKeys[i];
        const existing = sheet.cells.get(key);
        sheet.cells.set(key, {
          ...existing,
          value: point[i],
          formula: undefined,
          computedValue: undefined,
        });
      }
      recalcDirty(sheet, dirtyKeys, s.sheets);
      return {
        objective: numericAt(objectiveKey),
        constraints: constraintKeys.map(numericAt),
      };
    };

    const startingPoint = variableKeys.map((key) => {
      const value = numericAt(key);
      return Number.isFinite(value) ? value : 0;
    });

    // ── Isolation across the pauses ──
    //
    // `quiesce` runs immediately before the search hands the thread back. It is
    // the SAME rollback the error path uses: values first (map writes, cannot
    // throw), then a best-effort recalc. After it, the workbook is byte-identical
    // to what the user had, so a render, an autosave or another API request
    // during the gap cannot observe a probe.
    //
    // `pausedCells` then records the exact cell objects left behind. If anything
    // replaces one while we are paused, that writer's value is NEWER than our
    // snapshot and restoring over it would silently destroy an edit — so the
    // solve is abandoned instead, without restoring and without writing. It
    // cannot see an in-place mutation of a cell object (a recalc updating
    // `computedValue`), which is exactly the class of change that is harmless
    // here.
    let pausedCells: Array<Cell | undefined> = [];
    const quiesce = () => {
      restoreValues();
      try {
        recalcDirty(sheet, dirtyKeys, s.sheets);
      } catch {
        clearFormulaCache(sheet.id);
      }
      pausedCells = variableKeys.map((key) => sheet.cells.get(key));
    };
    let abandonedToAnotherWriter = false;
    const abandon = (why: string): never => {
      abandonedToAnotherWriter = true;
      throw new Error(`solverRun: abandoned — ${why}`);
    };
    const detectConcurrentEdit = () => {
      // Production workbook mutations publish a new `sheets` array. Checking
      // only variable-cell identities misses an edit to an objective,
      // constraint, or precedent cell, which would make this search combine two
      // different workbook states.
      if (get().sheets !== s.sheets) {
        abandon(
          "the workbook changed while the solve was paused; the newer change was preserved",
        );
      }
      // The sheet itself can be swapped out from under us during a pause — a
      // file opened, a sheet deleted. Continuing would search, roll back and
      // apply to a detached object nobody is looking at, and report success.
      if (get().activeSheet() !== sheet) {
        abandon(
          "the active sheet was replaced while the solve was paused; nothing was written",
        );
      }
      const changed = variableKeys.findIndex(
        (key, index) => sheet.cells.get(key) !== pausedCells[index],
      );
      if (changed === -1) return;
      abandon(
        `${request.variables[changed].cell} was changed by something else while the solve was paused; the workbook was left as that change made it`,
      );
    };

    // Claimed only now: every rejection above (bad reference, locked cell,
    // another run already in flight) must leave the flag untouched.
    solverInFlight = true;
    let result: SolverResult;
    try {
      result = await solveCooperatively(request, evaluate, startingPoint, {
        ...options.runtime,
        // The store's own hooks always run; a caller's are additional, so a test
        // seam can never switch the isolation off.
        beforeYield: (progress) => {
          quiesce();
          options.runtime?.beforeYield?.(progress);
        },
        onResume: (progress) => {
          detectConcurrentEdit();
          options.runtime?.onResume?.(progress);
        },
        signal: options.signal ?? options.runtime?.signal,
      });
    } catch (solveError) {
      // A failed solve must leave the workbook exactly as it was, not parked on
      // the last point the search happened to try. Values go back first and
      // unconditionally; the recalc is then best-effort, because a recalc that
      // throws here must not become the error the caller sees in place of the
      // real one. If it does throw, the sheet's own values are already right and
      // the stale computed values are dropped so the next recalc rebuilds them.
      //
      // The one case that must NOT roll back is the concurrent-edit abandonment:
      // there the workbook already holds someone else's newer values, and our
      // snapshot is stale by definition.
      if (!abandonedToAnotherWriter) {
        restoreValues();
        try {
          recalcDirty(sheet, dirtyKeys, s.sheets);
        } catch {
          clearFormulaCache(sheet.id);
        }
      }
      throw solveError;
    } finally {
      solverInFlight = false;
    }
    restore();

    // `!cancelled`, not just `feasible`. A cancelled run can still be carrying a
    // feasible best-so-far point, but "Cancel" means the user withdrew the
    // request — writing the answer anyway would be the dialog doing the thing it
    // was just told to stop doing. A time-limited run IS applied: nobody
    // withdrew it, it simply ran out of budget, and the best feasible point
    // found is what was asked for.
    if (result.feasible && !result.cancelled) {
      // Apply the whole solution as ONE undoable edit — a single `multi-edit`
      // history entry, exactly like setMultipleCells. Every variable cell was
      // proven editable above, so this is all-or-nothing: nothing is skipped, one
      // undo reverts the entire solve, and (because the loop below is the only
      // write and it runs after restore()) an infeasible/failed solve leaves the
      // workbook byte-identical with no history entry and no dirty flag.
      const before = new Map<string, Cell | undefined>();
      const after = new Map<string, Cell | undefined>();
      const dirty = new Set<string>();
      result.variables.forEach((variable) => {
        const rc = parseSolverRef(variable.cell);
        // Unreachable: every variable reference was resolved at the top of this
        // function. Loud rather than `return`, because SKIPPING a cell here
        // would write part of the solution and still report `feasible: true` —
        // a partial application dressed as a complete one.
        if (!rc) {
          throw new Error(`solverRun: unresolvable variable cell ${variable.cell} after a feasible solve`);
        }
        const key = cellKey(rc.row, rc.col);
        const existing = sheet.cells.get(key);
        before.set(key, existing ? { ...existing } : undefined);
        // The cell becomes a literal, so `formula`, `computedValue` and
        // `spilledFrom` are deliberately dropped. Everything that is ABOUT the
        // cell rather than its value is carried across: a solve changes a
        // number, it does not delete the user's note, link or image, and it
        // must not drop `locked: false` — on a protected sheet that flag is the
        // only reason the cell was editable, so losing it re-locks the very
        // cell the solver just wrote and makes the next run fail the
        // protection check above.
        const next: Cell = {
          value: variable.value,
          ...(existing?.styleIndex !== undefined ? { styleIndex: existing.styleIndex } : {}),
          ...(existing?.comment !== undefined ? { comment: existing.comment } : {}),
          ...(existing?.hyperlink !== undefined ? { hyperlink: existing.hyperlink } : {}),
          ...(existing?.imageUrl !== undefined ? { imageUrl: existing.imageUrl } : {}),
          ...(existing?.locked !== undefined ? { locked: existing.locked } : {}),
        };
        sheet.cells.set(key, next);
        after.set(key, { ...next });
        dirty.add(key);
      });
      if (dirty.size > 0) {
        undoMgr.push({ type: "multi-edit", sheetId: sheet.id, before, after });
        recalcDirty(sheet, dirty, s.sheets);
        set({ sheets: [...s.sheets] });
      }
    }
    return result;
  },


  setPrintSettings: (patch) => {
    const s = get();
    const sheet = s.activeSheet();
    const existing = sheet.pageSetup ?? {};
    const merged = { ...existing, ...patch } as PageSetup;
    const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, pageSetup: merged } : sh);
    set({ sheets });
  },

  addPageBreak: (type, index) => {
    const s = get();
    const sheet = s.activeSheet();
    const existing: ManualPageBreaks = sheet.pageBreaks ?? { rows: [], cols: [] };
    const updated = { ...existing };
    if (type === 'row') {
      if (!updated.rows.includes(index)) {
        updated.rows = [...updated.rows, index].sort((a, b) => a - b);
      }
    } else {
      if (!updated.cols.includes(index)) {
        updated.cols = [...updated.cols, index].sort((a, b) => a - b);
      }
    }
    const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, pageBreaks: updated } : sh);
    set({ sheets });
  },

  removePageBreak: (type, index) => {
    const s = get();
    const sheet = s.activeSheet();
    const existing: ManualPageBreaks = sheet.pageBreaks ?? { rows: [], cols: [] };
    const updated = { ...existing };
    if (type === 'row') {
      updated.rows = updated.rows.filter(r => r !== index);
    } else {
      updated.cols = updated.cols.filter(c => c !== index);
    }
    const sheets = s.sheets.map(sh => sh.id === sheet.id ? { ...sh, pageBreaks: updated } : sh);
    set({ sheets });
  },

  loadSheets: (sheets, styles, activeIndex, pivotConfigs?, slicers?, scenarios?, options?) => {
    // Fail closed: an omitted `options` means "I did not classify this content",
    // which is exactly the case that must NOT be trusted. Trust is decided (and
    // any previous workbook's trust discarded) BEFORE the recalc below, because
    // that recalc is what evaluates the incoming file's formulas — deciding
    // afterwards would let a hostile workbook fire on the load pass.
    const trust: LoadSheetsTrust = options?.trust ?? "external";
    if (trust === "trusted") markWorkbookTrusted();
    else if (trust === "external") markWorkbookUntrusted();
    // Workbook boundary: never serve one workbook's fetched/computed/read values
    // to the next. Skipped for "inherit", which is the same workbook.
    if (trust !== "inherit") clearAsyncCellCaches();
    clearFormulaCache();
    clearPrefixSums();
    for (const sheet of sheets) {
      recalcSheet(sheet, styles, sheets);
    }
    undoMgr.clear();
    // Rebuild spill tracking from loaded data — WORKBOOK-wide. The previous
    // per-sheet loop kept only the last sheet's spills, because each
    // rebuildFromSheet() call cleared the engine-global maps first.
    arrayFormulaEngine.rebuildFromSheets(sheets);
    const activeId = sheets[activeIndex]?.id ?? sheets[0].id;
    set({
      sheets,
      styles,
      activeSheetId: activeId,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      isEditing: false,
      pivotConfigs: pivotConfigs ?? [],
      slicers: slicers ?? [],
      scenarios: scenarios ?? [],
      spillRanges: arrayFormulaEngine.getSpillRanges(activeId),
    });
  },

  // User opt-in for THIS workbook only. Clearing the async caches is not
  // housekeeping — while blocked, IMPORTRANGE/=AI/=JS may have cached an
  // #ERROR! and the formula cache holds #BLOCKED! results, so without the clear
  // the user would click "Enable" and see nothing change. The recalc is what
  // actually re-enters the (now permitted) resolvers.
  enableExternalContent: () => {
    if (!grantExternalContentTrust()) return; // already trusted — nothing to redo
    clearAsyncCellCaches();
    get().recalcAll();
  },

  recalcAll: () => {
    const s = get();
    clearFormulaCache();
    for (const sheet of s.sheets) {
      recalcSheet(sheet, s.styles, s.sheets);
    }
    // Rebuild spill tracking for the whole workbook after a full recalc; the
    // grid still renders the active sheet's slice of it.
    arrayFormulaEngine.rebuildFromSheets(s.sheets);
    set({ sheets: [...s.sheets], spillRanges: arrayFormulaEngine.getSpillRanges(s.activeSheetId) });
  },

  setCellComment: (row, col, comment) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key) ?? { value: null };
    sheet.cells.set(key, { ...cell, comment });
    set({ sheets: [...get().sheets] });
  },

  removeCellComment: (row, col) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key);
    if (cell?.comment) {
      const { comment: _, ...rest } = cell;
      sheet.cells.set(key, rest);
      set({ sheets: [...get().sheets] });
    }
  },

  mergeCells: () => {
    const s = get();
    const sheet = s.activeSheet();
    const sel = s.selection.ranges[0];
    if (!sel) return;
    const sr = Math.min(sel.start.row, sel.end.row);
    const sc = Math.min(sel.start.col, sel.end.col);
    const er = Math.max(sel.start.row, sel.end.row);
    const ec = Math.max(sel.start.col, sel.end.col);
    if (sr === er && sc === ec) return; // single cell, nothing to merge

    const mergedBefore = sheet.mergedCells ? [...sheet.mergedCells] : [];
    const before = new Map<string, Cell | undefined>();
    const after = new Map<string, Cell | undefined>();

    // Clear values from all cells except the top-left
    for (let r = sr; r <= er; r++) {
      for (let c = sc; c <= ec; c++) {
        if (r === sr && c === sc) continue; // keep origin cell
        const key = cellKey(r, c);
        const existing = sheet.cells.get(key);
        if (existing) {
          before.set(key, { ...existing });
          sheet.cells.delete(key);
          after.set(key, undefined);
        }
      }
    }

    // Remove any existing merges that overlap
    const merged = mergedBefore.filter(m =>
      !(m.startRow <= er && m.endRow >= sr && m.startCol <= ec && m.endCol >= sc)
    );
    merged.push({ startRow: sr, startCol: sc, endRow: er, endCol: ec });
    sheet.mergedCells = merged;

    undoMgr.push({
      type: "merge",
      sheetId: sheet.id,
      before,
      after,
      meta: { mergedCellsBefore: mergedBefore, mergedCellsAfter: [...merged] },
    });
    set({ sheets: [...s.sheets] });
  },

  unmergeCells: () => {
    const s = get();
    const sheet = s.activeSheet();
    const { row, col } = s.selection.active;

    const mergedBefore = sheet.mergedCells ? [...sheet.mergedCells] : [];
    // Find merge containing the active cell
    const mergeIdx = mergedBefore.findIndex(m =>
      row >= m.startRow && row <= m.endRow && col >= m.startCol && col <= m.endCol
    );
    if (mergeIdx < 0) return; // no merge at active cell

    const mergedAfter = [...mergedBefore];
    mergedAfter.splice(mergeIdx, 1);
    sheet.mergedCells = mergedAfter;

    const emptyBefore = new Map<string, Cell | undefined>();
    const emptyAfter = new Map<string, Cell | undefined>();
    undoMgr.push({
      type: "unmerge",
      sheetId: sheet.id,
      before: emptyBefore,
      after: emptyAfter,
      meta: { mergedCellsBefore: mergedBefore, mergedCellsAfter: mergedAfter },
    });
    set({ sheets: [...s.sheets] });
  },

  getMergeAt: (row, col) => {
    const sheet = get().activeSheet();
    return (sheet.mergedCells ?? []).find(m =>
      row >= m.startRow && row <= m.endRow && col >= m.startCol && col <= m.endCol
    ) ?? null;
  },

  setCellHyperlink: (row, col, url) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key) ?? { value: null };
    sheet.cells.set(key, { ...cell, hyperlink: url });
    set({ sheets: [...get().sheets] });
  },

  removeCellHyperlink: (row, col) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key);
    if (cell?.hyperlink) {
      const { hyperlink: _, ...rest } = cell;
      sheet.cells.set(key, rest);
      set({ sheets: [...get().sheets] });
    }
  },

  setCellImage: (row, col, imageUrl) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key) ?? { value: null };
    sheet.cells.set(key, { ...cell, imageUrl });
    set({ sheets: [...get().sheets] });
  },

  removeCellImage: (row, col) => {
    const sheet = get().activeSheet();
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key);
    if (cell?.imageUrl) {
      const { imageUrl: _, ...rest } = cell;
      sheet.cells.set(key, rest);
      set({ sheets: [...get().sheets] });
    }
  },

  // ── Row/Column Grouping ────────────────────────────────────────────────────

  groupRows: (start, end) => {
    const s = get();
    const sheet = s.activeSheet();
    const groups: RowColGroup[] = sheet.rowGroups ?? [];
    // Merge overlapping or adjacent groups
    const newGroup: RowColGroup = { start: Math.min(start, end), end: Math.max(start, end), collapsed: false };
    const merged = [...groups.filter(g => g.end < newGroup.start - 1 || g.start > newGroup.end + 1), newGroup];
    sheet.rowGroups = merged.sort((a, b) => a.start - b.start);
    set({ sheets: [...s.sheets] });
  },

  ungroupRows: (start, end) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.rowGroups = (sheet.rowGroups ?? []).filter(g => !(g.start >= start && g.end <= end));
    set({ sheets: [...s.sheets] });
  },

  toggleRowGroup: (start) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.rowGroups) return;
    const groups = sheet.rowGroups.map(g => g.start === start ? { ...g, collapsed: !g.collapsed } : g);
    // Update hiddenRows based on collapsed state
    const hidden = new Set<number>(sheet.hiddenRows ?? []);
    for (const g of groups) {
      for (let r = g.start + 1; r <= g.end; r++) {
        if (g.collapsed) hidden.add(r); else hidden.delete(r);
      }
    }
    sheet.rowGroups = groups;
    sheet.hiddenRows = hidden.size > 0 ? hidden : undefined;
    set({ sheets: [...s.sheets] });
  },

  groupCols: (start, end) => {
    const s = get();
    const sheet = s.activeSheet();
    const groups: RowColGroup[] = sheet.colGroups ?? [];
    const newGroup: RowColGroup = { start: Math.min(start, end), end: Math.max(start, end), collapsed: false };
    const merged = [...groups.filter(g => g.end < newGroup.start - 1 || g.start > newGroup.end + 1), newGroup];
    sheet.colGroups = merged.sort((a, b) => a.start - b.start);
    set({ sheets: [...s.sheets] });
  },

  ungroupCols: (start, end) => {
    const s = get();
    const sheet = s.activeSheet();
    sheet.colGroups = (sheet.colGroups ?? []).filter(g => !(g.start >= start && g.end <= end));
    set({ sheets: [...s.sheets] });
  },

  toggleColGroup: (start) => {
    const s = get();
    const sheet = s.activeSheet();
    if (!sheet.colGroups) return;
    const groups = sheet.colGroups.map(g => g.start === start ? { ...g, collapsed: !g.collapsed } : g);
    const hidden = new Set<number>(s.hiddenCols ?? []);
    for (const g of groups) {
      for (let c = g.start + 1; c <= g.end; c++) {
        if (g.collapsed) hidden.add(c); else hidden.delete(c);
      }
    }
    sheet.colGroups = groups;
    set({ sheets: [...s.sheets], hiddenCols: hidden });
  },

  // ── Undo/Redo history access ───────────────────────────────────────────────

  getUndoHistory: () => {
    return undoMgr.getHistory();
  },
}));

// ── Auto-persist workbook state to localStorage (2s debounce) ──
let _persistTimer: ReturnType<typeof setTimeout> | null = null;
let _recoveryTimer: ReturnType<typeof setTimeout> | null = null;

/** Set by appStore to avoid circular imports */
let _fileNameGetter: (() => string) | null = null;
export function setFileNameGetter(fn: () => string): void {
  _fileNameGetter = fn;
}

function debouncedPersist() {
  if (_persistTimer) clearTimeout(_persistTimer);
  _persistTimer = setTimeout(() => {
    const state = useSheetStore.getState();
    const idx = state.sheets.findIndex(sh => sh.id === state.activeSheetId);
    try {
      const json = saveToJson(
        state.sheets,
        state.styles,
        idx >= 0 ? idx : 0,
        state.pivotConfigs,
        state.slicers,
        state.scenarios,
      );
      saveWorkbookState(json);
    } catch { /* ignore serialization errors */ }
  }, 2000);

  // Also save recovery state (slightly after workbook save)
  if (_recoveryTimer) clearTimeout(_recoveryTimer);
  _recoveryTimer = setTimeout(() => {
    const state = useSheetStore.getState();
    const idx = state.sheets.findIndex(sh => sh.id === state.activeSheetId);
    try {
      const json = saveToJson(
        state.sheets,
        state.styles,
        idx >= 0 ? idx : 0,
        state.pivotConfigs,
        state.slicers,
        state.scenarios,
      );
      const fileName = _fileNameGetter?.() ?? "Untitled";
      saveRecoveryState(json, fileName);
    } catch { /* ignore serialization errors */ }
  }, 2500);
}

// Subscribe to state changes and auto-persist
useSheetStore.subscribe((state, prev) => {
  if (state.sheets !== prev.sheets || state.styles !== prev.styles) {
    debouncedPersist();
  }
});

// On startup, restore persisted workbook if no file is open
try {
  const saved = loadWorkbookState();
  if (saved) {
    const { sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios } = loadFromJson(saved);
    if (sheets.length > 0) {
      // Recalc all formula cells
      for (const sheet of sheets) {
        recalcSheet(sheet, styles, sheets);
      }
      useSheetStore.setState({
        sheets,
        styles,
        activeSheetId: sheets[activeSheetIndex]?.id ?? sheets[0].id,
        pivotConfigs: pivotConfigs ?? [],
        slicers: slicers ?? [],
        scenarios: scenarios ?? [],
      });
    }
  }
} catch { /* ignore — start with default empty sheet */ }

// Used area for huge ranges (finding 2132:1004): the formula engine reads A1:XFD1048576 only up to here.
setUsedAreaProvider((sheetName?: string) => {
  const state = useSheetStore.getState();
  const sheet = usedAreaSheet(state.sheets, sheetName, getCurrentRecalcSheetId(), state.activeSheetId);
  return sheet ? { maxRow: maxUsedRow(sheet), maxCol: maxUsedCol(sheet) } : null;
});

/** The sheet whose used area bounds a huge range: the named sheet, else the one being recalculated, else the active one. */
export function usedAreaSheet<T extends { id: string; name: string }>(sheets: T[], sheetName: string | undefined, recalcId: string | null | undefined, activeId: string): T | undefined {
  if (sheetName) return sheets.find((s) => s.name === sheetName);
  return sheets.find((s) => s.id === (recalcId ?? activeId)) ?? sheets.find((s) => s.id === activeId);
}

// Wire up named range resolver for formula engine
setNamedRangeResolver((name: string) => {
  const state = useSheetStore.getState();
  const sheet = state.activeSheet();
  const nr = sheet.namedRanges?.get(name.toUpperCase());
  if (!nr) {
    // Search all sheets for workbook-level named ranges
    for (const sh of state.sheets) {
      const found = sh.namedRanges?.get(name.toUpperCase());
      if (found && !found.sheetId) {
        return { range: found.range, sheetName: sh.name, formula: found.formula };
      }
    }
    return null;
  }
  const targetSheet = nr.sheetId ? state.sheets.find(s => s.id === nr.sheetId) : undefined;
  return { range: nr.range, sheetName: targetSheet?.name, formula: nr.formula };
});

// Wire up sheet info resolver for SHEET / SHEETS functions
setSheetInfoResolver(() => {
  const state = useSheetStore.getState();
  const visibleSheets = state.sheets.filter(s => !state.hiddenSheetIds.has(s.id));
  const activeIdx = visibleSheets.findIndex(s => s.id === state.activeSheetId);
  return {
    count: visibleSheets.length,
    activeIndex: activeIdx >= 0 ? activeIdx : 0,
    names: visibleSheets.map(s => s.name),
  };
});

// Wire up formula checker for ISFORMULA support
setFormulaChecker((row: number, col: number, sheetName?: string) => {
  const state = useSheetStore.getState();
  const sheet = sheetName
    ? (state.sheets.find(s => s.name === sheetName) ?? state.activeSheet())
    : state.activeSheet();
  const key = `${row},${col}`;
  return !!(sheet.cells.get(key)?.formula);
});

// ── Async writeback (B3): IMPORT*/WEBSERVICE / =AI() / =JS() ───────────────────
// The formula engine's synchronous handlers delegate to the async cell engine, which
// fetches/computes in the background and re-triggers recalc when a value lands. See
// lib/asyncCellEngine.ts. Resolvers are environment-gated (real fetch / Worker in the app;
// AI stays unresolved until a provider is configured — default-off egress).
setImportDataHandler(getImport);
setImportRangeHandler(getImportRange);
// =AI() cell handler. When the cell being recalculated belongs to the DEMO sheet
// (id === DEMO_SHEET_ID), its =AI() cells resolve to PRE-COMPUTED sample results with NO egress —
// served regardless of provider config, so the "not a live model" banner is never a lie. We gate
// on the sheet CURRENTLY BEING RECALCULATED (getCurrentRecalcSheetId), NOT the store's active
// sheet: during loadSheets the initial recalc runs BEFORE activeSheetId is committed, so
// activeSheet() would be stale (demo cells would wrongly hit the live path → #GETTING_DATA, and a
// real file loaded after the demo could wrongly get canned answers). Keying off the owning sheet
// of the cell can't desync: any real workbook/sheet has a different id and falls through to the
// live async path (getAI → aiResolver), so real =AI() is unaffected.
setAICellHandler((prompt, context) => {
  // Demo detection = "does the cell being evaluated belong to the demo sheet?".
  //  • During a recalc pass the engine tells us which sheet is being recalculated — robust even
  //    mid-loadSheets, before activeSheetId is committed (that was the load-time bug).
  //  • OUTSIDE a recalc there is no context: setCellValue evaluates a freshly-edited =AI() cell
  //    with a BARE evaluateFormula BEFORE its recalcDirty. There we fall back to the COMMITTED
  //    active sheet, which is reliably the edited sheet at edit time. Without this, editing an
  //    =AI() cell on the demo sheet with a provider configured would fire a live call BEFORE the
  //    recalc served the canned answer — egress under the "not a live model" banner. The fallback
  //    is safe for real files: it only triggers when NO recalc context is set, and during
  //    loadSheets the context IS set (to each recalced sheet's own id), so a real sheet loaded
  //    after the demo never matches DEMO_SHEET_ID.
  const recalcId = getCurrentRecalcSheetId();
  const isDemoSheet = recalcId === DEMO_SHEET_ID
    || (recalcId === null && useSheetStore.getState().activeSheet()?.id === DEMO_SHEET_ID);
  const demo = resolveDemoAICell(prompt, context, isDemoSheet);
  if (demo !== undefined) return demo;
  // Live =AI(): only reach the async backend when a provider is configured. When it is NOT,
  // return null so the cell pends WITHOUT any network egress — egress is default-off and only
  // fires once the user configures a provider (same gate as the AI-Formula dialog). getAI →
  // aiResolver below performs the actual, consented call.
  if (!isAIConfigured(loadAIConfig())) return null;
  return getAI(prompt, context);
});
setJsCellHandler(getJS);

/** Cell value for IMPORTRANGE of a workbook not opened or allowed in this app. */
export const LINKED_WORKBOOK_ERROR = "#LINK!";

export function linkedWorkbookNotice(source: string): string {
  return `A formula reads ${source}, a linked workbook not opened in this app (${LINKED_WORKBOOK_ERROR}). Allow it once to load its values.`;
}

/** "Allow this workbook…": pick the linked workbook in the Rust dialog (approves it), then reload links. */
export async function allowLinkedWorkbook(): Promise<boolean> {
  const { pickOpenFile } = await import("../lib/fileAccess");
  const picked = await pickOpenFile([{ name: "FluxSheets", extensions: ["fxs"] }]);
  if (!picked) return false;
  clearAsyncCellCaches();
  recalcActiveAfterWriteback();
  return true;
}

function recalcActiveAfterWriteback(): void {
  const state = useSheetStore.getState();
  for (const sheet of state.sheets) {
    const dirty = new Set<string>();
    for (const [key, cell] of sheet.cells) {
      if (cell.formula) dirty.add(key);
    }
    if (dirty.size) recalcDirty(sheet, dirty, state.sheets);
  }
  // Module scope — the store creator's `set` is not in scope here; setState is the
  // store's public equivalent (was a ReferenceError on every async writeback).
  useSheetStore.setState({ sheets: [...state.sheets] });
}

configureAsyncCellEngine({
  onResolved: recalcActiveAfterWriteback,
  // SSRF-hardened transport (lib/publicFetch.ts → the `fetch_public_text` Rust
  // command). The URL here comes from a CELL, i.e. from whoever wrote the file,
  // so it must never reach the unrestricted plugin-http transport: that would let
  // a workbook probe loopback services, RFC1918 hosts and cloud metadata from the
  // Rust process, where the WebView CSP cannot see the request at all. This path
  // is additionally gated by the external-content trust check in the async cell
  // engine, so an untrusted workbook never gets here in the first place.
  // CSV/list/table come back as text for v1 — the formula functions post-process.
  // Refused, failed and oversized responses cache #ERROR!.
  importResolver: async (url: string) => {
    try {
      return await fetchPublicText(url);
    } catch {
      return "#ERROR!";
    }
  },
  // IMPORTRANGE(source, range): read a range from ANOTHER LOCAL .fxs workbook. Confined-filesystem
  // only — NO network egress (that SSRF surface is deliberately avoided). The workspace root is the
  // directory of the currently-open workbook; the Rust `read_confined_spreadsheet_file` command
  // canonicalizes and rejects any path that escapes that root (SEC-02). An unsaved workbook has no
  // root → fail closed with #REF!. The parse + A1 resolution runs through the pure extractFxsRange
  // helper; the resolved 2-D array is JSON-encoded (the async cache stores scalars) for the engine
  // to decode and spill. Any rejection (confinement / not-found / malformed) fails closed.
  importRangeResolver: async (source: string, range: string): Promise<import("../types").CellValue> => {
    try {
      const { useAppStore } = await import("./appStore");
      const filePath = useAppStore.getState().filePath;
      if (!filePath) return "#REF!"; // no workspace root (unsaved workbook) → refuse the read
      const root = filePath.replace(/[\\/][^\\/]*$/, ""); // dirname of the open workbook
      if (!root || root === filePath) return "#REF!";
      const text = await invoke<string>("read_confined_spreadsheet_file", { root, path: source });
      if (typeof text !== "string" || text.length === 0) return "#REF!"; // no data / not in Tauri
      const result = extractFxsRange(text, range);
      return result.ok ? JSON.stringify(result.rows) : result.error;
    } catch (e) {
      // Strict: a linked workbook loads only after the user opened or allowed that exact file once.
      if (String(e).includes(LINKED_NOT_APPROVED)) {
        const { useAppStore } = await import("./appStore");
        useAppStore.setState({ fileNotice: { message: linkedWorkbookNotice(source), action: "allow-workbook" } });
        return LINKED_WORKBOOK_ERROR;
      }
      return "#REF!"; // read rejected by confinement, file not found, or unreadable → fail closed
    }
  },
  // =JS(): evaluate user code off the main thread in a Worker (no DOM access). Browser-only
  // default; node/tests inject a stub. Code runs as `(args) => { <code> }`.
  jsResolver: typeof Worker !== "undefined"
    ? (code: string, args: import("../types").CellValue[]) =>
        new Promise<import("../types").CellValue>((resolve) => {
          try {
            const src = `self.onmessage=(e)=>{try{const f=new Function('args', e.data.code);const r=f(e.data.args);self.postMessage({ok:true,r});}catch(err){self.postMessage({ok:false});}}`;
            const blob = new Blob([src], { type: "application/javascript" });
            const w = new Worker(URL.createObjectURL(blob));
            const timer = setTimeout(() => { w.terminate(); resolve("#TIMEOUT!"); }, 2000);
            w.onmessage = (e: MessageEvent) => {
              clearTimeout(timer); w.terminate();
              resolve(e.data?.ok ? (e.data.r ?? null) : "#ERROR!");
            };
            w.onerror = () => { clearTimeout(timer); w.terminate(); resolve("#ERROR!"); };
            w.postMessage({ code, args });
          } catch { resolve("#ERROR!"); }
        })
    : null,
  // =AI(): live LLM backend for in-cell =AI("prompt"). Egress is DEFAULT-OFF and consent-gated —
  // the setAICellHandler above only routes here when isAIConfigured(loadAIConfig()) is true (a real
  // provider key OR a non-default endpoint), the SAME gate the AI-Formula dialog uses. The config is
  // re-read at call time and egress is refused (defense-in-depth) if it is no longer configured.
  // Errors and empty responses fail closed to #ERROR!; the async cache dedups by prompt+context so a
  // given =AI() cell fires at most one network call (no hammering on recalc).
  aiResolver: typeof fetch !== "undefined"
    ? async (prompt: string, context: string): Promise<import("../types").CellValue> => {
        const config = loadAIConfig();
        if (!isAIConfigured(config)) return "#ERROR!"; // no consented provider → no egress
        try {
          const fullPrompt = context && context.trim().length > 0
            ? `${prompt}\n\nContext:\n${context}`
            : prompt;
          const answer = await queryAI(fullPrompt, config);
          return answer && answer.trim().length > 0 ? answer : "#ERROR!";
        } catch {
          return "#ERROR!";
        }
      }
    : null,
});

// Public primers kept for REST-bridge / external callers (now delegate to the engine).
export function setImportDataCache(url: string, value: import("../types").CellValue): void {
  primeImportCache(url, value);
}
export function setAICellCache(prompt: string, context: string, value: string): void {
  primeAICache(prompt, context, value);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Record a reversible undo entry for a whole-cells-map structural change
// (insert/delete rows or cols, sort). beforeSnap must be a DEEP copy taken
// BEFORE the operation runs, because these ops adjust cell.formula in place.
function pushCellsUndo(sheetId: string, beforeSnap: Map<string, Cell>, afterCells: Map<string, Cell>) {
  const before = new Map<string, Cell | undefined>();
  const after = new Map<string, Cell | undefined>();
  const keys = new Set<string>([...beforeSnap.keys(), ...afterCells.keys()]);
  for (const key of keys) {
    const b = beforeSnap.get(key);
    const a = afterCells.get(key);
    before.set(key, b ? { ...b } : undefined);
    after.set(key, a ? { ...a } : undefined);
  }
  undoMgr.push({ type: "edit", sheetId, before, after });
}

function snapshotCells(cells: Map<string, Cell>): Map<string, Cell> {
  return new Map<string, Cell>([...cells].map(([k, c]) => [k, { ...c }] as [string, Cell]));
}
