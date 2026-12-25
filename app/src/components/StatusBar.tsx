import { useMemo, useEffect } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { toA1 } from "../lib/cellUtils";

export function clampZoom(zoom: number): number {
  return Math.min(2, Math.max(0.5, zoom));
}

export function getStatusSheetName(sheet: { name: string } | undefined): string {
  return sheet?.name ?? '';
}

export function StatusBar() {
  const activeRow = useSheetStore(s => s.selection.active.row);
  const activeCol = useSheetStore(s => s.selection.active.col);
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const selectionRanges = useSheetStore(s => s.selection.ranges);
  const protectionMessage = useSheetStore(s => s.protectionMessage);
  const zoom = useAppStore(s => clampZoom(s.settings.zoom ?? 1.0));
  const updateSettings = useAppStore(s => s.updateSettings);

  const activeSheet = useMemo(() => sheets.find(s => s.id === activeSheetId) || sheets[0], [sheets, activeSheetId]);
  const isProtected = activeSheet?.protection?.enabled ?? false;

  // Auto-clear protection message after 3 seconds
  useEffect(() => {
    if (protectionMessage) {
      const timer = setTimeout(() => {
        useSheetStore.setState({ protectionMessage: null });
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [protectionMessage]);

  const summary = useMemo(() => {
    return useSheetStore.getState().selectionSummary();
  }, [selectionRanges, activeSheetId, sheets]);

  const cellRef = toA1(activeRow, activeCol);

  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 22,
        background: protectionMessage ? "rgba(239, 68, 68, 0.15)" : "var(--fs-bg-secondary)",
        borderTop: "1px solid var(--fs-border)",
        padding: "0 12px",
        flexShrink: 0,
        fontSize: 11,
        color: "var(--fs-text)",
        transition: "background 0.2s",
      }}
    >
      <div style={{ display: "flex", gap: 16 }}>
        {protectionMessage ? (
          <span style={{ color: "#ef4444", fontWeight: 500 }}>{protectionMessage}</span>
        ) : (
          <>
            <span>Cell: <strong>{cellRef}</strong></span>
            <span>Sheet: <strong>{getStatusSheetName(activeSheet)}</strong></span>
            {isProtected && <span style={{ color: "var(--fs-accent)" }}>Protected</span>}
          </>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {summary.count > 0 && (
          <div style={{ display: "flex", gap: 16 }}>
            {summary.numCount > 0 && (
              <>
                <span>Sum: <strong>{formatNum(summary.sum)}</strong></span>
                <span>Avg: <strong>{formatNum(summary.avg)}</strong></span>
                <span>Min: <strong>{formatNum(summary.min)}</strong></span>
                <span>Max: <strong>{formatNum(summary.max)}</strong></span>
              </>
            )}
            <span>Count: <strong>{summary.count}</strong></span>
          </div>
        )}
        {/* Zoom control */}
        <div style={{ display: "flex", alignItems: "center", gap: 4, borderLeft: "1px solid var(--fs-border)", paddingLeft: 8, marginLeft: 4 }}>
          <button
            onClick={() => updateSettings({ zoom: clampZoom(Math.round((zoom - 0.1) * 10) / 10) })}
            style={{ width: 18, height: 18, border: "1px solid var(--fs-border)", borderRadius: 2, background: "transparent", color: "var(--fs-text)", cursor: "pointer", fontSize: 12, lineHeight: "16px", padding: 0 }}
            title="Zoom out"
          >−</button>
          <span
            style={{ minWidth: 36, textAlign: "center", cursor: "pointer", fontSize: 11, color: "var(--fs-text)" }}
            title="Click to reset zoom to 100%"
            onClick={() => updateSettings({ zoom: 1.0 })}
          >{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => updateSettings({ zoom: clampZoom(Math.round((zoom + 0.1) * 10) / 10) })}
            style={{ width: 18, height: 18, border: "1px solid var(--fs-border)", borderRadius: 2, background: "transparent", color: "var(--fs-text)", cursor: "pointer", fontSize: 12, lineHeight: "16px", padding: 0 }}
            title="Zoom in"
          >+</button>
        </div>
      </div>
    </div>
  );
}

function formatNum(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}
