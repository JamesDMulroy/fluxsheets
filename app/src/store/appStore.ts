import { create } from "zustand";
import { invoke } from "../lib/safeTauri";
import type { AppSettings, AccentColor, CellStyle } from "../types";
import { importXlsxWorkbook, exportXlsxWorkbook } from "../lib/io-xlsx";

import { ACCENT_HEX, DEFAULT_SURFACES } from "../types";
import {
  loadSettings, saveSettings, loadRecentFiles, saveRecentFiles, addRecentFile,
  loadWorkbookState, clearWorkbookState, loadWorkbookSavedAt,
  loadRecoveryState, clearRecoveryState,
} from "./persistence";
import { isNotApprovedError, backupFile } from "../lib/fileAccess";
import type { RecoveryState } from "./persistence";
import { useSheetStore, setFileNameGetter } from "./sheetStore";
import { saveToJson, loadFromJson, importCSVToSheet, createSheet, generateSheetId } from "../lib/fileTypes";
import { buildDemoWorkbook, DEMO_WORKBOOK_NAME } from "../data/demoWorkbook";
import { parseCSV, toCSV } from "../lib/csvParser";
import { maxUsedRow, maxUsedCol } from "../lib/cellUtils";
import { exportToPDF } from "../lib/pdfExport";
import type { ImportQueryDefinition } from "../lib/dataImport";
import { exportSheetToCsv, importCsvFromDialog } from "../lib/io-csv";
import { fetchPublicText, MAX_PUBLIC_FETCH_BYTES } from "../lib/publicFetch";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  accentColor: "green",
  gridLines: true,
  autoSave: false,
  autoSaveIntervalSec: 30,
  recentFiles: [],
  surfaces: { ...DEFAULT_SURFACES },
};

/**
 * Keep only keys that exist in the defaults (plus the optional `zoom`), at the top level and in
 * `surfaces`, so settings stored by older versions load cleanly without dead keys.
 */
export function sanitizeStoredSettings(stored: unknown, defaults: AppSettings): AppSettings {
  const isObj = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(stored)) return { ...defaults, surfaces: { ...defaults.surfaces } };
  const out: Record<string, unknown> = { ...defaults };
  const allowed = new Set<string>([...Object.keys(defaults), "zoom"]);
  for (const key of Object.keys(stored)) {
    if (key !== "surfaces" && allowed.has(key)) out[key] = stored[key];
  }
  const surfaces: Record<string, unknown> = { ...defaults.surfaces };
  if (isObj(stored.surfaces)) {
    for (const key of Object.keys(defaults.surfaces)) {
      if (key in stored.surfaces) surfaces[key] = stored.surfaces[key];
    }
  }
  out.surfaces = surfaces;
  return out as unknown as AppSettings;
}

// Result contract for save operations. Always resolves (never rejects) so UI
// callers (Toolbar, Ctrl+S, autosave) can ignore it without unhandled rejections,
// while the API bridge can distinguish success / failure / cancellation.
export type SaveResult = { ok: true } | { ok: false; error: string };

// Result contract for URL import so callers (ImportURLDialog) can show the
// caller-facing failure instead of only console.error (audit 20260826 D2).
export type ImportURLResult = { ok: true; sheetName: string } | { ok: false; error: string };

export function recoveryIsNewerThanWorkbook(recoveryTimestamp: number, workbookTimestamp?: number): boolean {
  return workbookTimestamp === undefined || recoveryTimestamp > workbookTimestamp;
}

export interface FileNotice {
  message: string;
  action: "open-file" | "save-as" | "allow-workbook" | "info";
}

