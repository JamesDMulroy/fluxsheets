import { lazy, Suspense, useEffect, useCallback, useRef, useState } from "react";
import { useAppStore } from "./store/appStore";
import { hydrateFromPersistence } from "./store/persistence";
import { useSheetStore, setMacroRecorder } from "./store/sheetStore";
import { shouldAutosaveToFile, autosaveIntervalMs } from "./lib/autosave";
import { initApiBridge } from "./api/bridge";
import { TitleBar } from "./components/TitleBar";
import { Toolbar } from "./components/Toolbar";
import { FormulaBar } from "./components/FormulaBar";
import { ExternalContentBanner } from "./components/ExternalContentBanner";
import { FormatToolbar } from "./components/FormatToolbar";
import { Grid } from "./components/Grid";
import { SheetTabs } from "./components/SheetTabs";
import { StatusBar } from "./components/StatusBar";
import { FindReplace } from "./components/FindReplace";
const Settings = lazy(() => import("./components/Settings").then(m => ({ default: m.Settings })));
import { Help } from "./components/Help";
import { ContextMenu } from "./components/ContextMenu";
const ChartEditor = lazy(() => import("./components/ChartEditor").then(m => ({ default: m.ChartEditor })));
import { ConditionalFormatEditor } from "./components/ConditionalFormatEditor";
import { DataValidationEditor } from "./components/DataValidationEditor";
const PivotTableDialog = lazy(() => import("./components/PivotTableDialog").then(m => ({ default: m.PivotTableDialog })));
import ProtectSheetDialog from "./components/ProtectSheetDialog";
import { AIFormulaDialog } from "./components/AIFormulaDialog";
const MacroDialog = lazy(() => import("./components/MacroDialog"));
import { WelcomeScreen } from "./components/WelcomeScreen";
import Welcome from "./components/Welcome";
import { CellLens } from "./components/CellLens";

function shouldSkipFSWelcome(): boolean {
  if (typeof window === "undefined") return true;
  const q = window.location.search;
  return (
    q.includes("started") ||
    q.includes("editor") ||
    // Key must match persistence.ts WORKBOOK_KEY ("fluxsheets-workbook") — a
    // returning user with a saved workbook should skip the welcome screen.
    !!localStorage.getItem("fluxsheets-workbook") ||
    !!localStorage.getItem("fluxsheets-onboarded")
  );
}
import { RecoveryDialog } from "./components/RecoveryDialog";
import { NamedRangesDialog } from "./components/NamedRangesDialog";
import { GoalSeekDialog } from "./components/GoalSeekDialog";
import { ScenarioManagerDialog } from "./components/ScenarioManagerDialog";
import { GoToDialog } from "./components/GoToDialog";
import { FunctionBrowser } from "./components/FunctionBrowser";
import { ImportURLDialog } from "./components/ImportURLDialog";
import { CommentDialog } from "./components/CommentDialog";
const PrintDialog = lazy(() => import("./components/PrintDialog").then(m => ({ default: m.PrintDialog })));
import { SortDialog } from "./components/SortDialog";
const AIDataAnalysisDialog = lazy(() => import("./components/AIDataAnalysisDialog").then(m => ({ default: m.AIDataAnalysisDialog })));
import { SensitivityTableDialog } from "./components/SensitivityTableDialog";
import { VersionHistoryDialog } from "./components/VersionHistoryDialog";
const SparklineGenerator = lazy(() => import("./components/SparklineGenerator").then(m => ({ default: m.SparklineGenerator })));
import { CommentThreadPanel } from "./components/CommentThreadPanel";
const SolverTool = lazy(() => import("./components/SolverTool").then(m => ({ default: m.SolverTool })));
const DataImportWizard = lazy(() => import("./components/DataImportWizard").then(m => ({ default: m.DataImportWizard })));
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FormulaExplainerDialog } from "./components/FormulaExplainerDialog";
import { extractDataFromCells, buildPivotTable } from "./lib/pivotEngine";
import { createSheet } from "./lib/fileTypes";
import { datasetToSheet } from "./lib/dataImport";
import type { ContextMenuItem } from "./types";
import { UndoHistoryPanel } from "./components/UndoHistoryPanel";
import { GroupingPanel } from "./components/GroupingPanel";
import { useDialogA11y } from "./hooks/useDialogA11y";
import { FileNoticeBar } from "./components/FileNoticeBar";
import { safeImageSrc } from "./lib/htmlSafety";

