import { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { useWorkbookFormulaBarState, workbookActions } from "../store/workbookSlice";
import { useAppStore } from "../store/appStore";
import { useSheetStore } from "../store/sheetStore";
import { toA1 } from "../lib/cellUtils";
import { FORMULA_LIST } from "../lib/formulaList";
import { parseFormulaExpression } from "../lib/formula-engine";
import { loadAIConfig, isAIConfigured } from "../lib/aiFormula";
import { AIFormulaRow } from "./AIFormulaRow";
import { MAX_ROWS, MAX_COLS } from "../types";

const MAX_WORKSHEET_ROWS = MAX_ROWS;
const MAX_WORKSHEET_COLUMNS = MAX_COLS;

export function parseA1Ref(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  const colStr = m[1];
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || row >= MAX_WORKSHEET_ROWS) return null;
  let col = 0;
  for (let i = 0; i < colStr.length; i++) {
    col = col * 26 + (colStr.charCodeAt(i) - 64);
  }
  col -= 1;
  if (col < 0 || col >= MAX_WORKSHEET_COLUMNS) return null;
  return { row, col };
}

export function shouldInterceptAutocompleteTab(
  acIndex: number,
  aiRowIndex: number,
  aiActivate: (() => void) | null | undefined,
  hasFormulaResult: boolean,
) {
  return acIndex === aiRowIndex ? !!aiActivate : hasFormulaResult;
}