interface AppState {
  settings: AppSettings;
  initialized: boolean;
  filePath: string | null;
  legacyBackupPath: string | null;
  fileName: string;
  isDirty: boolean;
  showSettings: boolean;
  showHelp: boolean;
  showFindReplace: boolean;
  showChartEditor: boolean;
  showCFEditor: boolean;
  showValidationEditor: boolean;
  showDataImportWizard: boolean;
  showPivotDialog: boolean;
  showGoalSeek: boolean;
  showScenarioManager: boolean;
  showProtectSheet: boolean;
  showAIFormula: boolean;
  showMacroDialog: boolean;
  showNamedRanges: boolean;
  showWelcomeScreen: boolean;
  showGoTo: boolean;
  showPageSetup: boolean;
  showFunctionBrowser: boolean;
  showSortDialog: boolean;
  showAIAnalysis: boolean;
  showSensitivityTable: boolean;
  showVersionHistory: boolean;
  showSparklineGenerator: boolean;
  showCommentPanel: boolean;
  showSolver: boolean;
  showFormulaExplainer: boolean;
  showUndoHistory: boolean;
  showGroupingPanel: boolean;
  /** Cell Lens inspector + on-grid dependency trace (signature instrument). Default on. */
  showCellLens: boolean;
  macroRecording: boolean;
  macroSteps: import("../lib/macroEngine").MacroStep[];
  importQueries: ImportQueryDefinition[];

  // Recovery
  showRecoveryDialog: boolean;
  recoveryState: RecoveryState | null;

  // Init
  init: () => void;

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => void;
  toggleTheme: () => void;
  setAccentColor: (color: AccentColor) => void;

  // File I/O
  newFile: () => void;
  openSampleWorkbook: () => void;
  openFile: () => Promise<void>;
  saveFile: () => Promise<SaveResult>;
  saveFileAs: () => Promise<SaveResult>;
  importCSV: () => Promise<void>;
  importCSVFromURL: (url: string) => Promise<ImportURLResult>;
  exportCSV: () => Promise<SaveResult>;
  importXLSX: () => Promise<void>;
  exportXLSX: () => Promise<void>;
  exportPDF: () => Promise<void>;
  showImportURL: boolean;
  toggleImportURL: () => void;

  // UI
  toggleSettings: () => void;
  toggleHelp: () => void;
  toggleFindReplace: () => void;
  toggleChartEditor: () => void;
  toggleCFEditor: () => void;
  toggleValidationEditor: () => void;
  toggleDataImportWizard: () => void;
  togglePivotDialog: () => void;
  toggleGoalSeek: () => void;
  toggleScenarioManager: () => void;
  toggleProtectSheet: () => void;
  toggleAIFormula: () => void;
  toggleMacroDialog: () => void;
  toggleNamedRanges: () => void;
  toggleGoTo: () => void;
  togglePageSetup: () => void;
  toggleFunctionBrowser: () => void;
  toggleSortDialog: () => void;
  toggleAIAnalysis: () => void;
  toggleSensitivityTable: () => void;
  toggleVersionHistory: () => void;
  toggleSparklineGenerator: () => void;
  toggleCommentPanel: () => void;
  toggleSolver: () => void;
  toggleFormulaExplainer: () => void;
  toggleUndoHistory: () => void;
  toggleGroupingPanel: () => void;
  toggleCellLens: () => void;
  dismissWelcomeScreen: () => void;
  openRecentFile: (path: string) => Promise<void>;
  /** A refused open or save, shown by FileNoticeBar with one-click recovery. */
  fileNotice: FileNotice | null;
  startMacroRecording: () => void;
  stopMacroRecording: () => import("../lib/macroEngine").MacroStep[];
  recordMacroStep: (action: string, params: Record<string, unknown>) => void;
  setDirty: (dirty: boolean) => void;
  upsertImportQuery: (query: ImportQueryDefinition) => void;
  deleteImportQuery: (id: string) => void;

