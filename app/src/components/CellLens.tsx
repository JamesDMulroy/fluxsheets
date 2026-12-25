import { useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { toA1, cellKey } from "../lib/cellUtils";
import { formatCellValue } from "../lib/numberFormat";
import { getValidationRule } from "../lib/dataValidation";
import type { CellStyle, CellValue } from "../types";
import { X, Combine } from "../lib/icons";

/**
 * Cell Lens — FluxSheets' signature data-instrument surface.
 *
 * A collapsible right-side inspector that reads the LIVE formula dependency graph
 * (via sheetStore.tracePrecedents / traceDependents, which walk the existing
 * topological dependency graph in formulaEngine.ts) and surfaces, for the active
 * cell/range: ref, type, value, format, validation, source, and — most importantly —
 * its precedents and dependents as navigable chips. The on-grid jade lineage trace
 * (DependencyTraceOverlay) is the visual half of the same reading.
 */

function keyToA1(key: string): string {
  const [r, c] = key.split(",").map(Number);
  return toA1(r, c);
}

/** Collapse a flat list of "r,c" keys into A1 chips, de-duplicated + capped. */
function refChips(keys: string[], limit = 60): { display: string[]; more: number } {
  const seen = new Set<string>();
  const display: string[] = [];
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    if (display.length < limit) display.push(k);
  }
  return { display, more: Math.max(0, seen.size - display.length) };
}

function cellType(cell: { value: CellValue; formula?: string; computedValue?: CellValue } | undefined): string {
  if (!cell) return "Blank";
  if (cell.formula) return "Formula";
  const v = cell.value;
  if (v === null || v === undefined || v === "") return "Blank";
  if (typeof v === "number") return "Number";
  if (typeof v === "boolean") return "Boolean";
  return "Text";
}

