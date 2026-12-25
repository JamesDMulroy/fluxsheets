import { useMemo, type JSX } from "react";
import { useSheetStore } from "../store/sheetStore";
import { colLeft, rowTop, getColWidth, getRowHeight, toA1 } from "../lib/cellUtils";
import type { Sheet } from "../types";
import { ROW_HEADER_WIDTH, COL_HEADER_HEIGHT } from "../types";

interface Props {
  sheet: Sheet;
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
}

/**
 * On-grid dependency lineage trace — the visual half of the Cell Lens.
 *
 * Reads the SAME live dependency graph the recalculator uses. It does NOT reimplement
 * the graph — it renders it:
 *   • precedent cells (cells the active formula reads)        → faint jade fill + hairline
 *   • precedent RANGES (e.g. A1:A5 from SUM(A1:A5))           → ONE crisp jade bounding
 *                                                               outline + corner label
 *                                                               (a one-shot pulse on select)
 *   • DIRECT dependents (formulas that read the active cell)  → solid dashed jade border
 *   • INDIRECT dependents (transitive closure, reached via    → lighter dashed border
 *     other formulas — from traceDependentsDeep)
 *   • every formula cell in view                              → a subtle "fx" origin badge
 *
 * Rendered inside the scroll spacer beneath the selection overlay so the active-cell
 * square and selection always draw on top.
 */
const MAX_TRACE_CELLS = 600;
const MAX_FX_BADGES = 400;
const JADE = "22,160,109";

/** One-shot pulse keyframes + reduced-motion opt-out, injected once. */
const PULSE_STYLE = `
@keyframes fsDepRangePulse {
  0%   { box-shadow: 0 0 0 0 rgba(${JADE},0.55), inset 0 0 0 0 rgba(${JADE},0.30); }
  60%  { box-shadow: 0 0 0 6px rgba(${JADE},0), inset 0 0 0 2px rgba(${JADE},0.14); }
  100% { box-shadow: 0 0 0 0 rgba(${JADE},0), inset 0 0 0 0 rgba(${JADE},0); }
}
.fs-dep-range { animation: fsDepRangePulse 0.62s cubic-bezier(0.16,1,0.3,1) 1; }
@media (prefers-reduced-motion: reduce) {
  .fs-dep-range { animation: none; }
}
`;