  // Recovery
  recoverDraft: () => void;
  discardDraft: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  initialized: false,
  filePath: null,
  legacyBackupPath: null,
  fileName: "Untitled",
  isDirty: false,
  showSettings: false,
  showHelp: false,
  showFindReplace: false,
  showChartEditor: false,
  showCFEditor: false,
  showValidationEditor: false,
  showDataImportWizard: false,
  showPivotDialog: false,
  showGoalSeek: false,
  showScenarioManager: false,
  showImportURL: false,
  showProtectSheet: false,
  showAIFormula: false,
  showMacroDialog: false,
  showNamedRanges: false,
  showGoTo: false,
  showPageSetup: false,
  showFunctionBrowser: false,
  showSortDialog: false,
  showAIAnalysis: false,
  showSensitivityTable: false,
  showVersionHistory: false,
  showSparklineGenerator: false,
  showCommentPanel: false,
  showSolver: false,
  showFormulaExplainer: false,
  showUndoHistory: false,
  showGroupingPanel: false,
  showCellLens: true,
  showWelcomeScreen: true,
  fileNotice: null,
  macroRecording: false,
  macroSteps: [],
  importQueries: [],
  showRecoveryDialog: false,
  recoveryState: null,

  init: () => {
    // Sanitize drops keys removed in 0.3.0 and deep-merges surfaces so flags added later get defaults.
    const settings = sanitizeStoredSettings(loadSettings(DEFAULT_SETTINGS), DEFAULT_SETTINGS);
    settings.recentFiles = loadRecentFiles();
    applyTheme(settings);

    // Wire up file name getter for recovery state (avoids circular import)
    setFileNameGetter(() => useAppStore.getState().fileName);

    // Check if there's persisted workbook state
    const savedWorkbook = loadWorkbookState();
    const hasSavedWorkbook = !!savedWorkbook;

    // Check for recovery state
    const recovery = loadRecoveryState();
    let showRecoveryDialog = false;
    let recoveryState: RecoveryState | null = null;

    if (recovery && recovery.json && recovery.timestamp && recoveryIsNewerThanWorkbook(
      recovery.timestamp,
      savedWorkbook ? loadWorkbookSavedAt() : undefined,
    )) {
      // Show recovery dialog if recovery is newer than last workbook save
      // (or if there's no saved workbook at all but recovery exists)
      showRecoveryDialog = true;
      recoveryState = recovery;
    }

    set({
      settings,
      initialized: true,
      showWelcomeScreen: !hasSavedWorkbook && !showRecoveryDialog && settings.recentFiles.length > 0,
      showRecoveryDialog,
      recoveryState,
    });
  },

  updateSettings: (patch) => {
    const s = get();
    const settings = { ...s.settings, ...patch };
    saveSettings(settings);
    applyTheme(settings);
    set({ settings });
  },

  toggleTheme: () => {
    const s = get();
    const theme = s.settings.theme === "dark" ? "light" : "dark";
    get().updateSettings({ theme });
  },

  setAccentColor: (color) => {
    get().updateSettings({ accentColor: color });
  },

  newFile: () => {
    const sheet = createSheet(generateSheetId(), "Sheet 1");
    // Trusted source: a blank workbook this app just created has no author but
    // the user, so there is nothing to gate.
    useSheetStore.getState().loadSheets([sheet], [], 0, undefined, undefined, undefined, { trust: "trusted" });
    clearWorkbookState();
    set({ filePath: null, fileName: "Untitled", isDirty: false, showWelcomeScreen: false, importQueries: [] });
  },

  // Open the built-in =AI() demo workbook: real formulas + =AI() cells that resolve to
  // PRE-COMPUTED sample results with NO network egress and NO API key. Honestly labelled as a
  // demo (banner cell + per-cell notes + title-bar name). The demo sheet's =AI() cells always
  // resolve to the canned sample regardless of provider config (zero egress; the "not a live
  // model" banner is never a lie); real =AI() runs live in any OTHER sheet/workbook.
  openSampleWorkbook: () => {
    const { sheet, styles } = buildDemoWorkbook();
    // Trusted source: the demo workbook is compiled into the bundle, and its
    // =AI() cells resolve to pre-computed samples with no egress either way.
    useSheetStore.getState().loadSheets([sheet], styles, 0, undefined, undefined, undefined, { trust: "trusted" });
    clearWorkbookState();
    set({ filePath: null, fileName: DEMO_WORKBOOK_NAME, isDirty: false, showWelcomeScreen: false, importQueries: [] });
  },

