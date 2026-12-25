import React, { useRef, useCallback } from "react";
import { colToLetter, getColWidth } from "../lib/cellUtils";
import { useSheetStore } from "../store/sheetStore";
import type { Sheet } from "../types";
import { COL_HEADER_HEIGHT, ROW_HEADER_WIDTH } from "../types";

interface ColumnHeaderProps {
  sheet: Sheet;
  scrollLeft: number;
  firstCol: number;
  visibleCols: number;
  viewportWidth: number;
}

export const ColumnHeader = React.memo(function ColumnHeader({ sheet, scrollLeft, firstCol, visibleCols, viewportWidth }: ColumnHeaderProps) {
  const resizeCol = useSheetStore(s => s.resizeCol);
  const autoFitCol = useSheetStore(s => s.autoFitCol);
  const sortColumn = useSheetStore(s => s.sortColumn);
  const setActive = useSheetStore(s => s.setActive);
  const activeCol = useSheetStore(s => s.selection.active.col);

  const resizingRef = useRef<{ col: number; startX: number; startWidth: number } | null>(null);

  const handleResizeStart = useCallback((col: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startWidth = getColWidth(sheet, col);
    resizingRef.current = { col, startX: e.clientX, startWidth };

    const handleMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = ev.clientX - resizingRef.current.startX;
      resizeCol(resizingRef.current.col, resizingRef.current.startWidth + delta);
    };
    const handleUp = () => {
      resizingRef.current = null;
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  }, [sheet, resizeCol]);

  // Build column headers
  const headers: { col: number; x: number; width: number }[] = [];
  let x = ROW_HEADER_WIDTH;

  // Calculate starting x for firstCol
  let startX = 0;
  for (let c = 0; c < firstCol; c++) startX += getColWidth(sheet, c);
  x = ROW_HEADER_WIDTH - (scrollLeft - startX + (startX - scrollLeft));
  // Simpler: just offset from scroll
  x = ROW_HEADER_WIDTH;
  let accX = 0;
  for (let c = 0; c < firstCol; c++) accX += getColWidth(sheet, c);
  const offsetX = accX - scrollLeft;

  for (let i = 0; i < visibleCols; i++) {
    const c = firstCol + i;
    const w = getColWidth(sheet, c);
    let cx = ROW_HEADER_WIDTH;
    let acc = 0;
    for (let cc = 0; cc < c; cc++) acc += getColWidth(sheet, cc);
    cx = ROW_HEADER_WIDTH + acc - scrollLeft;

    if (cx + w >= ROW_HEADER_WIDTH && cx < ROW_HEADER_WIDTH + viewportWidth) {
      headers.push({ col: c, x: cx, width: w });
    }
  }

  void x;
  void offsetX;

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: COL_HEADER_HEIGHT,
        background: "var(--fs-header-bg)",
        borderBottom: "1px solid var(--fs-border)",
        zIndex: 20,
        overflow: "hidden",
      }}
    >
      {/* Corner cell */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: ROW_HEADER_WIDTH,
          height: COL_HEADER_HEIGHT,
          background: "var(--fs-header-bg)",
          borderRight: "1px solid var(--fs-border)",
          borderBottom: "1px solid var(--fs-border)",
          zIndex: 25,
        }}
      />

      {headers.map(({ col, x, width }) => (
        <div
          key={col}
          onClick={() => setActive(0, col)}
          onContextMenu={(e) => {
            e.preventDefault();
            sortColumn(col, true);
          }}
          style={{
            position: "absolute",
            left: x,
            top: 0,
            width,
            height: COL_HEADER_HEIGHT,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: col === activeCol ? 700 : 500,
            color: col === activeCol ? "var(--fs-accent)" : "var(--fs-header-text)",
            borderRight: "1px solid var(--fs-border)",
            cursor: "pointer",
            whiteSpace: "nowrap",
            overflow: "hidden",
          }}
        >
          {colToLetter(col)}
          {sheet.filterColumn === col && (
            <span style={{ marginLeft: 2, fontSize: 9 }}>▼</span>
          )}
          {sheet.frozenCols > 0 && col === sheet.frozenCols - 1 && (
            <div style={{
              position: "absolute", right: 0, top: 0, bottom: 0, width: 2,
              background: "var(--fs-accent, #16a06d)",
            }} />
          )}

          {/* Resize handle — double-click to auto-fit */}
          <div
            onMouseDown={(e) => handleResizeStart(col, e)}
            onDoubleClick={(e) => { e.stopPropagation(); autoFitCol(col); }}
            style={{
              position: "absolute",
              right: -2,
              top: 0,
              width: 5,
              height: "100%",
              cursor: "col-resize",
              zIndex: 30,
            }}
          />
        </div>
      ))}
    </div>
  );
});
