import { useState, useCallback, useMemo } from "react";
import { X } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import type { PaperSize, PageOrientation, PageSetup, Selection } from "../types";
import { PAPER_SIZES, DEFAULT_PAGE_SETUP } from "../types";
import { colToLetter, maxUsedRow, maxUsedCol } from "../lib/cellUtils";
import { printSheet } from "../lib/printSheet";
import { useDialogA11y } from "../hooks/useDialogA11y";

// ===== Margin presets =====
const MARGIN_PRESETS = {
  normal: { top: 0.75, right: 0.7, bottom: 0.75, left: 0.7, label: "Normal" },
  wide:   { top: 1.0,  right: 1.0, bottom: 1.0,  left: 1.0, label: "Wide" },
  narrow: { top: 0.5,  right: 0.25, bottom: 0.5, left: 0.25, label: "Narrow" },
} as const;

type MarginPreset = keyof typeof MARGIN_PRESETS | "custom";

// ===== Scale mode =====
type ScaleMode = "custom" | "fitWidth";

/** Map a stored (older) scale mode name onto the current modes. */
export function normalizeScaleMode(mode: string): ScaleMode {
  return mode === "fitPage" || mode === "fitCols" || mode === "fitWidth" ? "fitWidth" : "custom";
}

/** Remove page-number tokens from stored header/footer text. */
export function stripPageTokens(text: string): string {
  return text
    .replace(/\s*Page\s*\{page\}(\s*of\s*\{pages\})?/gi, "")
    .replace(/\s*\{pages?\}/g, "")
    .trim();
}

// ===== Print area mode =====
type PrintAreaMode = "all" | "selection" | "range";

// ===== Header/footer option keys =====
type HFOption = "date" | "sheetName" | "customText";

export function clampPrintScaling(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(10, Math.min(400, value));
}

export function getPrintableDimensions(
  pageW: number,
  pageH: number,
  marginLeft: number,
  marginRight: number,
  marginTop: number,
  marginBottom: number,
): { width: number; height: number } {
  return {
    width: Math.max(0.01, pageW - Math.max(0, marginLeft) - Math.max(0, marginRight)),
    height: Math.max(0.01, pageH - Math.max(0, marginTop) - Math.max(0, marginBottom)),
  };
}

/** Parse "A1:Z50" range strings into Selection */
function parseRangeStr(s: string): Selection | null {
  const m = s.trim().toUpperCase().match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  if (!m) return null;
  const colFromLetters = (letters: string) => {
    let n = 0;
    for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  };
  return {
    start: { row: parseInt(m[2]) - 1, col: colFromLetters(m[1]) },
    end: { row: parseInt(m[4]) - 1, col: colFromLetters(m[3]) },
  };
}

export function isValidPrintRange(s: string): boolean {
  return parseRangeStr(s) !== null;
}

/** Convert selection to "A1:Z50" string */
function selToStr(sel: Selection): string {
  const sr = Math.min(sel.start.row, sel.end.row);
  const sc = Math.min(sel.start.col, sel.end.col);
  const er = Math.max(sel.start.row, sel.end.row);
  const ec = Math.max(sel.start.col, sel.end.col);
  return `${colToLetter(sc)}${sr + 1}:${colToLetter(ec)}${er + 1}`;
}

interface PrintDialogProps {
  onClose: () => void;
}

// ===== Inline styles =====
const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--fs-text-secondary)",
  marginBottom: 2,
  display: "block",
};

const selectStyle: React.CSSProperties = {
  width: "100%",
  height: 28,
  fontSize: 12,
  background: "var(--fs-surface)",
  color: "var(--fs-text)",
  border: "1px solid var(--fs-border)",
  borderRadius: 4,
  padding: "0 6px",
  outline: "none",
};

const inputStyle: React.CSSProperties = {
  ...selectStyle,
  padding: "0 6px",
};

const checkboxRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  color: "var(--fs-text)",
  cursor: "pointer",
};

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "var(--fs-text-muted)",
  textTransform: "uppercase" as const,
  letterSpacing: 0.5,
  marginBottom: 2,
};

const btnBase: React.CSSProperties = {
  height: 30,
  borderRadius: 4,
  border: "none",
  cursor: "pointer",
  fontSize: 12,
  fontWeight: 500,
  padding: "0 16px",
};

