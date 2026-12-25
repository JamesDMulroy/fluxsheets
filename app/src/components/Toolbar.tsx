import { useState, type ComponentType } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { printSheet } from "../lib/printSheet";
import { useWorkbookHistoryState } from "../store/workbookSlice";
import type { IconProps } from "../lib/icons";
import {
  FileText, Save, Upload, Download, Printer, Filter, Search, Settings as SettingsIcon,
  BarChart3, Table2, Lock, History, Target, Combine, MessageSquare, Play, Grid3x3,
  Sparkles, Wand2, Calculator, RotateCcw, ChevronDown, LayoutGrid,
} from "../lib/icons";
import { colToLetter } from "../lib/cellUtils";

type IconType = ComponentType<IconProps>;

export const getSpreadsheetColumnLabel = colToLetter;

interface Ctl {
  label: string;
  icon?: IconType;
  onClick: () => void;
  locked?: boolean;
  active?: boolean;
  title?: string;
  testId?: string;
}
interface Group {
  label: string;
  controls: Ctl[];
}
interface TabDef {
  id: string;
  label: string;
  groups: Group[];
}

export function Toolbar() {
  const { undo, redo, canUndo, canRedo } = useWorkbookHistoryState();
  const [activeTab, setActiveTab] = useState("data");

  const app = () => useAppStore.getState();
  const sheetState = () => useSheetStore.getState();

  const aiEnabled = useAppStore(s => s.settings.surfaces?.aiAssistant ?? false);
  const theme = useAppStore(s => s.settings.theme);
  const gridLines = useAppStore(s => s.settings.gridLines);
  const showCellLens = useAppStore(s => s.showCellLens);
  const toggleTheme = useAppStore(s => s.toggleTheme);
  const toggleCellLens = useAppStore(s => s.toggleCellLens);

  const doPrint = () => {
    const s = sheetState();
    const sheet = s.activeSheet();
    printSheet(sheet, s.styles, sheet.name);
  };

  const doFreeze = () => {
    const s = sheetState();
    const sheet = s.activeSheet();
    if (sheet.frozenRows > 0 || sheet.frozenCols > 0) {
      s.setFrozenRows(0); s.setFrozenCols(0);
    } else {
      const { row, col } = s.selection.active;
      s.setFrozenRows(row); s.setFrozenCols(col);
    }
  };

  const doSlicer = () => {
    const s = sheetState();
    const col = s.selection.active.col;
    const sheet = s.activeSheet();
    const headerCell = sheet.cells.get(`0,${col}`);
    const headerVal = headerCell?.value;
    const label = headerVal != null && headerVal !== ""
      ? String(headerVal)
      : `Column ${getSpreadsheetColumnLabel(col)}`;
    const existingCount = s.slicers.filter((sl) => sl.sourceSheetId === sheet.id).length;
    const id = `slicer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    s.addSlicer({
      id, sourceColumn: col, sourceSheetId: sheet.id, label,
      selectedValues: [], allValues: [],
      x: 40 + existingCount * 30, y: 40 + existingCount * 30,
      width: 220, height: 300, multiSelect: true, sortOrder: "asc", accentColor: "#16a06d",
    });
    s.refreshSlicerValues(id);
  };

  const tabs: TabDef[] = [
    {
      id: "file", label: "File",
      groups: [
        { label: "Workbook", controls: [
          { label: "New", icon: FileText, onClick: () => app().newFile(), title: "New (Ctrl+N)" },
          { label: "Sample", icon: Sparkles, onClick: () => app().openSampleWorkbook(), title: "Open the =AI() demo workbook (pre-computed sample results, no API key needed)", testId: "menu-open-sample" },
          { label: "Open", icon: Upload, onClick: () => app().openFile(), title: "Open (Ctrl+O)" },
          { label: "Save", icon: Save, onClick: () => app().saveFile(), title: "Save (Ctrl+S)" },
          { label: "Save As", icon: Save, onClick: () => app().saveFileAs(), title: "Save As (Ctrl+Shift+S)" },
        ]},
        { label: "Output", controls: [
          { label: "Print", icon: Printer, onClick: doPrint, title: "Print (Ctrl+P)" },
          { label: "Page Setup", icon: LayoutGrid, onClick: () => app().togglePageSetup() },
        ]},
      ],
    },
    {
      id: "data", label: "Data",
      groups: [
        { label: "Import", controls: [
          { label: "CSV", icon: Upload, onClick: () => app().importCSV() },
          { label: "XLSX", icon: Upload, onClick: () => app().importXLSX() },
          { label: "URL", icon: Download, onClick: () => app().toggleImportURL() },
          { label: "Power Query", icon: Combine, onClick: () => app().toggleDataImportWizard() },
        ]},
        { label: "Transform", controls: [
          { label: "Sort", icon: Filter, onClick: () => app().toggleSortDialog() },
          { label: "Validation", icon: Lock, onClick: () => app().toggleValidationEditor() },
          { label: "Cond. Format", icon: Sparkles, onClick: () => app().toggleCFEditor() },
          { label: "Named Ranges", icon: Target, onClick: () => app().toggleNamedRanges() },
        ]},
        { label: "Export", controls: [
          { label: "CSV", icon: Download, onClick: () => app().exportCSV() },
          { label: "XLSX", icon: Download, onClick: () => app().exportXLSX() },
          { label: "PDF", icon: Download, onClick: () => void app().exportPDF() },
        ]},
      ],
    },
    {
      id: "formula", label: "Formula",
      groups: [
        { label: "Calculate", controls: [
          { label: "Functions", icon: Calculator, onClick: () => app().toggleFunctionBrowser() },
          { label: "Formula Help", icon: Search, onClick: () => app().toggleFormulaExplainer() },
          { label: "Goal Seek", icon: Target, onClick: () => app().toggleGoalSeek() },
          { label: "Sensitivity", icon: BarChart3, onClick: () => app().toggleSensitivityTable() },
        ]},
        { label: "Model", controls: [
          { label: "Solver", icon: Calculator, title: "Constrained optimization", testId: "menu-solver", onClick: () => app().toggleSolver() },
          { label: "Scenarios", icon: LayoutGrid, onClick: () => app().toggleScenarioManager() },
          ...(aiEnabled ? [{ label: "AI Formula", icon: Wand2, onClick: () => app().toggleAIFormula() } as Ctl] : []),
        ]},
      ],
    },
    {
      id: "table", label: "Table",
      groups: [
        { label: "Summarize", controls: [
          { label: "Pivot Table", icon: Table2, onClick: () => app().togglePivotDialog() },
          { label: "Chart", icon: BarChart3, onClick: () => app().toggleChartEditor() },
          { label: "Slicer", icon: Filter, onClick: doSlicer },
        ]},
        { label: "Visualize", controls: [
          { label: "Sparklines", icon: BarChart3, onClick: () => app().toggleSparklineGenerator() },
          { label: "Grouping", icon: LayoutGrid, onClick: () => app().toggleGroupingPanel() },
        ]},
      ],
    },
    {
      id: "audit", label: "Audit",
      groups: [
        { label: "Inspect", controls: [
          { label: "Cell Lens", icon: Combine, active: showCellLens, onClick: toggleCellLens, title: "Toggle Cell Lens + dependency trace" },
          { label: "Comments", icon: MessageSquare, onClick: () => app().toggleCommentPanel() },
        ]},
        { label: "Protect", controls: [
          { label: "Protect Sheet", icon: Lock, onClick: () => app().toggleProtectSheet() },
          { label: "Versions", icon: History, onClick: () => app().toggleVersionHistory() },
          { label: "Undo History", icon: RotateCcw, onClick: () => app().toggleUndoHistory() },
        ]},
      ],
    },
    {
      id: "view", label: "View",
      groups: [
        { label: "Window", controls: [
          { label: "Freeze Panes", icon: Grid3x3, onClick: doFreeze },
          { label: theme === "dark" ? "Light Theme" : "Dark Theme", icon: Sparkles, onClick: toggleTheme },
        ]},
        { label: "Grid", controls: [
          { label: "Gridlines", icon: Grid3x3, active: gridLines, onClick: () => app().updateSettings({ gridLines: !app().settings.gridLines }) },
        ]},
      ],
    },
    {
      id: "automate", label: "Automate",
      groups: [
        { label: "Macro", controls: [
          { label: "Macros", icon: Play, onClick: () => app().toggleMacroDialog() },
        ]},
      ],
    },
  ];

  const current = tabs.find(t => t.id === activeTab) ?? tabs[0];

  return (
    <div style={{ background: "var(--fs-bg-secondary)", flexShrink: 0, borderBottom: "1px solid var(--fs-border)" }}>
      {/* ── Command tabs row ─────────────────────────────── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: 36,
          padding: "0 8px",
          gap: 2,
          borderBottom: "1px solid var(--fs-border)",
        }}
      >
        {/* Instrument marker — frames the tab strip as the FluxSheets command deck */}
        <div style={{ display: "flex", alignItems: "center", gap: 7, paddingRight: 8, flexShrink: 0 }}>
          <span style={{ width: 3, height: 16, borderRadius: 2, background: "var(--fs-accent)", opacity: 0.9, flexShrink: 0 }} />
          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.24em", textTransform: "uppercase", color: "var(--fs-text-muted)", fontFamily: "Consolas, 'SF Mono', monospace" }}>
            Deck
          </span>
        </div>
        <div style={{ width: 1, height: 18, background: "var(--fs-border)", margin: "0 6px", flexShrink: 0 }} />

        {/* Quick history cluster */}
        <QuickBtn icon={RotateCcw} title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo} />
        <QuickBtn icon={RotateCcw} title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redo} flip />
        <div style={{ width: 1, height: 18, background: "var(--fs-border)", margin: "0 6px", flexShrink: 0 }} />

        {/* Tabs — tight, uppercase instrument sections with a jade active rail. The Audit
            tab is the inspection hub, so it carries a live jade indicator when the Cell Lens
            is on, signalling the deck's inspection mode is engaged. */}
        <div style={{ display: "flex", alignItems: "center", gap: 1, flex: 1, overflowX: "auto" }}>
          {tabs.map(t => {
            const isActive = t.id === activeTab;
            const isAudit = t.id === "audit";
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                style={{
                  height: 28,
                  padding: "0 12px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  border: "none",
                  borderRadius: 4,
                  background: isActive ? "rgba(22,160,109,0.09)" : "transparent",
                  color: isActive ? "var(--fs-accent-on-tint)" : "var(--fs-text-secondary)",
                  cursor: "pointer",
                  fontSize: 10.5,
                  fontWeight: isActive ? 700 : 600,
                  letterSpacing: "0.11em",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                  position: "relative",
                  flexShrink: 0,
                }}
                onMouseEnter={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)"; }}
                onMouseLeave={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = "transparent"; }}
              >
                {isAudit && (
                  <span
                    title={showCellLens ? "Inspection mode live" : "Inspection hub"}
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      flexShrink: 0,
                      background: showCellLens ? "var(--fs-accent)" : "transparent",
                      border: showCellLens ? "none" : "1px solid var(--fs-text-muted)",
                      boxShadow: showCellLens ? "0 0 5px rgba(22,160,109,0.8)" : "none",
                    }}
                  />
                )}
                {t.label}
                {isActive && (
                  <span style={{ position: "absolute", left: 6, right: 6, bottom: -1, height: 2, background: "var(--fs-accent)", borderRadius: 1, boxShadow: "0 0 6px rgba(22,160,109,0.5)" }} />
                )}
              </button>
            );
          })}
        </div>

        {/* Utility cluster */}
        <div style={{ width: 1, height: 18, background: "var(--fs-border)", margin: "0 6px", flexShrink: 0 }} />
        <QuickBtn icon={Search} title="Find & Replace (Ctrl+F)" onClick={() => app().toggleFindReplace()} />
        <QuickBtn icon={SettingsIcon} title="Settings (Ctrl+,)" onClick={() => app().toggleSettings()} />
        <QuickBtn icon={ChevronDown} title="Help (F1)" onClick={() => app().toggleHelp()} rotate />
      </div>

      {/* ── Active tray ──────────────────────────────────── */}
      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          minHeight: 44,
          padding: "0 8px",
          gap: 0,
          overflowX: "auto",
        }}
      >
        {current.groups.map((g, gi) => (
          <div key={g.label} style={{ display: "flex", alignItems: "stretch" }}>
            {gi > 0 && <div style={{ width: 1, background: "var(--fs-border)", margin: "6px 8px", alignSelf: "stretch", flexShrink: 0 }} />}
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "4px 0", gap: 2 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                {g.controls.map(c => <TrayBtn key={c.label} ctl={c} />)}
              </div>
              <div style={{ fontSize: 8.5, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--fs-text-muted)", paddingLeft: 2, fontWeight: 600 }}>
                {g.label}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickBtn({ icon: Icon, title, onClick, disabled, flip, rotate }: {
  icon: IconType; title: string; onClick: () => void; disabled?: boolean; flip?: boolean; rotate?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      style={{
        width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center",
        border: "none", borderRadius: 4, background: "transparent",
        color: disabled ? "var(--fs-text-muted)" : "var(--fs-text-secondary)",
        cursor: disabled ? "default" : "pointer", flexShrink: 0,
        opacity: disabled ? 0.5 : 1,
      }}
      onMouseEnter={e => { if (!disabled) (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)"; }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
    >
      <Icon size={15} style={{ transform: flip ? "scaleX(-1)" : rotate ? "none" : undefined }} />
    </button>
  );
}

function TrayBtn({ ctl }: { ctl: Ctl }) {
  const { label, icon: Icon, onClick, locked, active, title, testId } = ctl;
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      title={title ?? label}
      style={{
        height: 28,
        padding: "0 9px",
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        border: active ? "1px solid var(--fs-accent)" : "1px solid transparent",
        borderRadius: 4,
        background: active ? "rgba(22,160,109,0.10)" : "var(--fs-bg-tertiary)",
        color: active ? "var(--fs-accent)" : "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 11.5,
        fontWeight: 500,
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.borderColor = "var(--fs-accent)";
        if (!active) el.style.color = "var(--fs-text)";
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.borderColor = active ? "var(--fs-accent)" : "transparent";
        if (!active) el.style.color = "var(--fs-text-secondary)";
      }}
    >
      {Icon && <Icon size={14} style={{ flexShrink: 0, opacity: 0.9 }} />}
      {label}
    </button>
  );
}