export function DependencyTraceOverlay({ sheet, scrollLeft, scrollTop, viewportWidth, viewportHeight }: Props) {
  const active = useSheetStore(s => s.selection.active);
  // Subscribe to the sheets array so the trace refreshes when formulas change.
  const sheets = useSheetStore(s => s.sheets);

  const { precedents, precedentRanges, directDeps, indirectDeps } = useMemo(() => {
    const st = useSheetStore.getState();
    const cell = sheet.cells.get(`${active.row},${active.col}`);
    const deep = st.traceDependentsDeep(active.row, active.col);
    return {
      precedents: cell?.formula ? st.tracePrecedents(active.row, active.col) : [],
      precedentRanges: cell?.formula ? st.tracePrecedentRanges(active.row, active.col) : [],
      directDeps: deep.direct,
      indirectDeps: deep.indirect,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.row, active.col, sheet, sheets]);

  // Pixel rect for a single cell, viewport-culled. Returns null if fully off-screen.
  const cellRect = (r: number, c: number) => {
    const x = colLeft(sheet, c) - scrollLeft + ROW_HEADER_WIDTH;
    const y = rowTop(sheet, r) - scrollTop + COL_HEADER_HEIGHT;
    const w = getColWidth(sheet, c);
    const h = getRowHeight(sheet, r);
    if (x + w < ROW_HEADER_WIDTH || y + h < COL_HEADER_HEIGHT) return null;
    if (x > ROW_HEADER_WIDTH + viewportWidth || y > COL_HEADER_HEIGHT + viewportHeight) return null;
    return { x, y, w, h };
  };

  // "fx" origin badge on every formula cell in view — makes formula cells identifiable
  // at a glance without opening the Lens. Sparse-map scan, viewport-culled + capped.
  const fxBadges = useMemo(() => {
    const out: JSX.Element[] = [];
    for (const [key, cell] of sheet.cells) {
      if (!cell.formula) continue;
      if (out.length >= MAX_FX_BADGES) break;
      const [r, c] = key.split(",").map(Number);
      const rect = cellRect(r, c);
      if (!rect) continue;
      out.push(
        <div
          key={`fx-${key}`}
          aria-hidden
          style={{
            position: "absolute",
            left: rect.x + rect.w - 15,
            top: rect.y + 1,
            height: 9,
            padding: "0 2px",
            display: "flex",
            alignItems: "center",
            fontSize: 7,
            lineHeight: 1,
            fontStyle: "italic",
            fontFamily: "Cambria, Georgia, serif",
            fontWeight: 700,
            letterSpacing: "-0.02em",
            color: `rgb(${JADE})`,
            background: `rgba(${JADE},0.10)`,
            border: `0.5px solid rgba(${JADE},0.30)`,
            borderRadius: 2,
            pointerEvents: "none",
            userSelect: "none",
            zIndex: 3,
          }}
        >
          fx
        </div>
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, sheets, scrollLeft, scrollTop, viewportWidth, viewportHeight]);

  const hasTrace =
    precedents.length > 0 || directDeps.length > 0 || indirectDeps.length > 0;

  if (fxBadges.length === 0 && !hasTrace) return null;

  const renderTraceCell = (key: string, kind: "precedent" | "direct" | "indirect") => {
    const [r, c] = key.split(",").map(Number);
    if (r === active.row && c === active.col) return null; // never trace self
    const rect = cellRect(r, c);
    if (!rect) return null;
    const style: React.CSSProperties = {
      position: "absolute",
      left: rect.x,
      top: rect.y,
      width: rect.w,
      height: rect.h,
      pointerEvents: "none",
      boxSizing: "border-box",
      zIndex: 4,
    };
    if (kind === "precedent") {
      style.background = `rgba(${JADE},0.10)`;
      style.border = `1px solid rgba(${JADE},0.42)`;
    } else if (kind === "direct") {
      style.border = `1.5px dashed rgb(${JADE})`;
    } else {
      // indirect / transitive — lighter, subtler
      style.border = `1px dashed rgba(${JADE},0.42)`;
    }
    return <div key={`${kind}-${key}`} style={style} />;
  };

  // A crisp bounding outline around each precedent RANGE (the "wow" for large ranges),
  // with a tiny A1:A5 label at the top-left corner and a one-shot select pulse.
  const renderRangeOutline = (
    range: { start: { row: number; col: number }; end: { row: number; col: number } },
    idx: number
  ) => {
    const { start, end } = range;
    const x1 = colLeft(sheet, start.col) - scrollLeft + ROW_HEADER_WIDTH;
    const y1 = rowTop(sheet, start.row) - scrollTop + COL_HEADER_HEIGHT;
    const x2 = colLeft(sheet, end.col) + getColWidth(sheet, end.col) - scrollLeft + ROW_HEADER_WIDTH;
    const y2 = rowTop(sheet, end.row) + getRowHeight(sheet, end.row) - scrollTop + COL_HEADER_HEIGHT;
    // Cull if the whole box is off-screen.
    if (x2 < ROW_HEADER_WIDTH || y2 < COL_HEADER_HEIGHT) return null;
    if (x1 > ROW_HEADER_WIDTH + viewportWidth || y1 > COL_HEADER_HEIGHT + viewportHeight) return null;

    const label = `${toA1(start.row, start.col)}:${toA1(end.row, end.col)}`;
    // Clamp to the visible grid so the label stays reachable when scrolled off the top/left.
    const clampedY = Math.max(y1, COL_HEADER_HEIGHT);
    const labelInside = y1 < COL_HEADER_HEIGHT + 13; // near top → no room above, tuck inside
    // Anchor the label to the range's TOP-RIGHT so it clears left-aligned cell content
    // (numbers/text) when it has to sit inside the box.
    const labelRight = Math.min(x2, ROW_HEADER_WIDTH + viewportWidth) - 2;

    return (
      <div key={`range-${idx}`} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", zIndex: 5 }}>
        {/* Bounding outline — keyed by active cell so the pulse replays on each new selection */}
        <div
          key={`range-box-${active.row}-${active.col}-${idx}`}
          className="fs-dep-range"
          style={{
            position: "absolute",
            left: x1,
            top: y1,
            width: Math.max(2, x2 - x1),
            height: Math.max(2, y2 - y1),
            border: `2px solid rgb(${JADE})`,
            borderRadius: 3,
            boxSizing: "border-box",
          }}
        />
        {/* Corner label — pinned to the range's top-right */}
        <div
          style={{
            position: "absolute",
            left: labelRight,
            top: labelInside ? clampedY + 1 : clampedY - 12,
            transform: "translateX(-100%)",
            height: 12,
            padding: "0 4px",
            display: "flex",
            alignItems: "center",
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: "0.02em",
            fontFamily: "Consolas, 'SF Mono', monospace",
            fontVariantNumeric: "tabular-nums",
            color: "var(--fs-accent-foreground)",
            background: `rgb(${JADE})`,
            borderRadius: 2,
            whiteSpace: "nowrap",
            boxShadow: "0 1px 2px rgba(0,0,0,0.25)",
          }}
        >
          {label}
        </div>
      </div>
    );
  };

  // ── Directional trace paths ────────────────────────────────
  // Thin jade connectors that make lineage DIRECTION legible: UPSTREAM links feed the
  // precedent sources INTO the active cell (solid line, arrow lands on the formula), and
  // DOWNSTREAM links read the active cell OUT to the formulas that depend on it (dashed,
  // lighter, arrow lands on the dependent). Straight, crisp, viewport-culled and capped.
  // Anchors come from the SAME precedents / precedentRanges / directDeps computed above —
  // the paths just draw the existing graph, they don't re-walk it.
  const UP_CAP = 10;
  const DOWN_CAP = 24;

  const cellCenter = (r: number, c: number) => {
    const rect = cellRect(r, c);
    return rect ? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 } : null;
  };
  const activeCenter = cellCenter(active.row, active.col);
  const activeHalf = getRowHeight(sheet, active.row) / 2 + 3;

  const inRanges = (r: number, c: number) =>
    precedentRanges.some(rg => r >= rg.start.row && r <= rg.end.row && c >= rg.start.col && c <= rg.end.col);

  const rangeCenter = (rg: { start: { row: number; col: number }; end: { row: number; col: number } }) => {
    const x1 = colLeft(sheet, rg.start.col) - scrollLeft + ROW_HEADER_WIDTH;
    const y1 = rowTop(sheet, rg.start.row) - scrollTop + COL_HEADER_HEIGHT;
    const x2 = colLeft(sheet, rg.end.col) + getColWidth(sheet, rg.end.col) - scrollLeft + ROW_HEADER_WIDTH;
    const y2 = rowTop(sheet, rg.end.row) + getRowHeight(sheet, rg.end.row) - scrollTop + COL_HEADER_HEIGHT;
    const onScreen = x2 >= ROW_HEADER_WIDTH && y2 >= COL_HEADER_HEIGHT
      && x1 <= ROW_HEADER_WIDTH + viewportWidth && y1 <= COL_HEADER_HEIGHT + viewportHeight;
    if (!onScreen) return null;
    // Clamp the anchor into the visible grid so the connector stays attached when the
    // range is partly scrolled off the top/left.
    return {
      x: Math.min(Math.max((x1 + x2) / 2, ROW_HEADER_WIDTH), ROW_HEADER_WIDTH + viewportWidth),
      y: Math.min(Math.max((y1 + y2) / 2, COL_HEADER_HEIGHT), COL_HEADER_HEIGHT + viewportHeight),
    };
  };

  const shorten = (from: { x: number; y: number }, to: { x: number; y: number }, pad: number) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: to.x - (dx / len) * pad, y: to.y - (dy / len) * pad };
  };

  const upstream: { x: number; y: number }[] = [];
  const downstream: { x: number; y: number; pad: number }[] = [];
  if (activeCenter) {
    // Precedent RANGE centers first (high-signal), then standalone precedent cells.
    for (const rg of precedentRanges) {
      if (upstream.length >= UP_CAP) break;
      const ctr = rangeCenter(rg);
      if (ctr) upstream.push(ctr);
    }
    for (const k of precedents) {
      if (upstream.length >= UP_CAP) break;
      const [r, c] = k.split(",").map(Number);
      if (inRanges(r, c)) continue;
      const ctr = cellCenter(r, c);
      if (ctr) upstream.push(ctr);
    }
    // Direct dependents only — indirect dependents keep their dashed borders (no path),
    // which keeps the downstream fan readable instead of a hairball.
    for (const k of directDeps) {
      if (downstream.length >= DOWN_CAP) break;
      const [r, c] = k.split(",").map(Number);
      if (r === active.row && c === active.col) continue;
      const ctr = cellCenter(r, c);
      if (ctr) downstream.push({ ...ctr, pad: getRowHeight(sheet, r) / 2 + 3 });
    }
  }
  const hasPaths = activeCenter != null && (upstream.length > 0 || downstream.length > 0);

  const precSet = new Set(precedents);
  const directSet = new Set(directDeps);
  return (
    <>
      <style>{PULSE_STYLE}</style>
      {/* Directional trace connectors (upstream feeds in · downstream reads out) */}
      {hasPaths && (
        <svg
          aria-hidden
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: ROW_HEADER_WIDTH + viewportWidth,
            height: COL_HEADER_HEIGHT + viewportHeight,
            pointerEvents: "none",
            overflow: "visible",
            zIndex: 5,
          }}
        >
          <defs>
            <marker id="fs-arrow-up" markerWidth="7" markerHeight="7" refX="5.4" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" fill={`rgb(${JADE})`} />
            </marker>
            <marker id="fs-arrow-down" markerWidth="7" markerHeight="7" refX="5.4" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" fill={`rgba(${JADE},0.62)`} />
            </marker>
          </defs>
          {upstream.map((s, i) => {
            const e = shorten(s, activeCenter!, activeHalf);
            return (
              <line
                key={`up-${i}`}
                x1={s.x} y1={s.y} x2={e.x} y2={e.y}
                stroke={`rgba(${JADE},0.85)`}
                strokeWidth={1.25}
                strokeLinecap="round"
                markerEnd="url(#fs-arrow-up)"
              />
            );
          })}
          {downstream.map((d, i) => {
            const e = shorten(activeCenter!, d, d.pad);
            return (
              <line
                key={`down-${i}`}
                x1={activeCenter!.x} y1={activeCenter!.y} x2={e.x} y2={e.y}
                stroke={`rgba(${JADE},0.48)`}
                strokeWidth={1.25}
                strokeDasharray="3 2.5"
                strokeLinecap="round"
                markerEnd="url(#fs-arrow-down)"
              />
            );
          })}
        </svg>
      )}
      {/* fx origin badges (all visible formula cells) */}
      {fxBadges}
      {/* Precedent per-cell fills */}
      {precedents.slice(0, MAX_TRACE_CELLS).map(k => renderTraceCell(k, "precedent"))}
      {/* Precedent range bounding outlines (drawn over the fills) */}
      {precedentRanges.map((rg, i) => renderRangeOutline(rg, i))}
      {/* Direct dependents — a precedent that is also a dependent keeps precedent styling. */}
      {directDeps.slice(0, MAX_TRACE_CELLS).filter(k => !precSet.has(k)).map(k => renderTraceCell(k, "direct"))}
      {/* Indirect (transitive) dependents — lighter */}
      {indirectDeps
        .slice(0, MAX_TRACE_CELLS)
        .filter(k => !precSet.has(k) && !directSet.has(k))
        .map(k => renderTraceCell(k, "indirect"))}
    </>
  );
}
