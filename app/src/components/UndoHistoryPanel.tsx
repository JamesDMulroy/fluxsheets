import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface UndoHistoryPanelProps {
  onClose: () => void;
}

export function UndoHistoryPanel({ onClose }: UndoHistoryPanelProps) {
  const undo = useSheetStore(s => s.undo);
  const redo = useSheetStore(s => s.redo);
  const canUndo = useSheetStore(s => s.canUndo());
  const canRedo = useSheetStore(s => s.canRedo());
  const getUndoHistory = useSheetStore(s => s.getUndoHistory);
  const theme = useAppStore(s => s.settings.theme);

  const history = getUndoHistory();

  const bg = theme === "dark" ? "var(--fs-surface, #1e1e2e)" : "#f8f8f8";
  const border = "var(--fs-border, #3a3a5a)";
  const text = "var(--fs-text, #e0e0ff)";
  const muted = "var(--fs-text-muted, #888)";
  const accent = "var(--fs-accent, #7c6af7)";
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Undo / Redo History"
        style={{ background: bg, border: `1px solid ${border}`, borderRadius: 10, padding: 20, minWidth: 360, maxWidth: 480, maxHeight: "60vh", display: "flex", flexDirection: "column", boxShadow: "0 8px 32px rgba(0,0,0,0.4)" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: text }}>Undo / Redo History</h3>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: muted, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          <button
            onClick={undo}
            disabled={!canUndo}
            style={{ flex: 1, padding: "6px 0", fontSize: 13, borderRadius: 6, border: `1px solid ${border}`, background: canUndo ? accent : "transparent", color: canUndo ? "var(--fs-accent-foreground, #000)" : muted, cursor: canUndo ? "pointer" : "default" }}
          >
            ↩ Undo
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            style={{ flex: 1, padding: "6px 0", fontSize: 13, borderRadius: 6, border: `1px solid ${border}`, background: canRedo ? accent : "transparent", color: canRedo ? "var(--fs-accent-foreground, #000)" : muted, cursor: canRedo ? "pointer" : "default" }}
          >
            ↪ Redo
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          {history.length === 0 && (
            <div style={{ color: muted, fontSize: 13, textAlign: "center", padding: "20px 0" }}>No history yet. Make some changes to see the undo stack.</div>
          )}
          {history.map((item, i) => (
            <div
              key={item.index}
              style={{
                padding: "7px 10px",
                borderRadius: 6,
                marginBottom: 3,
                background: i === 0 ? `${accent}22` : "transparent",
                border: i === 0 ? `1px solid ${accent}44` : "1px solid transparent",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <span style={{ fontSize: 12, color: i === 0 ? accent : muted, minWidth: 20, textAlign: "right" }}>
                {i === 0 ? "→" : `${i + 1}`}
              </span>
              <span style={{ fontSize: 13, color: i === 0 ? text : muted, textTransform: "capitalize" }}>
                {item.description.replace(/_/g, " ")}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
