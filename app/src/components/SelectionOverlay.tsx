import { useSheetStore } from "../store/sheetStore";
import { normalizeRange, colLeft, rowTop, getColWidth, getRowHeight } from "../lib/cellUtils";
import type { Sheet } from "../types";
import { ROW_HEADER_WIDTH, COL_HEADER_HEIGHT } from "../types";

export function isSelectionRectVisible(
  x: number, y: number, width: number, height: number,
  left: number, top: number, right: number, bottom: number,
): boolean {
  return x + width > left && y + height > top && x < right && y < bottom;
}

export function isActiveCellVisible(
  x: number, y: number, width: number, height: number,
  left: number, top: number, right: number, bottom: number,
): boolean {
  return isSelectionRectVisible(x, y, width, height, left, top, right, bottom);
}

interface SelectionOverlayProps {
  sheet: Sheet;
  scrollLeft: number;
  scrollTop: number;
}

export function SelectionOverlay({ sheet, scrollLeft, scrollTop }: SelectionOverlayProps) {
  const selection = useSheetStore(s => s.selection);

  return (
    <>
      {selection.ranges.map((range, i) => {
        const n = normalizeRange(range);
        const x = colLeft(sheet, n.start.col) - scrollLeft + ROW_HEADER_WIDTH;
        const y = rowTop(sheet, n.start.row) - scrollTop + COL_HEADER_HEIGHT;
        const w = colLeft(sheet, n.end.col + 1) - colLeft(sheet, n.start.col);
        const h = rowTop(sheet, n.end.row + 1) - rowTop(sheet, n.start.row);

        // Skip if entirely out of view
        if (!isSelectionRectVisible(x, y, w, h, ROW_HEADER_WIDTH, COL_HEADER_HEIGHT, window.innerWidth, window.innerHeight)) return null;

        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: Math.max(x, ROW_HEADER_WIDTH),
              top: Math.max(y, COL_HEADER_HEIGHT),
              width: w - Math.max(0, ROW_HEADER_WIDTH - x),
              height: h - Math.max(0, COL_HEADER_HEIGHT - y),
              background: "var(--fs-selection)",
              border: "2px solid var(--fs-selection-border)",
              pointerEvents: "none",
              zIndex: 5,
            }}
          />
        );
      })}

      {/* Active cell highlight */}
      <ActiveCellHighlight sheet={sheet} scrollLeft={scrollLeft} scrollTop={scrollTop} />

      {/* Fill handle */}
      <FillHandle sheet={sheet} scrollLeft={scrollLeft} scrollTop={scrollTop} />
    </>
  );
}

function ActiveCellHighlight({ sheet, scrollLeft, scrollTop }: SelectionOverlayProps) {
  const active = useSheetStore(s => s.selection.active);
  const x = colLeft(sheet, active.col) - scrollLeft + ROW_HEADER_WIDTH;
  const y = rowTop(sheet, active.row) - scrollTop + COL_HEADER_HEIGHT;
  const w = getColWidth(sheet, active.col);
  const h = getRowHeight(sheet, active.row);

  if (!isActiveCellVisible(x, y, w, h, ROW_HEADER_WIDTH, COL_HEADER_HEIGHT, window.innerWidth, window.innerHeight)) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        border: "2px solid var(--fs-accent)",
        pointerEvents: "none",
        zIndex: 6,
      }}
    />
  );
}

function FillHandle({ sheet, scrollLeft, scrollTop }: SelectionOverlayProps) {
  const selection = useSheetStore(s => s.selection);
  const range = selection.ranges[0];
  if (!range) return null;

  const n = normalizeRange(range);
  const x = colLeft(sheet, n.end.col + 1) - scrollLeft + ROW_HEADER_WIDTH - 3;
  const y = rowTop(sheet, n.end.row + 1) - scrollTop + COL_HEADER_HEIGHT - 3;

  if (x < ROW_HEADER_WIDTH || y < COL_HEADER_HEIGHT) return null;

  return (
    <div
      className="fill-handle"
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: 6,
        height: 6,
        background: "var(--fs-accent)",
        border: "1px solid var(--fs-bg)",
        cursor: "crosshair",
        zIndex: 7,
      }}
    />
  );
}
