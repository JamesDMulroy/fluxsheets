import { useRef, useEffect, useState, useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { getValidationRule, getListItems } from "../lib/dataValidation";
import { DataValidationDropdown } from "./DataValidationDropdown";
import { FORMULA_LIST } from "../lib/formulaList";
import { toA1 } from "../lib/cellUtils";
import { loadAIConfig, isAIConfigured } from "../lib/aiFormula";
import { AIFormulaRow } from "./AIFormulaRow";

// Shared single source of truth for autocomplete function names (see FormulaBar).
const FUNCTION_NAMES = FORMULA_LIST.map(f => f.name);

export function shouldShowValidationDropdown(listItems: string[] | null): boolean {
  return !!listItems && listItems.length > 0;
}

interface CellEditorProps {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function CellEditor({ row, col, x, y, width, height }: CellEditorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editValue = useSheetStore(s => s.editValue);
  const setEditValue = useSheetStore(s => s.setEditValue);
  const commitEdit = useSheetStore(s => s.commitEdit);
  const cancelEdit = useSheetStore(s => s.cancelEdit);
  const moveActive = useSheetStore(s => s.moveActive);
  const lastValidationWarning = useSheetStore(s => s.lastValidationWarning);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showAC, setShowAC] = useState(false);
  const sheet = useSheetStore(s => s.activeSheet());
  const rule = getValidationRule(sheet, row, col);
  const listItems = rule && rule.type === "list" && rule.showDropdown ? getListItems(rule) : null;
  const [showDropdown, setShowDropdown] = useState<boolean>(false);
  useEffect(() => { setShowDropdown(shouldShowValidationDropdown(listItems)); }, [row, col, listItems?.join("\u0000")]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Extract the token being typed after = or after (
  const currentToken = useMemo(() => {
    if (!editValue.startsWith("=")) return "";
    // Find the last token (after =, (, +, -, *, /, ,)
    const m = editValue.match(/[=+\-*/,(]([A-Za-z]+)$/);
    return m ? m[1].toUpperCase() : "";
  }, [editValue]);

  const suggestions = useMemo(() => {
    if (!currentToken || currentToken.length < 1) return [];
    return FUNCTION_NAMES.filter(fn => fn.startsWith(currentToken)).slice(0, 8);
  }, [currentToken]);

  // Optional inline AI row — only when AI surface is on AND a provider is configured.
  const aiEnabled = useAppStore(s => s.settings.surfaces?.aiAssistant ?? false);
  const aiConfigured = useMemo(() => aiEnabled && isAIConfigured(loadAIConfig()), [aiEnabled]);
  const aiActivateRef = useRef<(() => void) | null>(null);
  const showAI = aiConfigured && editValue.startsWith("=");
  const aiRowIndex = showAI ? suggestions.length : -1;
  const navCount = suggestions.length + (showAI ? 1 : 0);

  const cellRef = toA1(row, col);
  const aiNeighbors = useMemo(() => {
    if (!showAI) return [] as string[];
    const out: string[] = [];
    for (const [dr, dc] of [[-1, 0], [0, -1], [-2, 0], [0, -2]] as const) {
      const r = row + dr, c = col + dc;
      if (r < 0 || c < 0) continue;
      const cell = sheet.cells.get(`${r},${c}`);
      const v = cell?.computedValue ?? cell?.value;
      if (v !== undefined && v !== null && v !== "") out.push(`${toA1(r, c)}=${String(v)}`);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAI, row, col, sheet]);

  useEffect(() => {
    setShowAC((suggestions.length > 0 || showAI) && (currentToken.length >= 1 || (showAI && editValue.startsWith("="))));
    setSelectedIdx(0);
  }, [suggestions, currentToken, showAI, editValue]);

  const acceptSuggestion = (fn: string) => {
    // Replace the partial token with full function name + (
    const tokenLen = currentToken.length;
    const newVal = editValue.slice(0, editValue.length - tokenLen) + fn + "(";
    setEditValue(newVal);
    setShowAC(false);
    inputRef.current?.focus();
  };

  // AI returns a full "=..." formula → replace the whole editor value.
  const insertFullFormula = (formula: string) => {
    setEditValue(formula);
    setShowAC(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showAC && navCount > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx(i => Math.min(i + 1, navCount - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx(i => Math.max(i - 1, 0));
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        if (selectedIdx === aiRowIndex) {
          aiActivateRef.current?.();
        } else if (suggestions[selectedIdx]) {
          acceptSuggestion(suggestions[selectedIdx]);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setShowAC(false);
        return;
      }
    }

    if (e.key === "Enter") {
      e.preventDefault();
      commitEdit();
      moveActive(1, 0);
    } else if (e.key === "Tab") {
      e.preventDefault();
      commitEdit();
      moveActive(0, e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEdit();
    }
  };

  return (
    <div style={{ position: "absolute", left: x, top: y, zIndex: 10 }}>
      <input
        ref={inputRef}
        className="cell-editor"
        style={{
          width: Math.max(width, 100),
          height,
        }}
        value={editValue}
        onChange={e => setEditValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          // Delay to allow suggestion click
          setTimeout(() => {
            if (!showAC) commitEdit();
          }, 150);
        }}
      />
      {lastValidationWarning && (
        <div
          className="absolute left-0 right-0 px-2 py-1 text-xs bg-red-900/90 text-red-200 border border-red-700 rounded shadow-lg"
          style={{ top: height + 2, zIndex: 20, minWidth: width }}
        >
          {lastValidationWarning}
        </div>
      )}
      {showDropdown && listItems && (
        <DataValidationDropdown
          x={0}
          y={height}
          width={Math.max(width, 160)}
          items={listItems}
          onClose={() => setShowDropdown(false)}
          onSelect={(val) => { setEditValue(val); setShowDropdown(false); setTimeout(() => commitEdit(), 0); }}
        />
      )}
      {showAC && (suggestions.length > 0 || showAI) && (
        <div
          className="absolute left-0 w-[200px] bg-[var(--fs-bg-2)] border border-[var(--fs-border)] rounded shadow-lg overflow-hidden"
          style={{ top: height }}
        >
          {suggestions.map((fn, i) => (
            <button
              key={fn}
              className={`w-full text-left px-2 py-1 text-xs font-mono transition-colors ${
                i === selectedIdx
                  ? "bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)]"
                  : "text-[var(--fs-text)] hover:bg-[var(--fs-bg-3)]"
              }`}
              onMouseDown={(e) => {
                e.preventDefault();
                acceptSuggestion(fn);
              }}
              onMouseEnter={() => setSelectedIdx(i)}
            >
              {fn}
            </button>
          ))}
          {showAI && (
            <AIFormulaRow
              partial={editValue.slice(1)}
              cellRef={cellRef}
              neighbors={aiNeighbors}
              highlighted={selectedIdx === aiRowIndex}
              onHover={() => setSelectedIdx(aiRowIndex)}
              onInsert={insertFullFormula}
              activateRef={aiActivateRef}
            />
          )}
        </div>
      )}
    </div>
  );
}