  openFile: async () => {
    try {
      const { pickOpenFile, readTextFile } = await import("../lib/fileAccess");
      const selected = await pickOpenFile([
          { name: "FluxSheets", extensions: ["fxs"] },
          { name: "CSV", extensions: ["csv"] },
          { name: "All Files", extensions: ["*"] },
      ]);
      if (!selected) return; // dialog cancelled → leave the demo (and its =AI() cells) intact
      const path = typeof selected === "string" ? selected : String(selected);
      const text = await readTextFile(path);

      if (path.endsWith(".csv") || path.endsWith(".tsv") || path.endsWith(".txt")) {
        const openExt = path.split(".").pop()?.toLowerCase();
        let openDelim = ",";
        if (openExt === "tsv") openDelim = "\t";
        else {
          const fl = text.split("\n")[0] ?? "";
          if (fl.includes("\t") && !fl.includes(",")) openDelim = "\t";
          else if (fl.includes(";") && !fl.includes(",")) openDelim = ";";
        }
        const { cells, rows: _r, cols: _c, formats } = parseCSV(text, openDelim);
        const name = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "Import";
        const sheet = importCSVToSheet(cells, name);
        const styles: CellStyle[] = [];
        for (const [key, fmt] of formats) {
          const cell = sheet.cells.get(key);
          if (!cell) continue;
          let styleIndex = styles.findIndex(style => style.numberFormat === fmt);
          if (styleIndex < 0) {
            styleIndex = styles.length;
            styles.push({ numberFormat: fmt });
          }
          cell.styleIndex = styleIndex;
        }
        useSheetStore.getState().loadSheets([sheet], styles, 0);
        set({ filePath: null, fileName: name, isDirty: true, showWelcomeScreen: false });
      } else {
        const { sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios, importQueries, legacyDatesMigrated } = loadFromJson(text);
        useSheetStore.getState().loadSheets(sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios);
        const fname = path.split(/[\\/]/).pop() ?? "Untitled";
        const recentFiles = addRecentFile(path, get().settings.recentFiles);
        saveRecentFiles(recentFiles);
        set({ filePath: path, legacyBackupPath: legacyDatesMigrated > 0 ? path : null, fileName: fname, isDirty: false, showWelcomeScreen: false, importQueries });
        get().updateSettings({ recentFiles });
      }
    } catch (e) {
      console.error("Open file error:", e);
    }
  },