function PromptDialog({ title, label, defaultValue, onSubmit, onClose }: {
  title: string; label: string; defaultValue: string;
  onSubmit: (value: string) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const { dialogRef, dialogProps } = useDialogA11y(true);
  const handleOk = () => { onSubmit(value); onClose(); };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} {...dialogProps} aria-labelledby="prompt-dialog-title" style={{ background: "var(--fs-surface)", border: "1px solid var(--fs-border)", borderRadius: 8, padding: 20, minWidth: 360, boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
        <h3 id="prompt-dialog-title" style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600, color: "var(--fs-text)" }}>{title}</h3>
        <label htmlFor="prompt-dialog-input" style={{ display: "block", fontSize: 13, color: "var(--fs-text-muted)", marginBottom: 6 }}>{label}</label>
        <input
          id="prompt-dialog-input"
          type="text" value={value} onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") handleOk(); if (e.key === "Escape") onClose(); }}
          autoFocus
          style={{ width: "100%", padding: "6px 10px", fontSize: 13, borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)", outline: "none", boxSizing: "border-box" }}
        />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ padding: "6px 16px", fontSize: 13, borderRadius: 4, border: "1px solid var(--fs-border)", background: "transparent", color: "var(--fs-text)", cursor: "pointer" }}>Cancel</button>
          <button onClick={handleOk} style={{ padding: "6px 16px", fontSize: 13, borderRadius: 4, border: "none", background: "var(--fs-accent)", color: "var(--fs-accent-foreground)", cursor: "pointer" }}>OK</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  // Welcome — default landing per Visual Diversity Mandate. Hook-safe.
  const [showWelcome, setShowWelcome] = useState<boolean>(() => !shouldSkipFSWelcome());

  const init = useAppStore(s => s.init);
  const initialized = useAppStore(s => s.initialized);
  const openRecentFile = useAppStore(s => s.openRecentFile);
  const recentFiles = useAppStore(s => s.settings.recentFiles);
  const showSettings = useAppStore(s => s.showSettings);
  const showHelp = useAppStore(s => s.showHelp);
  const showFindReplace = useAppStore(s => s.showFindReplace);
  const showChartEditor = useAppStore(s => s.showChartEditor);
  const showCFEditor = useAppStore(s => s.showCFEditor);
  const showValidationEditor = useAppStore(s => s.showValidationEditor);
  const showDataImportWizard = useAppStore(s => s.showDataImportWizard);
  const showPivotDialog = useAppStore(s => s.showPivotDialog);
  const showGoalSeek = useAppStore(s => s.showGoalSeek);
  const showImportURL = useAppStore(s => s.showImportURL);
  const toggleImportURL = useAppStore(s => s.toggleImportURL);
  const showProtectSheet = useAppStore(s => s.showProtectSheet);
  const showAIFormula = useAppStore(s => s.showAIFormula);
  const showMacroDialog = useAppStore(s => s.showMacroDialog);
  const showNamedRanges = useAppStore(s => s.showNamedRanges);
  const showWelcomeScreen = useAppStore(s => s.showWelcomeScreen);
  const showGoTo = useAppStore(s => s.showGoTo);
  const toggleGoTo = useAppStore(s => s.toggleGoTo);
  const showFunctionBrowser = useAppStore(s => s.showFunctionBrowser);
  const toggleFunctionBrowser = useAppStore(s => s.toggleFunctionBrowser);
  const showSortDialog = useAppStore(s => s.showSortDialog);
  const toggleSortDialog = useAppStore(s => s.toggleSortDialog);
  const showAIAnalysis = useAppStore(s => s.showAIAnalysis);
  const toggleAIAnalysis = useAppStore(s => s.toggleAIAnalysis);
  const showSensitivityTable = useAppStore(s => s.showSensitivityTable);
  const toggleSensitivityTable = useAppStore(s => s.toggleSensitivityTable);
  const showVersionHistory = useAppStore(s => s.showVersionHistory);
  const toggleVersionHistory = useAppStore(s => s.toggleVersionHistory);
  const showSparklineGenerator = useAppStore(s => s.showSparklineGenerator);
  const toggleSparklineGenerator = useAppStore(s => s.toggleSparklineGenerator);
  const showPageSetup = useAppStore(s => s.showPageSetup);
  const togglePageSetup = useAppStore(s => s.togglePageSetup);
  const showRecoveryDialog = useAppStore(s => s.showRecoveryDialog);
  const toggleMacroDialog = useAppStore(s => s.toggleMacroDialog);
  const toggleNamedRanges = useAppStore(s => s.toggleNamedRanges);
  const toggleSettings = useAppStore(s => s.toggleSettings);
  const toggleHelp = useAppStore(s => s.toggleHelp);
  const toggleFindReplace = useAppStore(s => s.toggleFindReplace);
  const toggleChartEditor = useAppStore(s => s.toggleChartEditor);
  const toggleCFEditor = useAppStore(s => s.toggleCFEditor);
  const toggleValidationEditor = useAppStore(s => s.toggleValidationEditor);
  const toggleDataImportWizard = useAppStore(s => s.toggleDataImportWizard);
  const togglePivotDialog = useAppStore(s => s.togglePivotDialog);
  const toggleGoalSeek = useAppStore(s => s.toggleGoalSeek);
  const showScenarioManager = useAppStore(s => s.showScenarioManager);
  const toggleScenarioManager = useAppStore(s => s.toggleScenarioManager);
  const toggleProtectSheet = useAppStore(s => s.toggleProtectSheet);
  const newFile = useAppStore(s => s.newFile);
  const openFile = useAppStore(s => s.openFile);
  const saveFile = useAppStore(s => s.saveFile);
  const saveFileAs = useAppStore(s => s.saveFileAs);
  const setDirty = useAppStore(s => s.setDirty);


  const undo = useSheetStore(s => s.undo);
  const redo = useSheetStore(s => s.redo);
  const applyStyle = useSheetStore(s => s.applyStyle);

  const showCommentPanel = useAppStore(s => s.showCommentPanel);
  const toggleCommentPanel = useAppStore(s => s.toggleCommentPanel);
  const showSolver = useAppStore(s => s.showSolver);
  const toggleSolver = useAppStore(s => s.toggleSolver);
  const showFormulaExplainer = useAppStore(s => s.showFormulaExplainer);
  const toggleFormulaExplainer = useAppStore(s => s.toggleFormulaExplainer);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [commentDialog, setCommentDialog] = useState<{ row: number; col: number; existing: string } | null>(null);
  const [promptDialog, setPromptDialog] = useState<{ title: string; label: string; defaultValue: string; onSubmit: (value: string) => void } | null>(null);
  const showUndoHistory = useAppStore(s => s.showUndoHistory);
  const toggleUndoHistory = useAppStore(s => s.toggleUndoHistory);
  const showGroupingPanel = useAppStore(s => s.showGroupingPanel);
  const toggleGroupingPanel = useAppStore(s => s.toggleGroupingPanel);
  const showCellLens = useAppStore(s => s.showCellLens);

  const apiBridgeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    init();
    hydrateFromPersistence();
    // Wire up macro recorder (avoids circular import)
    setMacroRecorder((action, params) => useAppStore.getState().recordMacroStep(action, params));
  }, [init]);

  useEffect(() => {
    initApiBridge().then(unlisten => { apiBridgeRef.current = unlisten; });
    return () => { apiBridgeRef.current?.(); };
  }, []);

  // Auto-save timer (F): the setting was previously inert. When enabled, save to the existing
  // file on the configured interval if there are unsaved changes. Never opens a Save dialog —
  // never-saved workbooks rely on the crash-recovery draft instead.
  const autoSave = useAppStore(s => s.settings.autoSave);
  const autoSaveIntervalSec = useAppStore(s => s.settings.autoSaveIntervalSec);
  useEffect(() => {
    if (!autoSave) return;
    const id = window.setInterval(() => {
      const s = useAppStore.getState();
      if (shouldAutosaveToFile({ autoSave: s.settings.autoSave, isDirty: s.isDirty, hasFilePath: !!s.filePath })) {
        void s.saveFile();
      }
    }, autosaveIntervalMs(autoSaveIntervalSec));
    return () => window.clearInterval(id);
  }, [autoSave, autoSaveIntervalSec]);

  // Global keyboard shortcuts
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;

    // While a top-level modal is visible, only Escape (dialog close) and Tab (focus
    // trap) may proceed. Every other global launch/grid-edit shortcut yields instead
    // of stacking a second modal or mutating the sheet underneath the dialog.
    if (e.key !== "Escape" && e.key !== "Tab") {
      const hasVisibleModal = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
      ).some((el) => el.offsetParent !== null);
      if (hasVisibleModal) return;
    }

    if (ctrl && e.key === "n" && !e.shiftKey) { e.preventDefault(); newFile(); }
    else if (ctrl && e.key === "o") { e.preventDefault(); openFile(); }
    else if (ctrl && e.shiftKey && (e.key === "S" || e.key === "s")) { e.preventDefault(); saveFileAs(); }
    else if (ctrl && e.key === "s" && !e.shiftKey) { e.preventDefault(); saveFile(); }
    else if (ctrl && e.key === "z") { e.preventDefault(); undo(); }
    else if (ctrl && e.key === "y") { e.preventDefault(); redo(); }
    else if (ctrl && e.key === "b") { e.preventDefault(); applyStyle({ bold: true }); setDirty(true); }
    else if (ctrl && e.key === "i" && !e.shiftKey) { e.preventDefault(); applyStyle({ italic: true }); setDirty(true); }
    else if (ctrl && e.key === "u") { e.preventDefault(); applyStyle({ underline: true }); setDirty(true); }
    else if (ctrl && e.key === "f") { e.preventDefault(); toggleFindReplace(); }
    else if (ctrl && e.key === "h") { e.preventDefault(); if (!useAppStore.getState().showFindReplace) toggleFindReplace(); }
    else if (ctrl && e.key === "g") { e.preventDefault(); toggleGoTo(); }
    else if (ctrl && e.shiftKey && (e.key === "E" || e.key === "e")) { e.preventDefault(); toggleFormulaExplainer(); }
    else if (ctrl && e.key === "p") {
      e.preventDefault();
      togglePageSetup();
    }
    else if (ctrl && e.key === ",") { e.preventDefault(); toggleSettings(); }
    // Ctrl+= / Ctrl+- for zoom in/out
    else if (ctrl && (e.key === "=" || e.key === "+")) {
      e.preventDefault();
      const curZoom = useAppStore.getState().settings.zoom ?? 1.0;
      useAppStore.getState().updateSettings({ zoom: Math.min(2.0, Math.round((curZoom + 0.1) * 10) / 10) });
    }
    else if (ctrl && e.key === "-") {
      e.preventDefault();
      const curZoom = useAppStore.getState().settings.zoom ?? 1.0;
      useAppStore.getState().updateSettings({ zoom: Math.max(0.5, Math.round((curZoom - 0.1) * 10) / 10) });
    }
    else if (ctrl && e.key === "0") {
      e.preventDefault();
      useAppStore.getState().updateSettings({ zoom: 1.0 });
    }
    // Ctrl+D = Fill Down: copy top cell(s) of selection down through range
    else if (ctrl && e.key === "d" && !e.shiftKey) {
      e.preventDefault();
      const ss = useSheetStore.getState();
      const range = ss.selection.ranges[0];
      if (range) {
        const { start, end } = range;
        const topRow = Math.min(start.row, end.row);
        const botRow = Math.max(start.row, end.row);
        const leftCol = Math.min(start.col, end.col);
        const rightCol = Math.max(start.col, end.col);
        if (botRow > topRow) {
          for (let c = leftCol; c <= rightCol; c++) {
            const srcKey = `${topRow},${c}`;
            const sheet = ss.activeSheet();
            const srcCell = sheet.cells.get(srcKey);
            const val = srcCell?.formula ? `=${srcCell.formula}` : (srcCell?.value != null ? String(srcCell.value) : '');
            for (let r = topRow + 1; r <= botRow; r++) {
              ss.setCellValue(r, c, val);
            }
          }
          setDirty(true);
        }
      }
    }
    // Ctrl+R = Fill Right: copy left cell(s) of selection right through range
    else if (ctrl && e.key === "r" && !e.shiftKey) {
      e.preventDefault();
      const ss = useSheetStore.getState();
      const range = ss.selection.ranges[0];
      if (range) {
        const { start, end } = range;
        const topRow = Math.min(start.row, end.row);
        const botRow = Math.max(start.row, end.row);
        const leftCol = Math.min(start.col, end.col);
        const rightCol = Math.max(start.col, end.col);
        if (rightCol > leftCol) {
          for (let r = topRow; r <= botRow; r++) {
            const srcKey = `${r},${leftCol}`;
            const sheet = ss.activeSheet();
            const srcCell = sheet.cells.get(srcKey);
            const val = srcCell?.formula ? `=${srcCell.formula}` : (srcCell?.value != null ? String(srcCell.value) : '');
            for (let c = leftCol + 1; c <= rightCol; c++) {
              ss.setCellValue(r, c, val);
            }
          }
          setDirty(true);
        }
      }
    }
    // Alt+= = Auto-SUM: insert SUM formula for adjacent numeric range
    else if (e.altKey && e.key === "=") {
      e.preventDefault();
      const ss = useSheetStore.getState();
      const { row, col } = ss.selection.active;
      const sheet = ss.activeSheet();
      // Look upward for contiguous numeric cells
      let startRow = row - 1;
      while (startRow >= 0) {
        const cell = sheet.cells.get(`${startRow},${col}`);
        if (!cell || cell.value === null || cell.value === undefined || cell.value === '') break;
        if (typeof cell.value !== 'number' && isNaN(Number(cell.value))) break;
        startRow--;
      }
      startRow++;
      if (startRow < row) {
        const colLetter = String.fromCharCode(65 + col);
        const formula = `=SUM(${colLetter}${startRow + 1}:${colLetter}${row})`;
        ss.setCellValue(row, col, formula);
        setDirty(true);
      }
    }
    else if (e.key === "F1") { e.preventDefault(); toggleHelp(); }
    else if (e.key === "Escape") {
      const state = useAppStore.getState();
      if (state.showHelp) toggleHelp();
      else if (state.showSettings) toggleSettings();
      else if (state.showFindReplace) toggleFindReplace();
      else if (state.showChartEditor) toggleChartEditor();
      else if (state.showCFEditor) toggleCFEditor();
      else if (state.showValidationEditor) toggleValidationEditor();
      else if (state.showDataImportWizard) toggleDataImportWizard();
      else if (state.showPivotDialog) togglePivotDialog();
      else if (state.showGoalSeek) toggleGoalSeek();
      else if (state.showScenarioManager) toggleScenarioManager();
      else if (state.showGoTo) toggleGoTo();
      else if (state.showFunctionBrowser) toggleFunctionBrowser();
      else if (state.showImportURL) toggleImportURL();
      else if (state.showProtectSheet) toggleProtectSheet();
      else if (state.showMacroDialog) toggleMacroDialog();
      else if (state.showNamedRanges) toggleNamedRanges();
      else if (state.showPageSetup) togglePageSetup();
      else if (state.showSortDialog) toggleSortDialog();
      else if (state.showAIAnalysis) toggleAIAnalysis();
      else if (state.showSensitivityTable) toggleSensitivityTable();
      else if (state.showVersionHistory) toggleVersionHistory();
      else if (state.showSparklineGenerator) toggleSparklineGenerator();
      else if (state.showSolver) { useAppStore.getState().toggleSolver(); }
      else if (state.showFormulaExplainer) { useAppStore.getState().toggleFormulaExplainer(); }
    }
  }, [newFile, openFile, saveFile, saveFileAs, undo, redo, applyStyle, toggleFindReplace, toggleGoTo, togglePageSetup, toggleSettings, toggleHelp, setDirty, toggleChartEditor, toggleCFEditor, toggleValidationEditor, toggleDataImportWizard, togglePivotDialog, toggleGoalSeek, toggleScenarioManager, toggleFunctionBrowser, toggleImportURL, toggleProtectSheet, toggleMacroDialog, toggleNamedRanges, toggleSortDialog, toggleAIAnalysis, toggleSensitivityTable, toggleVersionHistory, toggleSparklineGenerator, toggleFormulaExplainer]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Listen for comment open events from SheetGrid triangle click
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { row: number; col: number };
      const ss = useSheetStore.getState();
      const existing = ss.activeSheet().cells.get(`${detail.row},${detail.col}`)?.comment ?? "";
      setCommentDialog({ row: detail.row, col: detail.col, existing });
    };
    window.addEventListener("fs-open-comment", handler);
    return () => window.removeEventListener("fs-open-comment", handler);
  }, []);

  // Context menu
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const ss = useSheetStore.getState();
    const { row, col } = ss.selection.active;
    const hasComment = !!ss.activeSheet().cells.get(`${row},${col}`)?.comment;

    const commentItems: ContextMenuItem[] = hasComment
      ? [
          { label: "Edit Comment", action: "add-comment" },
          { label: "Delete Comment", action: "delete-comment" },
        ]
      : [
          { label: "Add Comment", action: "add-comment" },
        ];

    const items: ContextMenuItem[] = [
      { label: "Cut", action: "cut", shortcut: "Ctrl+X" },
      { label: "Copy", action: "copy", shortcut: "Ctrl+C" },
      { label: "Paste", action: "paste", shortcut: "Ctrl+V" },
      { label: "", action: "", divider: true },
      { label: "Insert Row Above", action: "insert-row" },
      { label: "Insert Column Left", action: "insert-col" },
      { label: "", action: "", divider: true },
      { label: "Delete Row", action: "delete-row" },
      { label: "Delete Column", action: "delete-col" },
      { label: "", action: "", divider: true },
      { label: "Sort A-Z", action: "sort-asc" },
      { label: "Sort Z-A", action: "sort-desc" },
      { label: "", action: "", divider: true },
      { label: "Clear Format", action: "clear-format" },
      { label: "", action: "", divider: true },
      { label: "Insert Chart...", action: "insert-chart" },
      { label: "", action: "", divider: true },
      ...commentItems,
      { label: "", action: "", divider: true },
      { label: "Paste Transposed", action: "paste-transposed" },
      { label: "Paste Values Only", action: "paste-values" },
      { label: "Paste Format Only", action: "paste-format" },
      { label: "Text to Columns...", action: "text-to-columns" },
      { label: "", action: "", divider: true },
      { label: "Merge Cells", action: "merge-cells" },
      { label: "Unmerge Cells", action: "unmerge-cells" },
      { label: "Add Hyperlink...", action: "add-hyperlink" },
      { label: "Insert Image...", action: "insert-image" },
      { label: "", action: "", divider: true },
      { label: "Hide Row", action: "hide-row" },
      { label: "Unhide Row", action: "unhide-row" },
      { label: "Hide Column", action: "hide-col" },
      { label: "Unhide Column", action: "unhide-col" },
      { label: "", action: "", divider: true },
      { label: "Freeze Rows/Cols Here", action: "freeze-here" },
      { label: "Unfreeze", action: "unfreeze" },
      { label: "", action: "", divider: true },
      { label: "Define Name...", action: "define-name" },
    ];
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  }, []);

  const handleContextAction = useCallback((action: string) => {
    const ss = useSheetStore.getState();
    const { row, col } = ss.selection.active;
    switch (action) {
      case "cut": ss.cut(); setDirty(true); break;
      case "copy": ss.copy(); break;
      case "paste": ss.paste(); setDirty(true); break;
      case "insert-row": ss.insertRows(row, 1); setDirty(true); break;
      case "insert-col": ss.insertCols(col, 1); setDirty(true); break;
      case "delete-row": ss.deleteRows(row, 1); setDirty(true); break;
      case "delete-col": ss.deleteCols(col, 1); setDirty(true); break;
      case "sort-asc": ss.sortColumn(col, true); setDirty(true); break;
      case "sort-desc": ss.sortColumn(col, false); setDirty(true); break;
      case "clear-format": ss.clearFormat(); setDirty(true); break;
      case "insert-chart": toggleChartEditor(); break;
      case "add-comment": {
        const existing = ss.activeSheet().cells.get(`${row},${col}`)?.comment ?? "";
        setCommentDialog({ row, col, existing });
        break;
      }
      case "delete-comment": {
        ss.removeCellComment(row, col);
        setDirty(true);
        break;
      }
      case "paste-transposed": ss.pasteTransposed(); setDirty(true); break;
      case "paste-values": ss.pasteValuesOnly(); setDirty(true); break;
      case "paste-format": ss.pasteFormatOnly(); setDirty(true); break;
      case "text-to-columns": {
        setPromptDialog({
          title: "Text to Columns",
          label: "Delimiter (comma, semicolon, tab, space, or custom):",
          defaultValue: ",",
          onSubmit: (delim) => {
            const d = delim.trim().toLowerCase() === "tab" ? "\t" : delim.trim().toLowerCase() === "space" ? " " : (delim || ",");
            ss.textToColumns(d);
            setDirty(true);
          },
        });
        break;
      }
      case "merge-cells": ss.mergeCells(); setDirty(true); break;
      case "unmerge-cells": ss.unmergeCells(); setDirty(true); break;
      case "add-hyperlink": {
        const existingLink = ss.activeSheet().cells.get(`${row},${col}`)?.hyperlink ?? "";
        setPromptDialog({
          title: "Hyperlink",
          label: "Enter URL:",
          defaultValue: existingLink,
          onSubmit: (url) => {
            if (url) { ss.setCellHyperlink(row, col, url); } else { ss.removeCellHyperlink(row, col); }
            setDirty(true);
          },
        });
        break;
      }
      case "insert-image": {
        const existingImgUrl = ss.activeSheet().cells.get(`${row},${col}`)?.imageUrl ?? "";
        setPromptDialog({
          title: "Insert Image",
          label: "Paste an image as a data: URI (web addresses are not loaded):",
          defaultValue: existingImgUrl,
          onSubmit: (imgUrl) => {
            if (!imgUrl) { ss.removeCellImage(row, col); setDirty(true); return; }
            const safeImg = safeImageSrc(imgUrl);
            if (!safeImg) {
              // Reopen after this dialog has closed.
              setTimeout(() => setPromptDialog({
                title: "Image not inserted",
                label: "Only embedded images (data:image/png, jpeg, gif, webp, bmp or avif) can be placed in a cell. Paste a data: URI:",
                defaultValue: "",
                onSubmit: (retry) => {
                  const ok = safeImageSrc(retry);
                  if (ok) { ss.setCellImage(row, col, ok); setDirty(true); }
                },
              }), 0);
              return;
            }
            ss.setCellImage(row, col, safeImg);
            setDirty(true);
          },
        });
        break;
      }
      case "hide-row": ss.hideRows([row]); break;
      case "unhide-row": {
        // Unhide rows adjacent to current selection
        const adjacentRows: number[] = [];
        if (row > 0) adjacentRows.push(row - 1);
        adjacentRows.push(row);
        if (row < 999999) adjacentRows.push(row + 1);
        ss.unhideRows(adjacentRows);
        break;
      }
      case "hide-col": ss.hideCols([col]); break;
      case "unhide-col": {
        const adjacentCols: number[] = [];
        if (col > 0) adjacentCols.push(col - 1);
        adjacentCols.push(col);
        if (col < 701) adjacentCols.push(col + 1);
        ss.unhideCols(adjacentCols);
        break;
      }
      case "freeze-here": {
        ss.setFrozenRows(row);
        ss.setFrozenCols(col);
        break;
      }
      case "unfreeze": {
        ss.setFrozenRows(0);
        ss.setFrozenCols(0);
        break;
      }
      case "define-name": {
        const colLetter = String.fromCharCode(65 + (col % 26));
        const defaultName = `Range_${colLetter}${row + 1}`;
        setPromptDialog({
          title: "Define Name",
          label: "Enter a name for this range:",
          defaultValue: defaultName,
          onSubmit: (name) => {
            if (name.trim()) {
              const rangeSel = ss.selection.ranges[0] ?? {
                start: { row, col },
                end: { row, col },
              };
              ss.defineNamedRange(name.trim(), rangeSel);
              setDirty(true);
            }
          },
        });
        break;
      }
    }
  }, [setDirty, toggleChartEditor]);

  if (!initialized) {
    return (
        <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--fs-bg)" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <div style={{ width: 48, height: 48, borderRadius: 8, background: "var(--fs-accent)", opacity: 0.5 }} />
            <span style={{ fontSize: 13, color: "var(--fs-text-muted)" }}>Loading...</span>
          </div>
        </div>
    );
  }

  if (showWelcome) {
    return (
      <Welcome
        recentFiles={recentFiles}
        onOpenRecent={(path) => {
          try { localStorage.setItem("fluxsheets-onboarded", "1"); } catch { /* non-persistent context */ }
          setShowWelcome(false);
          void openRecentFile(path);
        }}
        onStart={(kind) => {
          try { localStorage.setItem("fluxsheets-onboarded", "1"); } catch { /* non-persistent context */ }
          setShowWelcome(false);
          if (kind === "import") void openFile();
          else if (kind === "docs") toggleFunctionBrowser();
          else newFile();
        }}
      />
    );
  }

  return (
    <ErrorBoundary name="FluxSheets">
    <Suspense fallback={<div aria-live="polite" style={{ position: "fixed", inset: 0, pointerEvents: "none" }} />}>
    <div
      style={{ height: "100%", display: "flex", flexDirection: "column", background: "var(--fs-bg)" }}
      onContextMenu={handleContextMenu}
    >
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-accent focus:text-white focus:px-4 focus:py-2 focus:rounded">Skip to main content</a>
      <TitleBar />
      <FileNoticeBar />
      <nav role="navigation" aria-label="Toolbar"><Toolbar /></nav>
      <FormatToolbar />
      <FormulaBar />
      {/* Sits directly above the grid so the warning and the cells it refers to
          are visible together; renders nothing unless the open workbook actually
          requested a blocked capability. */}
      <ExternalContentBanner />
      <main id="main-content" role="main" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "row" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <Grid />
        </div>
        {showCommentPanel && (
          <CommentThreadPanel onClose={toggleCommentPanel} />
        )}
        {showCellLens && <CellLens />}
      {showSolver && <SolverTool onClose={toggleSolver} />}
      {showFormulaExplainer && <FormulaExplainerDialog onClose={toggleFormulaExplainer} />}
      </main>
      <SheetTabs />
      <StatusBar />

      {showFindReplace && <FindReplace />}
      {showSettings && <Settings />}
      {showHelp && <Help />}
      {showChartEditor && <ChartEditor onClose={toggleChartEditor} />}
      {showCFEditor && <ConditionalFormatEditor onClose={toggleCFEditor} />}
      {showValidationEditor && <DataValidationEditor onClose={toggleValidationEditor} />}
      {showDataImportWizard && (
        <DataImportWizard
          onCancel={toggleDataImportWizard}
          onComplete={(dataset) => {
            // APPEND, never loadSheets(). loadSheets replaces the WHOLE workbook:
            // finishing the wizard used to destroy every other sheet, the styles,
            // pivots, slicers, scenarios, import queries and the undo history,
            // with no prompt and no undo — for an action whose only stated effect
            // is "import this dataset". Same append semantics as CSV/URL import.
            useSheetStore.getState().addImportedSheet(datasetToSheet(dataset));
            useAppStore.getState().setDirty(true);
            toggleDataImportWizard();
          }}
        />
      )}
      {showPivotDialog && (() => {
        const sheet = useSheetStore.getState().activeSheet();
        const availableFields: string[] = [];
        const fieldValuesMap: Record<string, string[]> = {};
        const maxCols = 26;
        for (let c = 0; c < maxCols; c++) {
          const cell = sheet.cells.get(`0,${c}`);
          if (cell?.value) {
            const fieldName = String(cell.value);
            availableFields.push(fieldName);
            const values = new Set<string>();
            for (let r = 1; r <= 500; r++) {
              const rowCell = sheet.cells.get(`${r},${c}`);
              const rawValue = rowCell?.formula ? rowCell.computedValue : rowCell?.value;
              if (rawValue !== null && rawValue !== undefined && rawValue !== "") {
                values.add(String(rawValue));
              }
            }
            fieldValuesMap[fieldName] = Array.from(values).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
          } else {
            break;
          }
        }

        return <PivotTableDialog
          isOpen={true}
          onClose={togglePivotDialog}
          availableFields={availableFields.length > 0 ? availableFields : ['Column A', 'Column B', 'Column C']}
          fieldValuesMap={fieldValuesMap}
          onApply={(config) => {
            const sheet = useSheetStore.getState().activeSheet();
            let maxRow = 0;
            let maxCol = 0;
            for (const [key] of sheet.cells) {
              const [r, c] = key.split(',').map(Number);
              if (r > maxRow) maxRow = r;
              if (c > maxCol) maxCol = c;
            }

            const pivotId = `pivot_${Date.now()}`;
            const pivotSheetId = `sheet_${Date.now()}`;
            const pivotSheetName = `Pivot_${sheet.name}`;

            const fullConfig = {
              id: pivotId,
              sourceRange: {
                sheet: sheet.name,
                startRow: 0,
                startCol: 0,
                endRow: maxRow,
                endCol: maxCol,
              },
              rows: config.rows,
              columns: config.columns,
              values: config.values,
              filters: config.filters,
              targetSheetId: pivotSheetId,
              layoutMode: config.layoutMode,
              calculatedValues: config.calculatedValues,
              calculatedItems: config.calculatedItems,
              showGrandTotal: config.showGrandTotal,
              showSubtotals: config.showSubtotals,
            };

            const data = extractDataFromCells(sheet.cells, 0, 0, maxRow, maxCol);
            const result = buildPivotTable(data, fullConfig);

            const pivotSheet = createSheet(pivotSheetId, pivotSheetName);

            // Populate headers
            for (let c = 0; c < result.headers.length; c++) {
              pivotSheet.cells.set(`0,${c}`, { value: result.headers[c] });
            }

            // Populate data rows
            for (let r = 0; r < result.rows.length; r++) {
              for (let c = 0; c < result.rows[r].length; c++) {
                const val = result.rows[r][c];
                if (val !== null && val !== undefined && val !== "") {
                  pivotSheet.cells.set(`${r + 1},${c}`, { value: val });
                }
              }
            }

            // Populate totals row
            if ((config.showGrandTotal ?? true) && result.totals.length > 0) {
              const totalsRow = result.rows.length + 1;
              for (let c = 0; c < result.totals.length; c++) {
                const val = result.totals[c];
                if (val !== null && val !== undefined && val !== "") {
                  pivotSheet.cells.set(`${totalsRow},${c}`, { value: val });
                }
              }
            }

            useSheetStore.getState().addPivotSheet(pivotSheet, fullConfig);
            togglePivotDialog();
          }}
        />;
      })()}
      {showGoalSeek && <GoalSeekDialog onClose={toggleGoalSeek} />}
      {showSortDialog && <SortDialog onClose={toggleSortDialog} />}
      {showAIAnalysis && <AIDataAnalysisDialog onClose={toggleAIAnalysis} />}
      {showSensitivityTable && <SensitivityTableDialog onClose={toggleSensitivityTable} />}
      {showVersionHistory && <VersionHistoryDialog onClose={toggleVersionHistory} />}
      {showUndoHistory && <UndoHistoryPanel onClose={toggleUndoHistory} />}
      {showGroupingPanel && <GroupingPanel onClose={toggleGroupingPanel} />}
      {showSparklineGenerator && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}
          onClick={e => { if (e.target === e.currentTarget) toggleSparklineGenerator(); }}
        >
          <div style={{ background: "var(--fs-surface)", border: "1px solid var(--fs-border)", borderRadius: 8, boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
            <SparklineGenerator onInsert={(config) => {
              const ss = useSheetStore.getState();
              const { row, col } = ss.selection.active;
              const formula = `=SPARKLINE(${config.range}, "${config.type}", "${config.color}")`;
              ss.setCellValue(row, col, formula);
              useAppStore.getState().setDirty(true);
              toggleSparklineGenerator();
            }} />
          </div>
        </div>
      )}
      {showScenarioManager && <ScenarioManagerDialog onClose={toggleScenarioManager} />}
      {showGoTo && <GoToDialog onClose={toggleGoTo} />}
      {showFunctionBrowser && (
        <FunctionBrowser
          onClose={toggleFunctionBrowser}
          onInsert={(formula) => {
            const ss = useSheetStore.getState();
            const { row, col } = ss.selection.active;
            ss.setCellValue(row, col, formula);
            ss.startEditing(formula);
          }}
        />
      )}
      {showImportURL && <ImportURLDialog onClose={toggleImportURL} />}
      {showProtectSheet && <ProtectSheetDialog onClose={toggleProtectSheet} />}
      {showAIFormula && <AIFormulaDialog />}
      {showMacroDialog && <MacroDialog onClose={toggleMacroDialog} />}
      {showNamedRanges && <NamedRangesDialog onClose={toggleNamedRanges} />}
      {showPageSetup && <PrintDialog onClose={togglePageSetup} />}
      {showWelcomeScreen && <WelcomeScreen />}
      {showRecoveryDialog && <RecoveryDialog />}
      {commentDialog && (
        <CommentDialog
          row={commentDialog.row}
          col={commentDialog.col}
          existing={commentDialog.existing}
          onSave={(text) => { useSheetStore.getState().setCellComment(commentDialog.row, commentDialog.col, text); setDirty(true); }}
          onDelete={() => { useSheetStore.getState().removeCellComment(commentDialog.row, commentDialog.col); setDirty(true); }}
          onClose={() => setCommentDialog(null)}
        />
      )}
      {promptDialog && <PromptDialog {...promptDialog} onClose={() => setPromptDialog(null)} />}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onAction={handleContextAction}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
    </Suspense>
    </ErrorBoundary>
  );
}