export function CellLens() {
  const toggleCellLens = useAppStore(s => s.toggleCellLens);
  const isDirty = useAppStore(s => s.isDirty);
  const hasFile = useAppStore(s => !!s.filePath);

  const active = useSheetStore(s => s.selection.active);
  const ranges = useSheetStore(s => s.selection.ranges);
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const styles = useSheetStore(s => s.styles);
  const setActive = useSheetStore(s => s.setActive);

  const sheet = sheets.find(sh => sh.id === activeSheetId) ?? sheets[0];
  const key = cellKey(active.row, active.col);
  const cell = sheet.cells.get(key);
  const style: CellStyle | undefined = cell?.styleIndex != null ? styles[cell.styleIndex] : undefined;
  const ref = toA1(active.row, active.col);

  // Read the live dependency graph. tracePrecedents parses the active cell's AST;
  // traceDependents scans the built dependency graph for cells referencing this one.
  const { precedents, dependents, directDeps } = useMemo(() => {
    const st = useSheetStore.getState();
    const deep = st.traceDependentsDeep(active.row, active.col);
    return {
      precedents: cell?.formula ? st.tracePrecedents(active.row, active.col) : [],
      // Direct first, then transitive — so the closest lineage leads the chip list.
      dependents: [...deep.direct, ...deep.indirect],
      directDeps: new Set(deep.direct),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.row, active.col, sheet, cell?.formula]);

  const precChips = refChips(precedents);
  const depChips = refChips(dependents);
  const indirectCount = dependents.length - directDeps.size;

  const type = cellType(cell);
  const computed = cell ? (cell.formula ? cell.computedValue ?? null : cell.value) : null;
  const displayValue = formatCellValue(computed, style?.numberFormat);
  const valRule = getValidationRule(sheet, active.row, active.col);

  // Multi-cell selection stats read from the shared selection summary.
  const range = ranges[0];
  const rangeSize = range
    ? (Math.abs(range.end.row - range.start.row) + 1) * (Math.abs(range.end.col - range.start.col) + 1)
    : 1;

  // Source inference from cell shape.
  const source = cell?.formula
    ? "Formula"
    : cell?.hyperlink
    ? "Linked"
    : cell?.value != null && cell?.value !== ""
    ? "Manual entry"
    : "—";

  return (
    <aside
      aria-label="Cell Lens inspector"
      style={{
        width: 264,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--fs-surface)",
        borderLeft: "1px solid var(--fs-border)",
        overflowY: "auto",
        fontSize: 12,
        color: "var(--fs-text)",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 12px 8px",
          borderBottom: "1px solid var(--fs-border)",
          position: "sticky",
          top: 0,
          background: "var(--fs-surface)",
          zIndex: 1,
        }}
      >
        <Combine size={15} style={{ color: "var(--fs-accent)" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 9.5, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--fs-text-muted)", fontWeight: 600 }}>
            Cell Lens
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--fs-accent)", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>
            {rangeSize > 1 ? `${toA1(range.start.row, range.start.col)}:${toA1(range.end.row, range.end.col)}` : ref}
          </div>
        </div>
        <button
          onClick={toggleCellLens}
          title="Close Cell Lens"
          aria-label="Close Cell Lens"
          style={{
            width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center",
            border: "1px solid var(--fs-border)", borderRadius: 4, background: "transparent",
            color: "var(--fs-text-muted)", cursor: "pointer",
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = "var(--fs-accent)"; }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = "var(--fs-border)"; }}
        >
          <X size={13} />
        </button>
      </div>

      {/* Formula card (formula cells only) */}
      {cell?.formula && (
        <div style={{ padding: "10px 12px 4px" }}>
          <div
            style={{
              border: "1px solid var(--fs-accent)",
              borderRadius: 6,
              background: "rgba(22,160,109,0.08)",
              padding: "8px 10px",
              fontFamily: "Consolas, 'SF Mono', monospace",
              fontSize: 12,
              lineHeight: 1.5,
              wordBreak: "break-word",
            }}
          >
            <span style={{ color: "var(--fs-accent)", fontWeight: 700 }}>{ref}</span>
            <span style={{ color: "var(--fs-text-muted)" }}> = </span>
            <span style={{ color: "var(--fs-text)" }}>{cell.formula}</span>
            <div style={{ marginTop: 4, fontSize: 11, color: "var(--fs-text-secondary)" }}>
              → {displayValue === "" ? "(empty)" : displayValue}
            </div>
          </div>
        </div>
      )}

      {/* Property rows */}
      <div style={{ padding: "6px 12px" }}>
        <Row label="Type" value={rangeSize > 1 ? `Range · ${rangeSize} cells` : type} />
        {rangeSize === 1 && <Row label="Value" value={displayValue === "" ? "—" : displayValue} mono />}
        <Row label="Format" value={style?.numberFormat || "General"} mono />
        <Row label="Validation" value={valRule ? capitalize(valRule.type) : "None"} />
        <Row label="Source" value={source} />
        <Row label="Status" value={isDirty ? "Local · unsaved" : hasFile ? "Saved" : "Local"} />
      </div>

      {/* Dependency trace */}
      <RefSection
        title="Precedents"
        subtitle="cells this formula reads"
        keys={precChips.display}
        more={precChips.more}
        total={precedents.length}
        tone="precedent"
        onNavigate={(r, c) => setActive(r, c)}
      />
      <RefSection
        title="Dependents"
        subtitle={indirectCount > 0 ? `${directDeps.size} direct · ${indirectCount} indirect` : "formulas that read this cell"}
        keys={depChips.display}
        more={depChips.more}
        total={dependents.length}
        tone="dependent"
        strongKeys={directDeps}
        onNavigate={(r, c) => setActive(r, c)}
      />

      {/* Legend */}
      <div style={{ marginTop: "auto", padding: "10px 12px", borderTop: "1px solid var(--fs-border)", display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 12, borderRadius: 2, background: "rgba(22,160,109,0.22)", border: "1px solid rgba(22,160,109,0.5)", flexShrink: 0 }} />
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>precedent (feeds this cell)</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 12, borderRadius: 2, background: "transparent", border: "2px solid var(--fs-accent)", flexShrink: 0 }} />
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>precedent range (outlined)</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 12, borderRadius: 2, background: "transparent", border: "1.5px dashed var(--fs-accent)", flexShrink: 0 }} />
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>direct dependent</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 12, borderRadius: 2, background: "transparent", border: "1px dashed rgba(22,160,109,0.4)", flexShrink: 0 }} />
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>indirect (transitive)</span>
        </div>
        {/* Directional trace legend — mirrors the on-grid connector arrows. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, flexShrink: 0, display: "flex", alignItems: "center" }}>
            <svg width="16" height="8" aria-hidden>
              <line x1="1" y1="4" x2="12" y2="4" stroke="var(--fs-accent)" strokeWidth="1.25" />
              <path d="M11,1 L15,4 L11,7 Z" fill="var(--fs-accent)" />
            </svg>
          </span>
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>upstream trace (feeds in)</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, flexShrink: 0, display: "flex", alignItems: "center" }}>
            <svg width="16" height="8" aria-hidden>
              <line x1="1" y1="4" x2="12" y2="4" stroke="rgba(22,160,109,0.5)" strokeWidth="1.25" strokeDasharray="3 2.5" />
              <path d="M11,1 L15,4 L11,7 Z" fill="rgba(22,160,109,0.6)" />
            </svg>
          </span>
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>downstream trace (reads out)</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 12, borderRadius: 2, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 8, fontStyle: "italic", fontFamily: "Cambria, Georgia, serif", fontWeight: 700, color: "var(--fs-accent-on-tint)", background: "rgba(22,160,109,0.10)", border: "0.5px solid rgba(22,160,109,0.3)", flexShrink: 0 }}>fx</span>
          <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)" }}>formula cell</span>
        </div>
      </div>
    </aside>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, padding: "4px 0", borderBottom: "1px solid var(--fs-grid-line)" }}>
      <span style={{ fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--fs-text-muted)", flexShrink: 0 }}>{label}</span>
      <span
        style={{
          fontSize: 12,
          color: "var(--fs-text-secondary)",
          textAlign: "right",
          fontFamily: mono ? "Consolas, monospace" : undefined,
          fontVariantNumeric: mono ? "tabular-nums" : undefined,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

function RefSection({
  title, subtitle, keys, more, total, tone, onNavigate, strongKeys,
}: {
  title: string; subtitle: string; keys: string[]; more: number; total: number;
  tone: "precedent" | "dependent"; onNavigate: (row: number, col: number) => void;
  strongKeys?: Set<string>;
}) {
  const accent = tone === "precedent";
  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--fs-border)" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--fs-text-secondary)", fontWeight: 600 }}>{title}</span>
        <span
          style={{
            fontSize: 10, fontWeight: 700, fontVariantNumeric: "tabular-nums",
            color: total > 0 ? "var(--fs-accent)" : "var(--fs-text-muted)",
            background: total > 0 ? "rgba(22,160,109,0.12)" : "transparent",
            borderRadius: 3, padding: "0 5px", minWidth: 16, textAlign: "center",
          }}
        >
          {total}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 9.5, color: "var(--fs-text-muted)" }}>{subtitle}</span>
      </div>
      {total === 0 ? (
        <div style={{ fontSize: 11, color: "var(--fs-text-muted)", fontStyle: "italic" }}>none</div>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {keys.map(k => {
            const [r, c] = k.split(",").map(Number);
            // Precedent chips are solid; dependent chips are dashed. Within dependents,
            // direct (strongKeys) read strongly, transitive/indirect read fainter.
            const strong = accent || !strongKeys || strongKeys.has(k);
            const restBg = accent ? "rgba(22,160,109,0.1)" : "transparent";
            const restBorder = accent
              ? "1px solid rgba(22,160,109,0.4)"
              : strong
              ? "1px dashed rgba(22,160,109,0.6)"
              : "1px dashed rgba(22,160,109,0.3)";
            return (
              <button
                key={k}
                onClick={() => onNavigate(r, c)}
                title={`Go to ${keyToA1(k)}${!accent && !strong ? " (indirect)" : ""}`}
                style={{
                  fontSize: 11, fontVariantNumeric: "tabular-nums", fontFamily: "Consolas, monospace",
                  padding: "1px 6px", borderRadius: 3, cursor: "pointer",
                  border: restBorder,
                  background: restBg,
                  color: strong ? "var(--fs-text-secondary)" : "var(--fs-text-muted)",
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "var(--fs-accent)"; (e.currentTarget as HTMLElement).style.color = "var(--fs-accent-foreground)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = restBg; (e.currentTarget as HTMLElement).style.color = strong ? "var(--fs-text-secondary)" : "var(--fs-text-muted)"; }}
              >
                {keyToA1(k)}
              </button>
            );
          })}
          {more > 0 && (
            <span style={{ fontSize: 10.5, color: "var(--fs-text-muted)", alignSelf: "center" }}>+{more} more</span>
          )}
        </div>
      )}
    </div>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
