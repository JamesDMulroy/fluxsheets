import { useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { cellKey, maxUsedCol, colToLetter } from "../lib/cellUtils";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface SortLevel {
  col: number;
  ascending: boolean;
}

export const getSpreadsheetColumnLabel = colToLetter;

export function SortDialog({ onClose }: { onClose: () => void }) {
  const activeSheet = useSheetStore(s => s.activeSheet());
  const multiSort = useSheetStore(s => s.multiSort);
  const setDirty = useAppStore(s => s.setDirty);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  const mc = maxUsedCol(activeSheet);
  const columns: { index: number; label: string }[] = [];
  for (let c = 0; c <= mc; c++) {
    const headerCell = activeSheet.cells.get(cellKey(0, c));
    const headerVal = headerCell?.value;
    const letter = getSpreadsheetColumnLabel(c);
    const label = headerVal != null && headerVal !== "" ? `${letter}: ${headerVal}` : `Column ${letter}`;
    columns.push({ index: c, label });
  }

  const [levels, setLevels] = useState<SortLevel[]>([
    { col: columns[0]?.index ?? 0, ascending: true },
  ]);

  const updateLevel = (i: number, patch: Partial<SortLevel>) => {
    setLevels(prev => prev.map((l, idx) => idx === i ? { ...l, ...patch } : l));
  };

  const addLevel = () => {
    if (levels.length >= 3) return;
    const usedCols = new Set(levels.map(l => l.col));
    const nextCol = columns.find(c => !usedCols.has(c.index))?.index ?? 0;
    setLevels(prev => [...prev, { col: nextCol, ascending: true }]);
  };

  const removeLevel = (i: number) => {
    if (levels.length <= 1) return;
    setLevels(prev => prev.filter((_, idx) => idx !== i));
  };

  const handleSort = () => {
    multiSort(levels);
    setDirty(true);
    onClose();
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)" }} onClick={onClose} />
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-labelledby="sort-dialog-title"
        style={{
          position: "relative", zIndex: 201, background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)", borderRadius: 8, padding: 20, minWidth: 380,
          boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
        }}
      >
        <h3 id="sort-dialog-title" style={{ margin: "0 0 16px", fontSize: 14, color: "var(--fs-text)" }}>Sort (Multi-Level)</h3>

        {levels.map((level, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <span style={{ fontSize: 11, color: "var(--fs-text-muted)", width: 60, flexShrink: 0 }}>
              {i === 0 ? "Sort by" : "Then by"}
            </span>
            <select
              aria-label={i === 0 ? "Sort by column" : "Then by column"}
              value={level.col}
              onChange={e => updateLevel(i, { col: parseInt(e.target.value) })}
              style={selectStyle}
            >
              {columns.map(c => (
                <option key={c.index} value={c.index}>{c.label}</option>
              ))}
            </select>
            <select
              aria-label={i === 0 ? "Sort direction" : "Then by direction"}
              value={level.ascending ? "asc" : "desc"}
              onChange={e => updateLevel(i, { ascending: e.target.value === "asc" })}
              style={{ ...selectStyle, width: 100 }}
            >
              <option value="asc">A to Z</option>
              <option value="desc">Z to A</option>
            </select>
            {levels.length > 1 && (
              <button onClick={() => removeLevel(i)} style={iconBtnStyle} title="Remove level">✕</button>
            )}
          </div>
        ))}

        {levels.length < 3 && (
          <button onClick={addLevel} style={{ ...btnStyle, marginTop: 4, marginBottom: 12 }}>
            + Add Level
          </button>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
          <button onClick={onClose} style={btnStyle}>Cancel</button>
          <button onClick={handleSort} style={{ ...btnStyle, background: "var(--fs-accent)", color: "var(--fs-accent-foreground)", borderColor: "var(--fs-accent)" }}>
            Sort
          </button>
        </div>
      </div>
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  flex: 1, height: 26, border: "1px solid var(--fs-border)", borderRadius: 4,
  background: "var(--fs-bg-tertiary)", color: "var(--fs-text)", fontSize: 11,
  padding: "0 4px", outline: "none",
};

const btnStyle: React.CSSProperties = {
  padding: "4px 12px", fontSize: 11, borderRadius: 4, border: "1px solid var(--fs-border)",
  background: "transparent", color: "var(--fs-text-secondary)", cursor: "pointer",
};

const iconBtnStyle: React.CSSProperties = {
  width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center",
  border: "1px solid var(--fs-border)", borderRadius: 3, background: "transparent",
  color: "var(--fs-text-secondary)", cursor: "pointer", fontSize: 10, flexShrink: 0,
};
