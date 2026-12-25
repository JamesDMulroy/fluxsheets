import React, { useRef, useCallback } from "react";
import { getRowHeight, rowTop } from "../lib/cellUtils";
import { useSheetStore } from "../store/sheetStore";
import type { Sheet } from "../types";
import { ROW_HEADER_WIDTH, COL_HEADER_HEIGHT } from "../types";

interface RowHeaderProps {
  sheet: Sheet;
  scrollTop: number;
  firstRow: number;
  visibleRows: number;
  viewportHeight: number;
}

export const RowHeader = React.memo(function RowHeader({ sheet, scrollTop, firstRow, visibleRows, viewportHeight }: RowHeaderProps) {
  const resizeRow = useSheetStore(s => s.resizeRow);
  const autoFitRow = useSheetStore(s => s.autoFitRow);
  const setActive = useSheetStore(s => s.setActive);
  const activeRow = useSheetStore(s => s.selection.active.row);

  const resizingRef = useRef<{ row: number; startY: number; startHeight: number } | null>(null);

  const handleResizeStart = useCallback((row: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startHeight = getRowHeight(sheet, row);
    resizingRef.current = { row, startY: e.clientY, startHeight };

    const handleMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = ev.clientY - resizingRef.current.startY;
      resizeRow(resizingRef.current.row, resizingRef.current.startHeight + delta);
    };
    const handleUp = () => {
      resizingRef.current = null;
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  }, [sheet, resizeRow]);

  const headers: { row: number; y: number; height: number }[] = [];
  for (let i = 0; i < visibleRows; i++) {
    const r = firstRow + i;
    if (sheet.hiddenRows?.has(r)) continue;
    const h = getRowHeight(sheet, r);
    const y = rowTop(sheet, r) - scrollTop + COL_HEADER_HEIGHT;
    if (y + h >= COL_HEADER_HEIGHT && y < COL_HEADER_HEIGHT + viewportHeight) {
      headers.push({ row: r, y, height: h });
    }
  }

  return (
    <div
      style={{
        position: "absolute",
        top: COL_HEADER_HEIGHT,
        left: 0,
        width: ROW_HEADER_WIDTH,
        bottom: 0,
        background: "var(--fs-header-bg)",
        borderRight: "1px solid var(--fs-border)",
        zIndex: 20,
        overflow: "hidden",
      }}
    >
      {headers.map(({ row, y, height }) => (
        <div
          key={row}
          onClick={() => setActive(row, 0)}
          style={{
            position: "absolute",
            left: 0,
            top: y - COL_HEADER_HEIGHT,
            width: ROW_HEADER_WIDTH,
            height,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: row === activeRow ? 700 : 400,
            color: row === activeRow ? "var(--fs-accent)" : "var(--fs-header-text)",
            borderBottom: "1px solid var(--fs-border)",
            cursor: "pointer",
          }}
        >
          {row + 1}

          {sheet.frozenRows > 0 && row === sheet.frozenRows - 1 && (
            <div style={{
              position: "absolute", left: 0, right: 0, bottom: 0, height: 2,
              background: "var(--fs-accent, #16a06d)",
            }} />
          )}

          {/* Resize handle — double-click to auto-fit */}
          <div
            onMouseDown={(e) => handleResizeStart(row, e)}
            onDoubleClick={(e) => { e.stopPropagation(); autoFitRow(row); }}
            style={{
              position: "absolute",
              left: 0,
              bottom: -2,
              width: "100%",
              height: 5,
              cursor: "row-resize",
              zIndex: 30,
            }}
          />
        </div>
      ))}
    </div>
  );
});