  saveFile: async (): Promise<SaveResult> => {
    const s = get();
    if (s.filePath) {
      try {
        const { writeTextFile } = await import("../lib/fileAccess");
        const sheetState = useSheetStore.getState();
        const idx = sheetState.sheets.findIndex(sh => sh.id === sheetState.activeSheetId);
        const json = saveToJson(
          sheetState.sheets,
          sheetState.styles,
          idx >= 0 ? idx : 0,
          sheetState.pivotConfigs,
          sheetState.slicers,
          sheetState.scenarios,
          get().importQueries,
        );
        if (get().legacyBackupPath === s.filePath) await backupFile(s.filePath);
        await writeTextFile(s.filePath, json);
        // Update recent file timestamp on save
        const recentFiles = addRecentFile(s.filePath, get().settings.recentFiles);
        saveRecentFiles(recentFiles);
        get().updateSettings({ recentFiles });
        // Clear recovery state after successful save
        clearRecoveryState();
        set({ isDirty: false, legacyBackupPath: null });
        return { ok: true };
      } catch (e) {
        console.error("Save error:", e);
        // A path remembered from an earlier version is not approved: offer Save as, keep the work.
        if (isNotApprovedError(e)) set({ fileNotice: { message: e instanceof Error ? e.message : String(e), action: "save-as" } });
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    } else {
      return get().saveFileAs();
    }
  },

  saveFileAs: async (): Promise<SaveResult> => {
    try {
      const { pickSaveFile, writeTextFile } = await import("../lib/fileAccess");
      const path = await pickSaveFile(
        get().fileName.endsWith(".fxs") ? get().fileName : `${get().fileName}.fxs`,
        [{ name: "FluxSheets", extensions: ["fxs"] }],
      );
      if (!path) return { ok: false, error: "Save cancelled" };
      const sheetState = useSheetStore.getState();
      const idx = sheetState.sheets.findIndex(sh => sh.id === sheetState.activeSheetId);
      const json = saveToJson(
        sheetState.sheets,
        sheetState.styles,
        idx >= 0 ? idx : 0,
        sheetState.pivotConfigs,
        sheetState.slicers,
        sheetState.scenarios,
        get().importQueries,
      );
      await writeTextFile(path, json);
      const fname = path.split(/[\\/]/).pop() ?? "Untitled";
      const recentFiles = addRecentFile(path, get().settings.recentFiles);
      saveRecentFiles(recentFiles);
      // Clear recovery state after successful save
      clearRecoveryState();
      set({ filePath: path, fileName: fname, isDirty: false, legacyBackupPath: null });
      get().updateSettings({ recentFiles });
      return { ok: true };
    } catch (e) {
      console.error("Save As error:", e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  importCSV: async () => {
    try {
      const imported = await importCsvFromDialog();
      if (!imported) return; // dialog cancelled → leave the demo (and its =AI() cells) intact
      useSheetStore.getState().addImportedSheet(imported.sheet, imported.formats);
      set({ isDirty: true, showWelcomeScreen: false });
    } catch (e) {
      console.error("Import CSV error:", e);
    }
  },

  importCSVFromURL: async (url: string): Promise<ImportURLResult> => {
    try {
      // SSRF-hardened transport, NOT netFetch: this URL is pasted by the user but
      // points at an arbitrary remote host, so it goes through the same guarded
      // Rust command the in-cell IMPORT* family uses (lib/publicFetch.ts). It
      // already rejects non-2xx, oversized and non-public targets by throwing.
      const text = await fetchPublicText(url);
      // Second, explicit bound before parsing. The transport caps the transfer;
      // this caps what the CSV parser is handed, so a body that arrives just
      // under the wire cap (or through the non-streaming test fallback) still
      // cannot be turned into a multi-million-cell sheet without a clear error.
      if (text.length > MAX_PUBLIC_FETCH_BYTES) {
        return {
          ok: false,
          error: `That file is too large to import (limit is ${MAX_PUBLIC_FETCH_BYTES / (1024 * 1024)} MiB).`,
        };
      }
      const { cells } = parseCSV(text);
      const name = url.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "URL Import";
      const sheet = importCSVToSheet(cells, name);
      const sheetName = useSheetStore.getState().addImportedSheet(sheet);
      set({ isDirty: true, showImportURL: false });
      return { ok: true, sheetName };
    } catch (e) {
      console.error("Import CSV from URL error:", e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  exportCSV: async (): Promise<SaveResult> => {
    try {
      const sheet = useSheetStore.getState().activeSheet();
      const path = await exportSheetToCsv(sheet, get().fileName, useSheetStore.getState().styles);
      if (!path) return { ok: false, error: "Export cancelled" };
      return { ok: true };
    } catch (e) {
      console.error("Export CSV error:", e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  importXLSX: async () => {
    const fname = await importXlsxWorkbook();
    if (fname) set({ filePath: null, fileName: fname, isDirty: true });
  },

  exportXLSX: async () => {
    await exportXlsxWorkbook(get().fileName);
  },

  exportPDF: async () => {
    try {
      const ss = useSheetStore.getState();
      const sheet = ss.activeSheet();
      const columnWidths = new Map<number, number>();
      sheet.columns?.forEach((def, col) => { if (def?.width) columnWidths.set(col, def.width); });
      const rowHeights = new Map<number, number>();
      sheet.rows?.forEach((def, row) => { if (def?.height) rowHeights.set(row, def.height); });
      const hiddenRows = sheet.hiddenRows ?? new Set<number>();
      const ps = sheet.pageSetup;
      await exportToPDF(sheet.cells, {
        pageSize: ps?.paperSize,
        orientation: ps?.orientation,
        margins: ps ? { top: ps.marginTop, bottom: ps.marginBottom, left: ps.marginLeft, right: ps.marginRight } : undefined,
        headerText: ps?.headerText ?? "",
        footerText: ps?.footerText ?? "",
        pageNumbers: true,
        scaling: ps?.scaling ?? 100,
        fitToPage: ps?.fitToWidth ?? false,
        gridlines: ps?.printGridlines ?? true,
        rowColHeaders: ps?.printRowColHeaders ?? true,
        columnWidths,
        rowHeights,
        hiddenRows,
        styles: ss.styles,
        sheetName: sheet.name,
      });
    } catch (e) {
      console.error("Export PDF error:", e);
    }
  },

  toggleSettings: () => set(s => ({ showSettings: !s.showSettings, showHelp: false, showFindReplace: false })),
  toggleHelp: () => set(s => ({ showHelp: !s.showHelp, showSettings: false, showFindReplace: false })),
  toggleFindReplace: () => set(s => ({ showFindReplace: !s.showFindReplace })),
  toggleChartEditor: () => set(s => ({ showChartEditor: !s.showChartEditor })),
  toggleCFEditor: () => set(s => ({ showCFEditor: !s.showCFEditor })),
  toggleValidationEditor: () => set(s => ({ showValidationEditor: !s.showValidationEditor })),
  toggleDataImportWizard: () => set(s => ({ showDataImportWizard: !s.showDataImportWizard })),
  togglePivotDialog: () => set(s => ({ showPivotDialog: !s.showPivotDialog })),
  toggleGoalSeek: () => set(s => ({ showGoalSeek: !s.showGoalSeek })),
  toggleScenarioManager: () => set(s => ({ showScenarioManager: !s.showScenarioManager })),
  toggleImportURL: () => set(s => ({ showImportURL: !s.showImportURL })),
  toggleProtectSheet: () => set(s => ({ showProtectSheet: !s.showProtectSheet })),
  toggleAIFormula: () => set(s => ({ showAIFormula: !s.showAIFormula })),
  toggleMacroDialog: () => set(s => ({ showMacroDialog: !s.showMacroDialog })),
  toggleNamedRanges: () => set(s => ({ showNamedRanges: !s.showNamedRanges })),
  toggleGoTo: () => set(s => ({ showGoTo: !s.showGoTo })),
  togglePageSetup: () => set(s => ({ showPageSetup: !s.showPageSetup })),
  toggleFunctionBrowser: () => set(s => ({ showFunctionBrowser: !s.showFunctionBrowser })),
  toggleSortDialog: () => set(s => ({ showSortDialog: !s.showSortDialog })),
  toggleAIAnalysis: () => set(s => ({ showAIAnalysis: !s.showAIAnalysis })),
  toggleSensitivityTable: () => set(s => ({ showSensitivityTable: !s.showSensitivityTable })),
  toggleVersionHistory: () => set(s => ({ showVersionHistory: !s.showVersionHistory })),
  toggleSparklineGenerator: () => set(s => ({ showSparklineGenerator: !s.showSparklineGenerator })),
  toggleCommentPanel: () => set(s => ({ showCommentPanel: !s.showCommentPanel })),
  toggleSolver: () => set(s => ({ showSolver: !s.showSolver })),
  toggleFormulaExplainer: () => set(s => ({ showFormulaExplainer: !s.showFormulaExplainer })),
  toggleUndoHistory: () => set(s => ({ showUndoHistory: !s.showUndoHistory })),
  toggleGroupingPanel: () => set(s => ({ showGroupingPanel: !s.showGroupingPanel })),
  toggleCellLens: () => set(s => ({ showCellLens: !s.showCellLens })),
  dismissWelcomeScreen: () => set({ showWelcomeScreen: false }),
  openRecentFile: async (path: string) => {
    try {
      const { readTextFile } = await import("../lib/fileAccess");
      const text = await readTextFile(path);
      const { sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios, importQueries, legacyDatesMigrated } = loadFromJson(text);
      useSheetStore.getState().loadSheets(sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios);
      const fname = path.split(/[\\/]/).pop() ?? "Untitled";
      const recentFiles = addRecentFile(path, get().settings.recentFiles);
      saveRecentFiles(recentFiles);
      set({ filePath: path, legacyBackupPath: legacyDatesMigrated > 0 ? path : null, fileName: fname, isDirty: false, showWelcomeScreen: false, importQueries });
      get().updateSettings({ recentFiles });
    } catch (e) {
      console.error("Open recent file error:", e);
      // From an earlier version, or never picked here: never trust the stored path; offer Open file.
      if (isNotApprovedError(e)) {
        set({ fileNotice: { message: e instanceof Error ? e.message : String(e), action: "open-file" } });
        return;
      }
      // Remove broken path from recent files
      const recentFiles = get().settings.recentFiles.filter(f => f.path !== path);
      saveRecentFiles(recentFiles);
      get().updateSettings({ recentFiles });
    }
  },
  startMacroRecording: () => set({ macroRecording: true, macroSteps: [] }),
  stopMacroRecording: () => {
    const steps = get().macroSteps;
    set({ macroRecording: false });
    return steps;
  },
  recordMacroStep: (action, params) => {
    if (!get().macroRecording) return;
    const step = { id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, action, params, timestamp: Date.now() };
    set(s => ({ macroSteps: [...s.macroSteps, step] }));
  },
  setDirty: (dirty) => set({ isDirty: dirty }),
  upsertImportQuery: (query) => set((s) => ({
    importQueries: [
      query,
      ...s.importQueries.filter((existing) => existing.id !== query.id),
    ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  })),
  deleteImportQuery: (id) => set((s) => ({
    importQueries: s.importQueries.filter((query) => query.id !== id),
  })),

  recoverDraft: () => {
    const recovery = get().recoveryState;
    if (!recovery) {
      set({ showRecoveryDialog: false, recoveryState: null });
      return;
    }
    try {
      const { sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios, importQueries } = loadFromJson(recovery.json);
      useSheetStore.getState().loadSheets(sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios);
      set({
        showRecoveryDialog: false,
        recoveryState: null,
        fileName: recovery.fileName || "Recovered",
        isDirty: true,
        showWelcomeScreen: false,
        importQueries,
      });
    } catch {
      // Recovery data is corrupt, discard it
      clearRecoveryState();
      set({ showRecoveryDialog: false, recoveryState: null });
    }
  },

  discardDraft: () => {
    clearRecoveryState();
    const hasSavedWorkbook = !!loadWorkbookState();
    set({
      showRecoveryDialog: false,
      recoveryState: null,
      showWelcomeScreen: !hasSavedWorkbook && get().settings.recentFiles.length > 0,
    });
  },
}));

const ACCENT_INLINE_PROPERTIES = ["--fs-accent", "--fs-accent-hover", "--fs-accent-glow", "--fs-accent-foreground"];

export function applyTheme(settings: AppSettings) {
  document.documentElement.setAttribute("data-theme", settings.theme);
  document.documentElement.setAttribute("data-accent", settings.accentColor);
  const accent = ACCENT_HEX[settings.accentColor];
  if (accent) {
    document.documentElement.style.setProperty("--fs-accent", accent.main);
    document.documentElement.style.setProperty("--fs-accent-hover", accent.hover);
    document.documentElement.style.setProperty("--fs-accent-glow", accent.glow);
    document.documentElement.style.setProperty("--fs-accent-foreground", accent.foreground);
  } else {
    // "green" has no ACCENT_HEX entry (it's the theme-aware CSS default) — clear any
    // inline overrides left behind by a prior custom accent so they don't leak.
    for (const prop of ACCENT_INLINE_PROPERTIES) {
      document.documentElement.style.removeProperty(prop);
    }
  }
}