export function PrintDialog({ onClose }: PrintDialogProps) {
  const sheet = useSheetStore(s => s.activeSheet());
  const styles = useSheetStore(s => s.styles);
  const selection = useSheetStore(s => s.selection);

  // Initialize from sheet pageSetup or defaults
  const initial = useMemo(() => {
    const merged = { ...DEFAULT_PAGE_SETUP, ...(sheet.pageSetup || {}) };
    return {
      ...merged,
      headerText: stripPageTokens(merged.headerText || ""),
      footerText: stripPageTokens(merged.footerText || ""),
    };
  }, [sheet.pageSetup]);

  // -- Page setup state --
  const [paperSize, setPaperSize] = useState<PaperSize>(initial.paperSize);
  const [orientation, setOrientation] = useState<PageOrientation>(initial.orientation);

  // -- Margins --
  const [marginTop, setMarginTop] = useState(initial.marginTop);
  const [marginRight, setMarginRight] = useState(initial.marginRight);
  const [marginBottom, setMarginBottom] = useState(initial.marginBottom);
  const [marginLeft, setMarginLeft] = useState(initial.marginLeft);
  const [marginPreset, setMarginPreset] = useState<MarginPreset>(() => {
    for (const [key, val] of Object.entries(MARGIN_PRESETS)) {
      if (val.top === initial.marginTop && val.right === initial.marginRight &&
          val.bottom === initial.marginBottom && val.left === initial.marginLeft) {
        return key as keyof typeof MARGIN_PRESETS;
      }
    }
    return "custom";
  });

  // -- Print area --
  const [printAreaMode, setPrintAreaMode] = useState<PrintAreaMode>("all");
  const defaultRangeStr = useMemo(() => {
    if (selection.ranges.length > 0) return selToStr(selection.ranges[0]);
    return selToStr({ start: selection.active, end: selection.active });
  }, [selection]);
  const [rangeInput, setRangeInput] = useState(defaultRangeStr);

  // -- Headers/footers --
  const [enableHeader, setEnableHeader] = useState(!!initial.headerText);
  const [enableFooter, setEnableFooter] = useState(!!initial.footerText);
  const [headerOption, setHeaderOption] = useState<HFOption>(initial.headerText ? "customText" : "sheetName");
  const [footerOption, setFooterOption] = useState<HFOption>(initial.footerText ? "customText" : "sheetName");
  const [headerCustom, setHeaderCustom] = useState(initial.headerText || "");
  const [footerCustom, setFooterCustom] = useState(initial.footerText || "");

  // -- Gridlines & headers --
  const [printGridlines, setPrintGridlines] = useState(initial.printGridlines);
  const [printRowColHeaders, setPrintRowColHeaders] = useState(initial.printRowColHeaders);

  // -- Scale --
  const [scaleMode, setScaleMode] = useState<ScaleMode>(() => {
    return normalizeScaleMode(initial.fitToWidth ? "fitCols" : "custom");
  });
  const [scalePct, setScalePct] = useState(clampPrintScaling(initial.scaling));

  // -- Computed page break preview --
  const paper = PAPER_SIZES[paperSize];
  const pageW = orientation === "landscape" ? paper.height : paper.width;
  const pageH = orientation === "landscape" ? paper.width : paper.height;
  const { width: printableW, height: printableH } = getPrintableDimensions(
    pageW, pageH, marginLeft, marginRight, marginTop, marginBottom,
  );

  const maxR = maxUsedRow(sheet);
  const maxC = maxUsedCol(sheet);

  const pageBreakInfo = useMemo(() => {
    // Estimate content size in inches (at 96 DPI)
    let totalWidthPx = 0;
    for (let c = 0; c <= maxC; c++) {
      totalWidthPx += sheet.columns.get(c)?.width ?? 80;
    }
    let totalHeightPx = 0;
    for (let r = 0; r <= maxR; r++) {
      if (sheet.hiddenRows?.has(r)) continue;
      totalHeightPx += sheet.rows.get(r)?.height ?? 24;
    }
    const effectiveScale = scaleMode === "custom" ? scalePct / 100 : 1;
    const scaledW = (totalWidthPx / 96) * effectiveScale;
    const scaledH = (totalHeightPx / 96) * effectiveScale;
    const cols = Math.max(1, Math.ceil(scaledW / printableW));
    const rows = Math.max(1, Math.ceil(scaledH / printableH));
    return { totalPages: cols * rows, pagesWide: cols, pagesTall: rows };
  }, [maxR, maxC, sheet, scalePct, scaleMode, printableW, printableH]);

  // -- Apply margin preset --
  const applyMarginPreset = useCallback((preset: MarginPreset) => {
    setMarginPreset(preset);
    if (preset !== "custom") {
      const p = MARGIN_PRESETS[preset];
      setMarginTop(p.top);
      setMarginRight(p.right);
      setMarginBottom(p.bottom);
      setMarginLeft(p.left);
    }
  }, []);

  // -- Build header/footer text from options --
  const buildHeaderText = useCallback((): string => {
    if (!enableHeader) return "";
    switch (headerOption) {
      case "date": return new Date().toLocaleDateString();
      case "sheetName": return sheet.name;
      case "customText": return headerCustom;
      default: return "";
    }
  }, [enableHeader, headerOption, headerCustom, sheet.name]);

  const buildFooterText = useCallback((): string => {
    if (!enableFooter) return "";
    switch (footerOption) {
      case "date": return new Date().toLocaleDateString();
      case "sheetName": return sheet.name;
      case "customText": return footerCustom;
      default: return "";
    }
  }, [enableFooter, footerOption, footerCustom, sheet.name]);

  // -- Assemble PageSetup --
  const buildPageSetup = useCallback((): PageSetup => {
    const effectiveScaling = scaleMode === "custom" ? scalePct : 100;
    return {
      paperSize,
      orientation,
      marginTop,
      marginBottom,
      marginLeft,
      marginRight,
      headerText: buildHeaderText(),
      footerText: buildFooterText(),
      header: { left: '', center: '', right: '' },
      footer: { left: '', center: '', right: '' },
      printGridlines,
      printRowColHeaders,
      scaling: effectiveScaling,
      fitToWidth: scaleMode === "fitWidth",
      fitToPagesWide: 0,
      fitToPagesTall: 0,
      repeatRows: null,
      repeatCols: null,
      printArea: null,
      centerHorizontally: false,
      centerVertically: false,
    };
  }, [paperSize, orientation, marginTop, marginBottom, marginLeft, marginRight,
      buildHeaderText, buildFooterText, printGridlines, printRowColHeaders,
      scaleMode, scalePct]);

  // -- Resolve print area bounds --
  const resolvePrintArea = useCallback((): { startRow: number; startCol: number; endRow: number; endCol: number } | null => {
    switch (printAreaMode) {
      case "all": return null; // whole sheet
      case "selection": {
        if (selection.ranges.length === 0) return null;
        const r = selection.ranges[0];
        return {
          startRow: Math.min(r.start.row, r.end.row),
          startCol: Math.min(r.start.col, r.end.col),
          endRow: Math.max(r.start.row, r.end.row),
          endCol: Math.max(r.start.col, r.end.col),
        };
      }
      case "range": {
        const parsed = parseRangeStr(rangeInput);
        if (!parsed) return null;
        return {
          startRow: Math.min(parsed.start.row, parsed.end.row),
          startCol: Math.min(parsed.start.col, parsed.end.col),
          endRow: Math.max(parsed.start.row, parsed.end.row),
          endCol: Math.max(parsed.start.col, parsed.end.col),
        };
      }
    }
  }, [printAreaMode, selection, rangeInput]);

  // -- Print handler --
  const handlePrint = useCallback(() => {
    if (printAreaMode === "range" && !isValidPrintRange(rangeInput)) return;
    const ps = buildPageSetup();
    const area = resolvePrintArea();

    // Save page setup back to sheet
    const ss = useSheetStore.getState();
    ss.setSheetPageSetup(ss.activeSheetId, ps);

    // Call extended printSheet with print area
    printSheet(sheet, styles, sheet.name, ps, area ?? undefined);
    onClose();
  }, [buildPageSetup, resolvePrintArea, sheet, styles, onClose]);

  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Print / Page Layout"
        className="rounded-lg shadow-2xl"
        style={{
          width: 520,
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          color: "var(--fs-text)",
        }}
      >
        {/* ===== Header ===== */}
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: "1px solid var(--fs-border)" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Print / Page Layout</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer" }}>
            <X size={16} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-4">
          {/* ===== Page Size & Orientation ===== */}
          <div style={{ display: "flex", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Page Size</label>
              <select
                aria-label="Page size"
                value={paperSize}
                onChange={e => setPaperSize(e.target.value as PaperSize)}
                style={selectStyle}
              >
                {(Object.keys(PAPER_SIZES) as PaperSize[]).map(k => (
                  <option key={k} value={k}>{PAPER_SIZES[k].label}</option>
                ))}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Orientation</label>
              <select
                aria-label="Page orientation"
                value={orientation}
                onChange={e => setOrientation(e.target.value as PageOrientation)}
                style={selectStyle}
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
          </div>

          {/* ===== Margins ===== */}
          <div>
            <div style={sectionTitleStyle}>Margins</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              {(Object.keys(MARGIN_PRESETS) as (keyof typeof MARGIN_PRESETS)[]).map(k => (
                <button
                  key={k}
                  onClick={() => applyMarginPreset(k)}
                  style={{
                    ...btnBase,
                    height: 26,
                    padding: "0 10px",
                    fontSize: 11,
                    background: marginPreset === k ? "var(--fs-accent)" : "var(--fs-surface)",
                    color: marginPreset === k ? "var(--fs-accent-foreground)" : "var(--fs-text)",
                    border: `1px solid ${marginPreset === k ? "var(--fs-accent)" : "var(--fs-border)"}`,
                  }}
                >
                  {MARGIN_PRESETS[k].label}
                </button>
              ))}
              <button
                onClick={() => applyMarginPreset("custom")}
                style={{
                  ...btnBase,
                  height: 26,
                  padding: "0 10px",
                  fontSize: 11,
                  background: marginPreset === "custom" ? "var(--fs-accent)" : "var(--fs-surface)",
                  color: marginPreset === "custom" ? "var(--fs-accent-foreground)" : "var(--fs-text)",
                  border: `1px solid ${marginPreset === "custom" ? "var(--fs-accent)" : "var(--fs-border)"}`,
                }}
              >
                Custom
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8 }}>
              {([
                ["Top", marginTop, setMarginTop],
                ["Right", marginRight, setMarginRight],
                ["Bottom", marginBottom, setMarginBottom],
                ["Left", marginLeft, setMarginLeft],
              ] as [string, number, (v: number) => void][]).map(([lbl, val, setter]) => (
                <div key={lbl}>
                  <label style={{ ...labelStyle, fontSize: 10 }}>{lbl} (in)</label>
                  <input
                    aria-label={`${lbl} margin in inches`}
                    type="number"
                    step={0.05}
                    min={0}
                    max={3}
                    value={val}
                    onChange={e => {
                      setter(parseFloat(e.target.value) || 0);
                      setMarginPreset("custom");
                    }}
                    style={{ ...inputStyle, width: "100%" }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* ===== Print Area ===== */}
          <div>
            <div style={sectionTitleStyle}>Print Area</div>
            <div style={{ display: "flex", gap: 12, alignItems: "end" }}>
              <div style={{ flex: 1 }}>
                <select
                  aria-label="Print area"
                  value={printAreaMode}
                  onChange={e => setPrintAreaMode(e.target.value as PrintAreaMode)}
                  style={selectStyle}
                >
                  <option value="all">All Data</option>
                  <option value="selection">Current Selection ({defaultRangeStr})</option>
                  <option value="range">Custom Range</option>
                </select>
              </div>
              {printAreaMode === "range" && (
                <div style={{ flex: 1 }}>
                  <input
                    aria-label="Custom print area range"
                    type="text"
                    placeholder="e.g. A1:Z50"
                    value={rangeInput}
                    onChange={e => setRangeInput(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              )}
            </div>
          </div>

          {/* ===== Headers & Footers ===== */}
          <div>
            <div style={sectionTitleStyle}>Headers & Footers</div>
            <div style={{ display: "flex", gap: 16 }}>
              {/* Header */}
              <div style={{ flex: 1 }}>
                <label style={checkboxRowStyle}>
                  <input
                    type="checkbox"
                    checked={enableHeader}
                    onChange={e => setEnableHeader(e.target.checked)}
                  />
                  Header
                </label>
                {enableHeader && (
                  <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 4 }}>
                    <select
                      aria-label="Header content"
                      value={headerOption}
                      onChange={e => setHeaderOption(e.target.value as HFOption)}
                      style={{ ...selectStyle, height: 24, fontSize: 11 }}
                    >
                      <option value="date">Date</option>
                      <option value="sheetName">Sheet Name</option>
                      <option value="customText">Custom Text</option>
                    </select>
                    {headerOption === "customText" && (
                      <input
                        type="text"
                        value={headerCustom}
                        onChange={e => setHeaderCustom(e.target.value)}
                        placeholder="Custom header text"
                        style={{ ...inputStyle, height: 24, fontSize: 11 }}
                      />
                    )}
                  </div>
                )}
              </div>
              {/* Footer */}
              <div style={{ flex: 1 }}>
                <label style={checkboxRowStyle}>
                  <input
                    type="checkbox"
                    checked={enableFooter}
                    onChange={e => setEnableFooter(e.target.checked)}
                  />
                  Footer
                </label>
                {enableFooter && (
                  <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 4 }}>
                    <select
                      aria-label="Footer content"
                      value={footerOption}
                      onChange={e => setFooterOption(e.target.value as HFOption)}
                      style={{ ...selectStyle, height: 24, fontSize: 11 }}
                    >
                      <option value="date">Date</option>
                      <option value="sheetName">Sheet Name</option>
                      <option value="customText">Custom Text</option>
                    </select>
                    {footerOption === "customText" && (
                      <input
                        type="text"
                        value={footerCustom}
                        onChange={e => setFooterCustom(e.target.value)}
                        placeholder="Custom footer text"
                        style={{ ...inputStyle, height: 24, fontSize: 11 }}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ===== Display Options ===== */}
          <div>
            <div style={sectionTitleStyle}>Display Options</div>
            <div style={{ display: "flex", gap: 16 }}>
              <label style={checkboxRowStyle}>
                <input
                  type="checkbox"
                  checked={printGridlines}
                  onChange={e => setPrintGridlines(e.target.checked)}
                />
                Gridlines
              </label>
              <label style={checkboxRowStyle}>
                <input
                  type="checkbox"
                  checked={printRowColHeaders}
                  onChange={e => setPrintRowColHeaders(e.target.checked)}
                />
                Row & Column Headers
              </label>
            </div>
          </div>

          {/* ===== Scaling ===== */}
          <div>
            <div style={sectionTitleStyle}>Scale</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {([
                { mode: "custom" as ScaleMode, label: "Custom %" },
                { mode: "fitWidth" as ScaleMode, label: "Fit to page width" },
              ]).map(({ mode, label }) => (
                <button
                  key={mode}
                  onClick={() => setScaleMode(mode)}
                  style={{
                    ...btnBase,
                    height: 26,
                    padding: "0 10px",
                    fontSize: 11,
                    background: scaleMode === mode ? "var(--fs-accent)" : "var(--fs-surface)",
                    color: scaleMode === mode ? "var(--fs-accent-foreground)" : "var(--fs-text)",
                    border: `1px solid ${scaleMode === mode ? "var(--fs-accent)" : "var(--fs-border)"}`,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {scaleMode === "custom" && (
              <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  aria-label="Print scale percentage slider"
                  type="range"
                  min={10}
                  max={400}
                  value={scalePct}
                  onChange={e => setScalePct(parseInt(e.target.value))}
                  style={{ flex: 1 }}
                />
                <input
                  aria-label="Print scale percentage"
                  type="number"
                  min={10}
                  max={400}
                  value={scalePct}
                  onChange={e => setScalePct(Math.max(10, Math.min(400, parseInt(e.target.value) || 100)))}
                  style={{ ...inputStyle, width: 60, textAlign: "center" }}
                />
                <span style={{ fontSize: 11, color: "var(--fs-text-muted)" }}>%</span>
              </div>
            )}
          </div>

          {/* ===== Page Break Preview ===== */}
          <div
            style={{
              background: "var(--fs-surface)",
              border: "1px solid var(--fs-border)",
              borderRadius: 4,
              padding: "8px 12px",
              fontSize: 11,
              color: "var(--fs-text-secondary)",
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 4, color: "var(--fs-text)" }}>Page Break Preview</div>
            <div>Page size: {pageW.toFixed(2)}" x {pageH.toFixed(2)}" ({orientation})</div>
            <div>Printable area: {printableW.toFixed(2)}" x {printableH.toFixed(2)}"</div>
            <div>Data range: {colToLetter(0)}1:{colToLetter(maxC)}{maxR + 1} ({maxR + 1} rows, {maxC + 1} cols)</div>
            <div style={{ marginTop: 4, fontWeight: 600, color: "var(--fs-accent)" }}>
              Estimated: {pageBreakInfo.totalPages} page{pageBreakInfo.totalPages !== 1 ? "s" : ""} ({pageBreakInfo.pagesWide} wide x {pageBreakInfo.pagesTall} tall)
            </div>
          </div>

          {/* ===== Action Buttons ===== */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <button
              onClick={onClose}
              style={{
                ...btnBase,
                background: "var(--fs-surface)",
                color: "var(--fs-text)",
                border: "1px solid var(--fs-border)",
              }}
            >
              Cancel
            </button>
            <button
              onClick={handlePrint}
              style={{
                ...btnBase,
                background: "var(--fs-accent)",
                color: "var(--fs-accent-foreground)",
              }}
            >
              Print
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
