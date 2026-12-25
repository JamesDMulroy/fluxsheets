import { useAppStore } from "../store/appStore";
import { useSheetStore } from "../store/sheetStore";
import { Upload, Download, FileText, Combine } from "../lib/icons";
import { ROW_HEADER_WIDTH, COL_HEADER_HEIGHT } from "../types";

/**
 * Calibration plate — the empty-sheet first-run state.
 *
 * A blank grid reads as a generic clone. Instead we center a low-contrast ghosted
 * mini-table (calibration plate) with a clear next-step prompt + four real actions.
 * It vanishes the instant any cell is populated (SheetGrid gates on cells.size), and
 * the live grid stays fully usable underneath (pointer-events pass through except on
 * the action buttons).
 */

const GHOST_COLS = 5;
const GHOST_ROWS = 6;

/** The FluxSheets operating model — the sequence the empty state teaches. */
const OPERATING_MODEL = [
  "Import or paste data",
  "Inspect lineage",
  "Validate cells",
  "Trace formulas",
  "Calibrate the sheet",
];

export function CalibrationPlate() {
  const importCSV = useAppStore(s => s.importCSV);
  const openFile = useAppStore(s => s.openFile);
  const toggleImportURL = useAppStore(s => s.toggleImportURL);

  const doPasteTable = async () => {
    let text = "";
    try { text = await navigator.clipboard.readText(); } catch { /* clipboard denied */ }
    if (!text || !text.trim()) return;
    const delim = text.includes("\t") ? "\t" : ",";
    const lines = text.replace(/\r/g, "").split("\n");
    const ss = useSheetStore.getState();
    lines.forEach((line, r) => {
      if (line === "" && r === lines.length - 1) return;
      line.split(delim).forEach((val, c) => {
        if (val !== "") ss.setCellValue(r, c, val);
      });
    });
    useAppStore.getState().setDirty(true);
  };

  return (
    <div
      style={{
        position: "absolute",
        top: COL_HEADER_HEIGHT + 84,
        left: ROW_HEADER_WIDTH,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 3,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20, maxWidth: 660, padding: "0 24px" }}>
        {/* Ghosted calibration table */}
        <div
          aria-hidden="true"
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${GHOST_COLS}, 92px)`,
            gridTemplateRows: `repeat(${GHOST_ROWS}, 24px)`,
            opacity: 0.22,
          }}
        >
          {Array.from({ length: GHOST_COLS * GHOST_ROWS }).map((_, i) => {
            const isHeader = i < GHOST_COLS;
            return (
              <div
                key={i}
                style={{
                  border: "1px solid var(--fs-text-muted)",
                  borderRadius: 0,
                  background: isHeader ? "var(--fs-text-muted)" : "transparent",
                  boxSizing: "border-box",
                }}
              />
            );
          })}
        </div>

        {/* Thesis — lead with the operating model, not "empty sheet" */}
        <div style={{ textAlign: "center", maxWidth: 480 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
            <span style={{ width: 3, height: 13, borderRadius: 2, background: "var(--fs-accent)", flexShrink: 0 }} />
            <span style={{ fontSize: 9.5, letterSpacing: "0.22em", textTransform: "uppercase", color: "var(--fs-text-muted)", fontWeight: 700, fontFamily: "Consolas, 'SF Mono', monospace" }}>
              Calibration plate
            </span>
          </div>
          <div style={{ fontSize: 17, fontWeight: 600, color: "var(--fs-text)", lineHeight: 1.3, marginBottom: 6 }}>
            A spreadsheet you can inspect.
          </div>
          <div style={{ fontSize: 12.5, color: "var(--fs-text-secondary)", lineHeight: 1.55 }}>
            Load data, then read the sheet like an instrument — every value, formula and
            dependency traceable end to end.
          </div>
        </div>

        {/* Operating model — the product-native sequence */}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 6 }}>
          {OPERATING_MODEL.map((label, i) => {
            const highlight = i === 1; // "Inspect lineage" — the thesis step
            return (
              <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    height: 25,
                    padding: "0 10px",
                    borderRadius: 5,
                    border: highlight ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
                    background: highlight ? "rgba(22,160,109,0.10)" : "var(--fs-bg-tertiary)",
                  }}
                >
                  <span style={{ fontSize: 9, fontWeight: 700, color: "var(--fs-accent)", fontFamily: "Consolas, monospace", fontVariantNumeric: "tabular-nums" }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span style={{ fontSize: 11, whiteSpace: "nowrap", color: highlight ? "var(--fs-accent)" : "var(--fs-text-secondary)", fontWeight: highlight ? 600 : 400 }}>
                    {label}
                  </span>
                </span>
                {i < OPERATING_MODEL.length - 1 && (
                  <span aria-hidden style={{ color: "var(--fs-accent)", fontSize: 12, opacity: 0.65 }}>→</span>
                )}
              </span>
            );
          })}
        </div>

        {/* Actions */}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, pointerEvents: "auto" }}>
          <PlateAction icon={Combine} label="Paste table" primary onClick={doPasteTable} />
          <PlateAction icon={Upload} label="Import CSV" onClick={importCSV} />
          <PlateAction icon={FileText} label="Open workbook" onClick={openFile} />
          <PlateAction icon={Download} label="Connect URL" onClick={toggleImportURL} />
        </div>
      </div>
    </div>
  );
}

function PlateAction({ icon: Icon, label, onClick, primary }: {
  icon: typeof Combine; label: string; onClick: () => void; primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 30,
        padding: "0 12px",
        fontSize: 12,
        fontWeight: 500,
        borderRadius: 5,
        cursor: "pointer",
        border: primary ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
        background: primary ? "rgba(22,160,109,0.10)" : "var(--fs-bg-tertiary)",
        color: primary ? "var(--fs-accent)" : "var(--fs-text-secondary)",
      }}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.borderColor = "var(--fs-accent)";
        if (!primary) el.style.color = "var(--fs-text)";
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.borderColor = primary ? "var(--fs-accent)" : "var(--fs-border)";
        if (!primary) el.style.color = "var(--fs-text-secondary)";
      }}
    >
      <Icon size={14} style={{ opacity: 0.9 }} />
      {label}
    </button>
  );
}