export function FormulaBar() {
  const { active, isEditing, editValue, activeCellDisplay } = useWorkbookFormulaBarState();
  const { setEditValue, startEditing, commitEdit, cancelEdit, setActive } = workbookActions;

  const [nameBoxEditing, setNameBoxEditing] = useState(false);
  const [nameBoxValue, setNameBoxValue] = useState("");

  const [acIndex, setAcIndex] = useState(0);
  const [showAc, setShowAc] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Inspection-mode readout — mirrors the on-grid Cell Lens. Reads the live dependency
  // graph for the active cell and reports the directional lineage count (↑ precedents that
  // feed in · ↓ dependents that read out), tying the formula bar to the inspection model.
  const showCellLens = useAppStore(s => s.showCellLens);
  const sheetsSig = useSheetStore(s => s.sheets);
  const lineage = useMemo(() => {
    if (!showCellLens) return null;
    const st = useSheetStore.getState();
    const cell = st.activeSheet().cells.get(`${active.row},${active.col}`);
    const prec = cell?.formula ? st.tracePrecedents(active.row, active.col).length : 0;
    const deep = st.traceDependentsDeep(active.row, active.col);
    return { prec, dep: deep.direct.length + deep.indirect.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCellLens, active.row, active.col, sheetsSig]);

  const cellRef = toA1(active.row, active.col);
  const displayValue = isEditing ? editValue : activeCellDisplay;
  const formulaStatus = useMemo(() => {
    if (!isEditing || !editValue.startsWith("=")) return "";
    try {
      parseFormulaExpression(editValue);
      return "Valid";
    } catch {
      return "Formula error";
    }
  }, [editValue, isEditing]);

  // Extract the function name being typed (after = or after last function-starting character)
  const acQuery = useMemo(() => {
    if (!isEditing || !editValue.startsWith('=')) return '';
    // Find last unmatched function start: look backwards for uppercase letters before a '('
    const afterEq = editValue.slice(1);
    // Match the last word being typed (sequence of uppercase letters at end, or after comma/paren)
    const m = afterEq.match(/[A-Z][A-Z0-9]*$/i);
    return m ? m[0].toUpperCase() : '';
  }, [isEditing, editValue]);

  const acResults = useMemo(() => {
    if (!acQuery || acQuery.length < 1) return [];
    return FORMULA_LIST.filter(f => f.name.startsWith(acQuery)).slice(0, 8);
  }, [acQuery]);

  // Optional inline AI-suggestion row: only when the AI surface is enabled AND a
  // provider is actually configured. With neither, the dropdown is byte-for-byte
  // unchanged (design freeze preserved for default users).
  const aiEnabled = useAppStore(s => s.settings.surfaces?.aiAssistant ?? false);
  const aiConfigured = useMemo(() => aiEnabled && isAIConfigured(loadAIConfig()), [aiEnabled]);
  const aiActivateRef = useRef<(() => void) | null>(null);
  // Total navigable rows = formula results + (1 AI row when available).
  const aiRowIndex = aiConfigured ? acResults.length : -1;
  const navCount = acResults.length + (aiConfigured ? 1 : 0);

  // A few adjacent cell values/headers for AI grounding (read-only).
  const aiNeighbors = useMemo(() => {
    if (!aiConfigured) return [] as string[];
    const st = useSheetStore.getState();
    const sheet = st.activeSheet();
    const out: string[] = [];
    for (const [dr, dc] of [[-1, 0], [0, -1], [-2, 0], [0, -2]] as const) {
      const r = active.row + dr, c = active.col + dc;
      if (r < 0 || c < 0) continue;
      const cell = sheet.cells.get(`${r},${c}`);
      const v = cell?.computedValue ?? cell?.value;
      if (v !== undefined && v !== null && v !== "") out.push(`${toA1(r, c)}=${String(v)}`);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiConfigured, active.row, active.col, sheetsSig]);

  useEffect(() => {
    setShowAc((acResults.length > 0 || aiConfigured) && acQuery.length >= 1);
    setAcIndex(0);
  }, [acResults, acQuery, aiConfigured]);

  const insertFormula = useCallback((name: string) => {
    // Replace the partially typed function name with the full name + opening paren
    const afterEq = editValue.slice(1);
    const m = afterEq.match(/[A-Z][A-Z0-9]*$/i);
    if (m) {
      const before = editValue.slice(0, editValue.length - m[0].length);
      setEditValue(before + name + '(');
    }
    setShowAc(false);
    inputRef.current?.focus();
  }, [editValue, setEditValue]);

  // AI returns a full "=..." formula → replace the whole editor value.
  const insertFullFormula = useCallback((formula: string) => {
    setEditValue(formula);
    setShowAc(false);
    inputRef.current?.focus();
  }, [setEditValue]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showAc) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex(i => Math.min(i + 1, navCount - 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex(i => Math.max(i - 1, 0));
        return;
      }
      if ((e.key === 'Tab' && shouldInterceptAutocompleteTab(acIndex, aiRowIndex, aiActivateRef.current, !!acResults[acIndex])) || (e.key === 'Enter' && navCount > 0)) {
        e.preventDefault();
        if (acIndex === aiRowIndex) {
          aiActivateRef.current?.();
        } else if (acResults[acIndex]) {
          insertFormula(acResults[acIndex].name);
        }
        return;
      }
      if (e.key === 'Escape') {
        setShowAc(false);
        return;
      }
    }
    if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
    if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: 32,
        background: "var(--fs-bg-secondary)",
        borderBottom: "1px solid var(--fs-border)",
        padding: "0 6px",
        gap: 5,
        flexShrink: 0,
        position: "relative",
      }}
    >
      {/* Cell reference / Name Box — editable: type A1-style ref and press Enter to navigate */}
      <input
        aria-label="Cell reference"
        value={nameBoxEditing ? nameBoxValue : cellRef}
        onChange={e => { if (nameBoxEditing) setNameBoxValue(e.target.value); }}
        onFocus={() => { setNameBoxEditing(true); setNameBoxValue(cellRef); }}
        onBlur={() => setNameBoxEditing(false)}
        onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            const target = parseA1Ref(nameBoxValue);
            if (target) {
              setActive(target.row, target.col);
            }
            setNameBoxEditing(false);
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setNameBoxEditing(false);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        style={{
          width: 72,
          height: 24,
          padding: "0 8px",
          fontSize: 12,
          fontWeight: 600,
          color: "var(--fs-accent)",
          textAlign: "center",
          fontVariantNumeric: "tabular-nums",
          borderRight: "1px solid var(--fs-border)",
          border: nameBoxEditing ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
          borderRadius: 2,
          background: "var(--fs-cell-edit-bg)",
          outline: "none",
          flexShrink: 0,
          cursor: "text",
        }}
        title="Name Box — type a cell reference (e.g. B10) and press Enter to navigate"
      />

      {/* fx label */}
      <div
        style={{
          fontSize: 12,
          fontStyle: "italic",
          color: "var(--fs-text-muted)",
          padding: "0 4px",
          flexShrink: 0,
        }}
      >
        fx
      </div>

      {/* Formula/value input */}
      <input
        aria-label="Formula bar"
        ref={inputRef}
        style={{
          flex: 1,
          height: 24,
          border: "1px solid var(--fs-border)",
          borderRadius: 3,
          background: "var(--fs-cell-edit-bg)",
          color: "var(--fs-text)",
          fontSize: 12,
          padding: "0 8px",
          outline: "none",
        }}
        value={displayValue}
        onChange={e => {
          if (!isEditing) startEditing(e.target.value);
          else setEditValue(e.target.value);
        }}
        onFocus={() => { if (!isEditing) startEditing(); }}
        onKeyDown={handleKeyDown}
      />

      <div
        style={{
          minWidth: 72,
          textAlign: "right",
          fontSize: 11,
          color: formulaStatus === "Formula error" ? "var(--fs-danger)" : "var(--fs-text-muted)",
          paddingRight: 2,
        }}
      >
        {formulaStatus}
      </div>

      {/* Inspection-mode pill — present whenever the Cell Lens is active */}
      {showCellLens && (
        <div
          title="Cell Lens inspection mode — ↑ precedents feed in · ↓ dependents read out"
          aria-label="Inspection mode active"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
            height: 22,
            padding: "0 8px",
            borderRadius: 4,
            border: "1px solid var(--fs-accent)",
            background: "rgba(22,160,109,0.10)",
            fontFamily: "Consolas, 'SF Mono', monospace",
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--fs-accent)", flexShrink: 0 }} />
          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.14em", color: "var(--fs-accent-on-tint)" }}>INSPECT</span>
          {lineage && (lineage.prec > 0 || lineage.dep > 0) && (
            <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--fs-accent-on-tint)", fontVariantNumeric: "tabular-nums", letterSpacing: "0.02em" }}>
              ↑{lineage.prec} ↓{lineage.dep}
            </span>
          )}
        </div>
      )}

      {/* Formula autocomplete dropdown */}
      {showAc && (
        <div
          style={{
            position: "absolute",
            top: 26,
            left: 90,
            zIndex: 200,
            background: "var(--fs-bg-secondary)",
            border: "1px solid var(--fs-border)",
            borderRadius: 4,
            boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            maxHeight: 200,
            overflowY: "auto",
            minWidth: 280,
          }}
        >
          {acResults.map((f, i) => (
            <div
              key={f.name}
              onMouseDown={(e) => { e.preventDefault(); insertFormula(f.name); }}
              onMouseEnter={() => setAcIndex(i)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "3px 8px",
                cursor: "pointer",
                background: i === acIndex ? "var(--fs-accent-bg, rgba(99,102,241,0.15))" : "transparent",
                fontSize: 12,
              }}
            >
              <span style={{ fontWeight: 600, color: "var(--fs-accent)", minWidth: 90 }}>
                {f.name}
              </span>
              <span style={{ color: "var(--fs-text-muted)", fontSize: 11 }}>
                ({f.args})
              </span>
              <span style={{ color: "var(--fs-text-secondary)", fontSize: 10, marginLeft: "auto" }}>
                {f.desc}
              </span>
            </div>
          ))}
          {aiConfigured && (
            <AIFormulaRow
              partial={editValue.slice(1)}
              cellRef={cellRef}
              neighbors={aiNeighbors}
              highlighted={acIndex === aiRowIndex}
              onHover={() => setAcIndex(aiRowIndex)}
              onInsert={insertFullFormula}
              activateRef={aiActivateRef}
            />
          )}
        </div>
      )}
    </div>
  );
}
