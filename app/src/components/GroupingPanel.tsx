import { useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { MAX_ROWS, MAX_COLS } from "../types";

interface GroupingPanelProps {
  onClose: () => void;
}

export function isValidGroupingRange(start: number, end: number, bound: number) {
  return Number.isInteger(start) && Number.isInteger(end) &&
    start >= 0 && end >= start && end < bound;
}

export function GroupingPanel({ onClose }: GroupingPanelProps) {
  const groupRows = useSheetStore(s => s.groupRows);
  const ungroupRows = useSheetStore(s => s.ungroupRows);
  const toggleRowGroup = useSheetStore(s => s.toggleRowGroup);
  const groupCols = useSheetStore(s => s.groupCols);
  const ungroupCols = useSheetStore(s => s.ungroupCols);
  const toggleColGroup = useSheetStore(s => s.toggleColGroup);
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const theme = useAppStore(s => s.settings.theme);

  const sheet = sheets.find(s => s.id === activeSheetId);
  const rowGroups = sheet?.rowGroups ?? [];
  const colGroups = sheet?.colGroups ?? [];

  const [rowStart, setRowStart] = useState("");
  const [rowEnd, setRowEnd] = useState("");
  const [colStart, setColStart] = useState("");
  const [colEnd, setColEnd] = useState("");
  const [mode, setMode] = useState<"row" | "col">("row");

  const bg = "var(--fs-surface, #1e1e2e)";
  const border = "var(--fs-border, #3a3a5a)";
  const text = "var(--fs-text, #e0e0ff)";
  const muted = "var(--fs-text-muted, #888)";
  const accent = "var(--fs-accent, #7c6af7)";

  function handleGroupRows() {
    const s = parseInt(rowStart) - 1;
    const e = parseInt(rowEnd) - 1;
    if (!isValidGroupingRange(s, e, MAX_ROWS)) return;
    groupRows(s, e);
    setRowStart(""); setRowEnd("");
  }

  function handleGroupCols() {
    const s = parseInt(colStart) - 1;
    const e = parseInt(colEnd) - 1;
    if (!isValidGroupingRange(s, e, MAX_COLS)) return;
    groupCols(s, e);
    setColStart(""); setColEnd("");
  }

  const colLetter = (n: number) => {
    let result = "";
    let num = n + 1;
    while (num > 0) {
      const rem = (num - 1) % 26;
      result = String.fromCharCode(65 + rem) + result;
      num = Math.floor((num - 1) / 26);
    }
    return result;
  };

  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Row / Column Grouping"
        style={{ background: bg, border: `1px solid ${border}`, borderRadius: 10, padding: 20, minWidth: 400, maxWidth: 520, maxHeight: "70vh", display: "flex", flexDirection: "column", boxShadow: "0 8px 32px rgba(0,0,0,0.4)" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: text }}>Row / Column Grouping</h3>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: muted, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>

        {/* Mode tabs */}
        <div style={{ display: "flex", gap: 0, marginBottom: 14, borderRadius: 6, border: `1px solid ${border}`, overflow: "hidden" }}>
          {(["row", "col"] as const).map(m => (
            <button key={m} onClick={() => setMode(m)} style={{ flex: 1, padding: "6px 0", fontSize: 13, border: "none", background: mode === m ? accent : "transparent", color: mode === m ? "var(--fs-accent-foreground, #000)" : muted, cursor: "pointer" }}>
              {m === "row" ? "Rows" : "Columns"}
            </button>
          ))}
        </div>

        {/* Row grouping */}
        {mode === "row" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: muted, display: "block", marginBottom: 4 }}>From row</label>
                <input value={rowStart} onChange={e => setRowStart(e.target.value)} type="number" min={1} placeholder="1" style={{ width: "100%", boxSizing: "border-box", padding: "5px 8px", fontSize: 13, borderRadius: 4, border: `1px solid ${border}`, background: "var(--fs-bg, #13131f)", color: text, outline: "none" }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: muted, display: "block", marginBottom: 4 }}>To row</label>
                <input value={rowEnd} onChange={e => setRowEnd(e.target.value)} type="number" min={1} placeholder="10" style={{ width: "100%", boxSizing: "border-box", padding: "5px 8px", fontSize: 13, borderRadius: 4, border: `1px solid ${border}`, background: "var(--fs-bg, #13131f)", color: text, outline: "none" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 18 }}>
                <button onClick={handleGroupRows} style={{ padding: "5px 12px", fontSize: 12, borderRadius: 4, border: "none", background: accent, color: "var(--fs-accent-foreground, #000)", cursor: "pointer" }}>Group</button>
                <button onClick={() => { const s = parseInt(rowStart) - 1; const e = parseInt(rowEnd) - 1; if (isValidGroupingRange(s, e, MAX_ROWS)) ungroupRows(s, e); }} style={{ padding: "5px 12px", fontSize: 12, borderRadius: 4, border: `1px solid ${border}`, background: "transparent", color: muted, cursor: "pointer" }}>Ungroup</button>
              </div>
            </div>

            {rowGroups.length > 0 && (
              <div>
                <div style={{ fontSize: 12, color: muted, marginBottom: 6 }}>Active row groups:</div>
                {rowGroups.map(g => (
                  <div key={`${g.start}-${g.end}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px", background: "rgba(255,255,255,0.04)", borderRadius: 4, marginBottom: 3 }}>
                    <span style={{ fontSize: 12, color: text, flex: 1 }}>Rows {g.start + 1}–{g.end + 1}</span>
                    <button onClick={() => toggleRowGroup(g.start)} style={{ padding: "2px 8px", fontSize: 11, borderRadius: 3, border: `1px solid ${border}`, background: "transparent", color: g.collapsed ? accent : muted, cursor: "pointer" }}>
                      {g.collapsed ? "▶ Expand" : "▼ Collapse"}
                    </button>
                    <button onClick={() => ungroupRows(g.start, g.end)} style={{ padding: "2px 8px", fontSize: 11, borderRadius: 3, border: `1px solid ${border}`, background: "transparent", color: "#f85149", cursor: "pointer" }}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Column grouping */}
        {mode === "col" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: muted, display: "block", marginBottom: 4 }}>From col</label>
                <input value={colStart} onChange={e => setColStart(e.target.value)} type="number" min={1} placeholder="1" style={{ width: "100%", boxSizing: "border-box", padding: "5px 8px", fontSize: 13, borderRadius: 4, border: `1px solid ${border}`, background: "var(--fs-bg, #13131f)", color: text, outline: "none" }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 12, color: muted, display: "block", marginBottom: 4 }}>To col</label>
                <input value={colEnd} onChange={e => setColEnd(e.target.value)} type="number" min={1} placeholder="10" style={{ width: "100%", boxSizing: "border-box", padding: "5px 8px", fontSize: 13, borderRadius: 4, border: `1px solid ${border}`, background: "var(--fs-bg, #13131f)", color: text, outline: "none" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 18 }}>
                <button onClick={handleGroupCols} style={{ padding: "5px 12px", fontSize: 12, borderRadius: 4, border: "none", background: accent, color: "var(--fs-accent-foreground, #000)", cursor: "pointer" }}>Group</button>
                <button onClick={() => { const s = parseInt(colStart) - 1; const e = parseInt(colEnd) - 1; if (isValidGroupingRange(s, e, MAX_COLS)) ungroupCols(s, e); }} style={{ padding: "5px 12px", fontSize: 12, borderRadius: 4, border: `1px solid ${border}`, background: "transparent", color: muted, cursor: "pointer" }}>Ungroup</button>
              </div>
            </div>

            {colGroups.length > 0 && (
              <div>
                <div style={{ fontSize: 12, color: muted, marginBottom: 6 }}>Active column groups:</div>
                {colGroups.map(g => (
                  <div key={`${g.start}-${g.end}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px", background: "rgba(255,255,255,0.04)", borderRadius: 4, marginBottom: 3 }}>
                    <span style={{ fontSize: 12, color: text, flex: 1 }}>Cols {colLetter(g.start)}–{colLetter(g.end)}</span>
                    <button onClick={() => toggleColGroup(g.start)} style={{ padding: "2px 8px", fontSize: 11, borderRadius: 3, border: `1px solid ${border}`, background: "transparent", color: g.collapsed ? accent : muted, cursor: "pointer" }}>
                      {g.collapsed ? "▶ Expand" : "▼ Collapse"}
                    </button>
                    <button onClick={() => ungroupCols(g.start, g.end)} style={{ padding: "2px 8px", fontSize: 11, borderRadius: 3, border: `1px solid ${border}`, background: "transparent", color: "#f85149", cursor: "pointer" }}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
