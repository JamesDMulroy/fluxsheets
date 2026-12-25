import { useRef, useCallback, useEffect, useState, useMemo, type JSX } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import {
  cellKey, getColWidth, getRowHeight, colLeft, rowTop,
  findFirstVisibleRow, findFirstVisibleCol,
  visibleRowCount, visibleColCount,
  maxUsedRow, maxUsedCol, colToLetter,
} from "../lib/cellUtils";
import { formatCellValue } from "../lib/numberFormat";
import { ColumnHeader } from "./ColumnHeader";
import { RowHeader } from "./RowHeader";
import { SelectionOverlay } from "./SelectionOverlay";
import { DependencyTraceOverlay } from "./DependencyTraceOverlay";
import { CalibrationPlate } from "./CalibrationPlate";
import { CellEditor } from "./CellEditor";
import ChartOverlay from "./ChartOverlay";
import SlicerContainer from "./SlicerContainer";
import { CommentTooltip } from "./CommentTooltip";
import type { CellStyle } from "../types";
import { getCFStyle, getDataBar, getColorScale, getIconSet } from "../lib/conditionalFormat";
import { getValidationRule, validateCell, getListItems } from "../lib/dataValidation";
import { DEFAULT_ROW_HEIGHT, ROW_HEADER_WIDTH, COL_HEADER_HEIGHT } from "../types";
import { isSafeLink } from "../lib/safeLink";
import { safeColor, safeImageSrc } from "../lib/htmlSafety";
import { consumeAnnouncements, announceCellFocus, calculateJump, type NavDirection } from "../lib/accessibilityEngine";

export function escapeActions(state: { formatPainterActive: boolean; isEditing: boolean }): Array<"cancelFormatPainter" | "cancelEdit"> {
  const actions: Array<"cancelFormatPainter" | "cancelEdit"> = [];
  if (state.formatPainterActive) actions.push("cancelFormatPainter");
  if (state.isEditing) actions.push("cancelEdit");
  return actions;
}

export function getSparklineExtrema(values: number[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

export function parseSparklinePayload(payload: string): { values: number[]; type: string; color: string } | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (!Array.isArray(value.values)) return null;
    const values = value.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const type = typeof value.type === "string" && ["line", "area", "bar", "winloss", "win-loss"].includes(value.type) ? value.type : "line";
    const color = safeColor(value.color) ?? "#16a06d";
    return { values, type, color };
  } catch {
    return null;
  }
}

function renderSparkline(data: { values: number[]; type: string; color: string }, w: number, h: number): JSX.Element {
  const { values, type, color } = data;
  if (values.length === 0) return <></>;
  const [min, max] = getSparklineExtrema(values);
  const range = max - min || 1;
  const pad = 1;

  if (type === "bar") {
    const barW = Math.max(1, (w - pad * 2) / values.length - 1);
    return (
      <g>
        {values.map((v, i) => {
          const barH = ((v - min) / range) * (h - pad * 2);
          const x = pad + i * ((w - pad * 2) / values.length);
          return <rect key={i} x={x} y={h - pad - barH} width={barW} height={barH} fill={color} opacity={0.8} rx={0.5} />;
        })}
      </g>
    );
  }
  if (type === "winloss" || type === "win-loss") {
    const barW = Math.max(1, (w - pad * 2) / values.length - 1);
    const halfH = (h - pad * 2) / 2;
    return (
      <g>
        {values.map((v, i) => {
          const x = pad + i * ((w - pad * 2) / values.length);
          const isWin = v > 0;
          const isLoss = v < 0;
          const y = isWin ? (h - pad - halfH) : (h - pad - 1);
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={barW}
              height={halfH}
              fill={isWin ? '#10b981' : isLoss ? '#ef4444' : '#9ca3af'}
              opacity={0.9}
              rx={0.5}
            />
          );
        })}
      </g>
    );
  }
  // Line or area
  const points = values.map((v, i) => {
    const x = pad + (i / Math.max(values.length - 1, 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / range) * (h - pad * 2);
    return { x, y };
  });
  const polyline = points.map(p => `${p.x},${p.y}`).join(" ");

  if (type === "area") {
    const areaPath = `M${points[0].x},${points[0].y} ${points.map(p => `L${p.x},${p.y}`).join(" ")} L${points[points.length - 1].x},${h - pad} L${points[0].x},${h - pad} Z`;
    return (
      <g>
        <path d={areaPath} fill={color} opacity={0.2} />
        <polyline points={polyline} fill="none" stroke={color} strokeWidth={1.2} />
      </g>
    );
  }

  // Default: line
  return (
    <g>
      <polyline points={polyline} fill="none" stroke={color} strokeWidth={1.2} />
      {values.length <= 20 && points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={1.5} fill={color} />
      ))}
    </g>
  );
}

export function SheetGrid() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [viewportHeight, setViewportHeight] = useState(600);

  // Subscribe to the sheets array (not activeSheet()) so the grid re-renders on
  // every cell mutation. Cell mutators mutate sheet.cells in place but replace the
  // sheets array reference via set({ sheets: [...] }); activeSheet() returns a stable
  // object ref, so subscribing to it left the grid stale after mutations that don't
  // also change selection/edit state (e.g. Replace All with no remaining matches).
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const sheet = sheets.find(sh => sh.id === activeSheetId) ?? sheets[0];
  const selection = useSheetStore(s => s.selection);
  const isEditing = useSheetStore(s => s.isEditing);
  const styles = useSheetStore(s => s.styles);
  const gridLines = useAppStore(s => s.settings.gridLines);
  const zoom = useAppStore(s => s.settings.zoom ?? 1.0);
  const showCellLens = useAppStore(s => s.showCellLens);

  const setActive = useSheetStore(s => s.setActive);
  const setSelection = useSheetStore(s => s.setSelection);
  const extendSelection = useSheetStore(s => s.extendSelection);
  const startEditing = useSheetStore(s => s.startEditing);
  const commitEdit = useSheetStore(s => s.commitEdit);
  const cancelEdit = useSheetStore(s => s.cancelEdit);
  const moveActive = useSheetStore(s => s.moveActive);
  const deleteCells = useSheetStore(s => s.deleteCells);
  const copy = useSheetStore(s => s.copy);
  const cut = useSheetStore(s => s.cut);
  const paste = useSheetStore(s => s.paste);
  const selectAll = useSheetStore(s => s.selectAll);
  const setDirty = useAppStore(s => s.setDirty);

  const setCellValue = useSheetStore(s => s.setCellValue);
  const formatPainterActive = useSheetStore(s => s.formatPainterActive);
  const applyFormatPainter = useSheetStore(s => s.applyFormatPainter);
  const cancelFormatPainter = useSheetStore(s => s.cancelFormatPainter);
  const [dropdown, setDropdown] = useState<{ row: number; col: number; x: number; y: number; items: string[] } | null>(null);
  const [commentHover, setCommentHover] = useState<{ row: number; col: number; x: number; y: number; comment: string } | null>(null);
  const commentHoverTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDragging = useRef(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  // Announce cell focus changes to screen readers via accessibilityEngine
  const prevActive = useRef<{ row: number; col: number } | null>(null);
  useEffect(() => {
    const { row, col } = selection.active;
    if (prevActive.current && prevActive.current.row === row && prevActive.current.col === col) return;
    prevActive.current = { row, col };
    const key = cellKey(row, col);
    const cell = sheet.cells.get(key);
    const val = cell ? (cell.formula ? cell.computedValue ?? null : cell.value) : null;
    const displayStr = val != null ? String(val) : null;
    announceCellFocus(row, col, colToLetter(col), displayStr, cell?.formula ?? null);
    const pending = consumeAnnouncements();
    if (pending.length > 0) {
      setLiveAnnouncement(pending.map(a => a.text).join(". "));
    }
  }, [selection.active, sheet]);

  // Helper: check if a cell falls within any selected range
  const isCellSelected = useCallback((r: number, c: number): boolean => {
    for (const range of selection.ranges) {
      const minR = Math.min(range.start.row, range.end.row);
      const maxR = Math.max(range.start.row, range.end.row);
      const minC = Math.min(range.start.col, range.end.col);
      const maxC = Math.max(range.start.col, range.end.col);
      if (r >= minR && r <= maxR && c >= minC && c <= maxC) return true;
    }
    return false;
  }, [selection.ranges]);

  // ── Cell Lens inspection mode ──────────────────────────────
  // When the Lens is on and the active cell has lineage (precedents and/or dependents),
  // the grid enters an inspection focus state: every visible cell that is NOT part of the
  // active cell's lineage is dimmed so the precedent → formula → dependent path pops.
  //
  // This reads the SAME live dependency graph the recalculator uses — it does not
  // reimplement it: tracePrecedents walks the active cell's parsed AST (ranges expanded to
  // individual cells) and traceDependentsDeep inverts the built dependency graph and BFSes
  // the transitive dependent closure. We only collapse those results into a membership Set.
  const inspection = useMemo(() => {
    if (!showCellLens) return null;
    const st = useSheetStore.getState();
    const { row, col } = selection.active;
    const cell = sheet.cells.get(cellKey(row, col));
    const precedents = cell?.formula ? st.tracePrecedents(row, col) : [];
    const deep = st.traceDependentsDeep(row, col);
    if (precedents.length === 0 && deep.direct.length === 0 && deep.indirect.length === 0) return null;
    const set = new Set<string>([cellKey(row, col), ...precedents, ...deep.direct, ...deep.indirect]);
    return { set };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCellLens, selection.active.row, selection.active.col, sheet, sheets]);
  const inspectionActive = inspection !== null;

  // Determine grid extent
  const usedRow = maxUsedRow(sheet);
  const usedCol = maxUsedCol(sheet);
  const totalRows = Math.max(usedRow + 50, 100);
  const totalCols = Math.max(usedCol + 10, 26);

  // Total dimensions for scrollbar sizing
  const totalW = useMemo(() => {
    let w = 0;
    for (let c = 0; c < totalCols; c++) w += getColWidth(sheet, c);
    return w;
  }, [sheet, totalCols]);

  const totalH = useMemo(() => {
    let h = 0;
    for (let r = 0; r < totalRows; r++) {
      if (sheet.hiddenRows?.has(r)) continue;
      h += getRowHeight(sheet, r);
    }
    return h;
  }, [sheet, totalRows]);

  // Viewport sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(entries => {
      for (const entry of entries) {
        setViewportWidth(entry.contentRect.width - ROW_HEADER_WIDTH);
        setViewportHeight(entry.contentRect.height - COL_HEADER_HEIGHT);
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Virtualization: find visible range
  const firstRow = findFirstVisibleRow(sheet, scrollTop, totalRows);
  const firstCol = findFirstVisibleCol(sheet, scrollLeft, totalCols);
  const visRows = visibleRowCount(sheet, firstRow, viewportHeight, totalRows);
  const visCols = visibleColCount(sheet, firstCol, viewportWidth, totalCols);

  // Scroll handler
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    setScrollLeft(el.scrollLeft);
    setScrollTop(el.scrollTop);
  }, []);

  // Mouse handlers for cell selection
  const handleCellMouseDown = useCallback((row: number, col: number, e: React.MouseEvent) => {
    if (e.button !== 0) return;

    if (isEditing) {
      commitEdit();
    }

    if (formatPainterActive) {
      // Apply format painter to clicked cell, then apply
      setActive(row, col);
      // Use setTimeout to ensure selection is updated before applying
      setTimeout(() => applyFormatPainter(), 0);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      // Add to multi-selection
      const ranges = [...selection.ranges, { start: { row, col }, end: { row, col } }];
      setSelection({ active: { row, col }, ranges });
    } else if (e.shiftKey) {
      extendSelection(row, col);
    } else {
      setActive(row, col);
    }
    isDragging.current = true;
  }, [isEditing, commitEdit, selection.ranges, setSelection, extendSelection, setActive, formatPainterActive, applyFormatPainter]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging.current) return;
    // Find cell under mouse
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left - ROW_HEADER_WIDTH + scrollLeft;
    const y = e.clientY - rect.top - COL_HEADER_HEIGHT + scrollTop;

    // Find col
    let col = 0;
    let accX = 0;
    while (accX < x && col < totalCols) {
      accX += getColWidth(sheet, col);
      if (accX >= x) break;
      col++;
    }

    // Find row
    let row = 0;
    let accY = 0;
    while (accY < y && row < totalRows) {
      if (sheet.hiddenRows?.has(row)) { row++; continue; }
      accY += getRowHeight(sheet, row);
      if (accY >= y) break;
      row++;
    }

    extendSelection(Math.max(0, row), Math.max(0, col));
  }, [scrollLeft, scrollTop, sheet, totalCols, totalRows, extendSelection]);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
  }, []);

  // Double-click to edit
  const handleDoubleClick = useCallback((_row: number, _col: number) => {
    startEditing();
  }, [startEditing]);

  // Keyboard
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (isEditing) return; // CellEditor handles its own keys

    const ctrl = e.ctrlKey || e.metaKey;

    // Navigation — Ctrl+Arrow jumps to data region edge via accessibilityEngine
    if (ctrl && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const dirMap: Record<string, NavDirection> = {
        ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right', ArrowLeft: 'left',
      };
      const dir = dirMap[e.key];
      const pos = calculateJump(
        selection.active,
        'data-region',
        dir,
        totalRows - 1,
        totalCols - 1,
        (r, c) => {
          const k = cellKey(r, c);
          const cell = sheet.cells.get(k);
          return cell != null && cell.value !== null && cell.value !== undefined && cell.value !== '';
        },
      );
      if (e.shiftKey) {
        extendSelection(pos.row, pos.col);
      } else {
        setActive(pos.row, pos.col);
      }
    }
    else if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1, 0, e.shiftKey); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1, 0, e.shiftKey); }
    else if (e.key === "ArrowRight") { e.preventDefault(); moveActive(0, 1, e.shiftKey); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); moveActive(0, -1, e.shiftKey); }
    else if (e.key === "Tab") { e.preventDefault(); moveActive(0, e.shiftKey ? -1 : 1); }
    else if (e.key === "Enter") { e.preventDefault(); startEditing(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteCells(); setDirty(true); }
    else if (e.key === "F2") { e.preventDefault(); startEditing(); }
    else if (e.key === "Escape") { for (const a of escapeActions({ formatPainterActive, isEditing })) { if (a === "cancelFormatPainter") cancelFormatPainter(); else cancelEdit(); } }
    else if (e.key === "Home") {
      e.preventDefault();
      if (ctrl) setActive(0, 0);
      else setActive(selection.active.row, 0);
    }
    else if (e.key === "End") {
      e.preventDefault();
      if (ctrl) setActive(usedRow, usedCol);
      else setActive(selection.active.row, usedCol);
    }
    else if (e.key === "PageDown") {
      e.preventDefault();
      const jump = Math.floor(viewportHeight / DEFAULT_ROW_HEIGHT);
      moveActive(jump, 0, e.shiftKey);
    }
    else if (e.key === "PageUp") {
      e.preventDefault();
      const jump = Math.floor(viewportHeight / DEFAULT_ROW_HEIGHT);
      moveActive(-jump, 0, e.shiftKey);
    }
    // Clipboard
    else if (ctrl && e.key === "c") { copy(); }
    else if (ctrl && e.key === "x") { cut(); setDirty(true); }
    else if (ctrl && e.key === "v") { paste(); setDirty(true); }
    else if (ctrl && e.key === "a") { e.preventDefault(); selectAll(); }
    // Type to start editing
    else if (e.key.length === 1 && !ctrl) {
      startEditing(e.key);
      setDirty(true);
    }
  }, [
    isEditing, moveActive, startEditing, deleteCells, cancelEdit, formatPainterActive, cancelFormatPainter, copy, cut, paste,
    selectAll, setActive, extendSelection, selection.active, usedRow, usedCol,
    viewportHeight, setDirty, sheet, totalRows, totalCols,
  ]);

  // Merged cell helpers
  const mergedCells = sheet.mergedCells ?? [];
  const getMerge = (r: number, c: number) =>
    mergedCells.find(m => r >= m.startRow && r <= m.endRow && c >= m.startCol && c <= m.endCol);
  const renderedMerges = new Set<string>(); // track which merges we already rendered

  // Frozen panes: build a row/col visit list that always includes frozen rows/cols
  // even when scrolled past them. Frozen rows/cols get a "pinned" flag so their
  // rendered X/Y position ignores the corresponding scroll offset.
  const frozenRowCount = Math.max(0, sheet.frozenRows ?? 0);
  const frozenColCount = Math.max(0, sheet.frozenCols ?? 0);
  const rowVisitList: number[] = [];
  const colVisitList: number[] = [];
  const seenRows = new Set<number>();
  const seenCols = new Set<number>();
  // Always render frozen rows first so they stack above scrolled content
  for (let fr = 0; fr < frozenRowCount && fr < totalRows; fr++) {
    if (sheet.hiddenRows?.has(fr)) continue;
    rowVisitList.push(fr); seenRows.add(fr);
  }
  for (let ri = 0; ri < visRows; ri++) {
    const r = firstRow + ri;
    if (r >= totalRows) break;
    if (r < frozenRowCount) continue; // already added as frozen
    if (sheet.hiddenRows?.has(r)) continue;
    if (seenRows.has(r)) continue;
    rowVisitList.push(r); seenRows.add(r);
  }
  for (let fc = 0; fc < frozenColCount && fc < totalCols; fc++) {
    colVisitList.push(fc); seenCols.add(fc);
  }
  for (let ci = 0; ci < visCols; ci++) {
    const c = firstCol + ci;
    if (c >= totalCols) break;
    if (c < frozenColCount) continue;
    if (seenCols.has(c)) continue;
    colVisitList.push(c); seenCols.add(c);
  }

  // Render visible rows and cells (grouped by row for ARIA grid pattern).
  // Frozen cells live inside the same scrollable spacer as everything else, so to
  // keep them visually pinned we compensate by ADDING scrollTop/scrollLeft to their
  // content-space coordinates. This makes the cell move with the scroll offset,
  // which cancels out the actual scroll translation in viewport space.
  const rowElements: JSX.Element[] = [];
  for (const r of rowVisitList) {
    const rowIsFrozen = r < frozenRowCount;
    const rh = getRowHeight(sheet, r);
    const ry = rowIsFrozen
      ? rowTop(sheet, r) + COL_HEADER_HEIGHT + scrollTop // pinned to viewport
      : rowTop(sheet, r) - scrollTop + COL_HEADER_HEIGHT;

    const rowCells: JSX.Element[] = [];
    for (const c of colVisitList) {
      const colIsFrozen = c < frozenColCount;
      let cw = getColWidth(sheet, c);
      const cx = colIsFrozen
        ? colLeft(sheet, c) + ROW_HEADER_WIDTH + scrollLeft // pinned to viewport
        : colLeft(sheet, c) - scrollLeft + ROW_HEADER_WIDTH;

      // Handle merged cells
      const merge = getMerge(r, c);
      let mergedRh = rh;
      if (merge) {
        // Skip if not the origin cell of this merge
        if (r !== merge.startRow || c !== merge.startCol) continue;
        const mergeKey = `${merge.startRow},${merge.startCol}`;
        if (renderedMerges.has(mergeKey)) continue;
        renderedMerges.add(mergeKey);
        // Compute merged width/height
        cw = 0;
        for (let mc = merge.startCol; mc <= merge.endCol; mc++) cw += getColWidth(sheet, mc);
        mergedRh = 0;
        for (let mr = merge.startRow; mr <= merge.endRow; mr++) mergedRh += getRowHeight(sheet, mr);
      }

      // Skip if out of viewport. Frozen cells always live inside the viewport
      // by definition, so only clip non-frozen ones.
      if (!colIsFrozen && (cx + cw < ROW_HEADER_WIDTH || cx > ROW_HEADER_WIDTH + viewportWidth)) continue;
      if (!rowIsFrozen && (ry + rh < COL_HEADER_HEIGHT || ry > COL_HEADER_HEIGHT + viewportHeight)) continue;
      // A scrolled cell that would be drawn underneath a frozen row/col must be skipped
      // (the frozen cell covers it anyway and we want the frozen cell to win).
      if (!rowIsFrozen && frozenRowCount > 0) {
        const frozenHeight = rowTop(sheet, frozenRowCount);
        if (ry < COL_HEADER_HEIGHT + frozenHeight) continue;
      }
      if (!colIsFrozen && frozenColCount > 0) {
        const frozenWidth = colLeft(sheet, frozenColCount);
        if (cx < ROW_HEADER_WIDTH + frozenWidth) continue;
      }

      const key = cellKey(r, c);
      const cell = sheet.cells.get(key);
      const style: CellStyle | undefined = cell?.styleIndex != null ? styles[cell.styleIndex] : undefined;

      let displayValue = "";
      let sparkData: { values: number[]; type: string; color: string } | null = null;
      const val = cell ? (cell.formula ? cell.computedValue ?? null : cell.value) : null;
      if (cell) {
        if (typeof val === "string" && val.startsWith("__SPARK__")) {
          sparkData = parseSparklinePayload(val.slice(9));
          displayValue = "";
        } else {
          displayValue = formatCellValue(val, style?.numberFormat);
        }
      }

      const isError = typeof displayValue === "string" && displayValue.startsWith("#");

      // Data validation
      const valRule = getValidationRule(sheet, r, c);
      const valError = valRule ? validateCell(val, valRule) : null;

      // Conditional formatting overrides
      const cfStyle = getCFStyle(sheet, r, c);
      const cfColorScale = getColorScale(sheet, r, c);
      const cfDataBar = getDataBar(sheet, r, c);
      const cfIcon = getIconSet(sheet, r, c);
      const baseBg = cfColorScale ?? cfStyle?.bgColor ?? style?.bgColor ?? (r % 2 === 1 ? "var(--fs-zebra, transparent)" : "transparent");
      const effectiveBg = baseBg;
      const effectiveColor = isError ? "#ef4444" : (cfStyle?.textColor ?? style?.textColor ?? "var(--fs-text)");
      const effectiveBold = cfStyle?.bold ?? style?.bold;
      const effectiveItalic = cfStyle?.italic ?? style?.italic;

      // Precision grid: a stronger guide line every 5 rows/cols reads as measured graph paper.
      const strongRight = (c + 1) % 5 === 0;
      const strongBottom = (r + 1) % 5 === 0;
      const gridRight = gridLines ? `1px solid var(${strongRight ? "--fs-grid-line-strong" : "--fs-grid-line"})` : "none";
      const gridBottom = gridLines ? `1px solid var(${strongBottom ? "--fs-grid-line-strong" : "--fs-grid-line"})` : "none";

      const errorTips: Record<string, string> = {
        "#REF!": "Invalid cell reference",
        "#VALUE!": "Wrong value type in formula",
        "#DIV/0!": "Division by zero",
        "#NAME?": "Unrecognized formula name",
        "#NULL!": "Incorrect range reference",
        "#N/A": "Value not available",
        "#CIRCULAR!": "Circular reference detected",
        "#SPILL!": "Spill range is blocked",
        "#ERROR!": "Formula error",
      };

      // Build tooltip: formula error > validation error > input message
      // Protection: determine if this cell is locked
      const isCellProtected = sheet.protection?.enabled && cell?.locked !== false && (
        sheet.lockedCells ? sheet.lockedCells.has(key) : true
      );

      let cellTitle: string | undefined;
      if (isError) {
        cellTitle = errorTips[displayValue] ?? `Error: ${displayValue}`;
      } else if (valError) {
        cellTitle = valError;
      } else if (isCellProtected) {
        cellTitle = "This cell is protected. Unprotect the sheet to make changes.";
      } else if (valRule?.inputMessage || valRule?.inputTitle) {
        cellTitle = [valRule.inputTitle, valRule.inputMessage].filter(Boolean).join(': ');
      }

      rowCells.push(
        <div
          key={key}
          className={inspectionActive ? (inspection!.set.has(key) ? "fs-insp-cell" : "fs-insp-cell fs-insp-dim") : undefined}
          role="gridcell"
          aria-rowindex={r + 1}
          aria-colindex={c + 1}
          aria-selected={isCellSelected(r, c) || undefined}
          title={cellTitle}
          onMouseDown={(e) => handleCellMouseDown(r, c, e)}
          onDoubleClick={() => handleDoubleClick(r, c)}
          style={{
            position: "absolute",
            left: cx,
            top: ry,
            width: cw,
            height: merge ? mergedRh : rh,
            padding: "0 4px",
            display: "flex",
            alignItems: style?.valign === "bottom" ? "flex-end" : style?.valign === "middle" ? "center" : "flex-start",
            justifyContent: style?.align === "center" ? "center" : style?.align === "right" ? "flex-end" : "flex-start",
            fontWeight: effectiveBold ? 700 : 400,
            fontStyle: effectiveItalic ? "italic" : "normal",
            fontVariantNumeric: "tabular-nums",
            textDecoration: [style?.underline && "underline", style?.strikethrough && "line-through"].filter(Boolean).join(" ") || "none",
            fontFamily: style?.fontFamily,
            fontSize: style?.shrinkToFit
              ? Math.max(6, Math.min(style?.fontSize ?? 12, Math.floor((cw - 8) / Math.max(1, String(displayValue).length) * 1.7)))
              : style?.fontSize,
            color: effectiveColor,
            // Frozen cells need a solid backdrop so scrolled content doesn't bleed
            // through transparent zebra stripes. Folded into backgroundColor (not a
            // separate `background` shorthand) to avoid React's shorthand/longhand
            // conflict warning when effectiveBg updates (e.g. conditional formatting).
            backgroundColor: ((rowIsFrozen || colIsFrozen) && (effectiveBg === "transparent" || !effectiveBg))
              ? "var(--fs-bg)"
              : effectiveBg,
            borderTop: style?.borderTop ? `${style.borderTop.width}px ${style.borderTop.style} ${style.borderTop.color}` : undefined,
            borderRight: style?.borderRight ? `${style.borderRight.width}px ${style.borderRight.style} ${style.borderRight.color}` : gridRight,
            borderBottom: style?.borderBottom ? `${style.borderBottom.width}px ${style.borderBottom.style} ${style.borderBottom.color}` : gridBottom,
            borderLeft: style?.borderLeft ? `${style.borderLeft.width}px ${style.borderLeft.style} ${style.borderLeft.color}` : undefined,
            overflow: "hidden",
            // Frozen corner (both row+col frozen) sits on top, then frozen row/col, then merges, then normal.
            zIndex: (rowIsFrozen && colIsFrozen) ? 22 : rowIsFrozen ? 21 : colIsFrozen ? 20 : merge ? 2 : undefined,
            whiteSpace: style?.wrap ? "pre-wrap" : "nowrap",
            textOverflow: "ellipsis",
            lineHeight: `${merge ? mergedRh : rh}px`,
            boxSizing: "border-box",
            cursor: isCellProtected ? "not-allowed" : "cell",
            transform: style?.textRotation ? `rotate(${style.textRotation}deg)` : undefined,
            paddingLeft: style?.indent ? `${style.indent * 8 + 4}px` : undefined,
          }}
        >
          {cfDataBar && (
            <div style={{
              position: "absolute",
              left: 0,
              bottom: 0,
              width: `${cfDataBar.percent}%`,
              height: 3,
              background: cfDataBar.color,
              opacity: 0.7,
              borderRadius: "0 1px 0 0",
            }} />
          )}
          {cell?.comment && (
            <div
              onMouseEnter={(e) => {
                if (commentHoverTimeout.current) clearTimeout(commentHoverTimeout.current);
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                commentHoverTimeout.current = setTimeout(() => {
                  setCommentHover({ row: r, col: c, x: rect.right, y: rect.top, comment: cell.comment! });
                }, 300);
              }}
              onMouseLeave={() => {
                if (commentHoverTimeout.current) clearTimeout(commentHoverTimeout.current);
                commentHoverTimeout.current = setTimeout(() => setCommentHover(null), 200);
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                window.dispatchEvent(new CustomEvent("fs-open-comment", { detail: { row: r, col: c } }));
              }}
              style={{
                position: "absolute", top: 0, right: 0,
                width: 8, height: 8,
                cursor: "pointer",
                zIndex: 3,
              }}
            >
              <div style={{
                position: "absolute", top: 0, right: 0,
                width: 0, height: 0,
                borderLeft: "6px solid transparent",
                borderTop: "6px solid var(--fs-accent)",
              }} />
            </div>
          )}
          {valError && (
            <div title={valError} style={{
              position: "absolute", top: 0, right: 0,
              width: 0, height: 0,
              borderLeft: "6px solid transparent",
              borderTop: "6px solid #ef4444",
            }} />
          )}
          {sheet.protection?.enabled && !cell?.comment && !valError && (
            sheet.lockedCells ? sheet.lockedCells.has(key) : true
          ) && (
            <div title="Protected cell" style={{
              position: "absolute", bottom: 0, right: 1,
              fontSize: 7, lineHeight: "8px",
              color: "var(--fs-text-muted, #888)", opacity: 0.4,
            }}>🔒</div>
          )}
          {valRule?.showDropdown && valRule.type === "list" && (
            <div
              onMouseDown={(e) => {
                e.stopPropagation();
                const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                setDropdown({
                  row: r, col: c,
                  x: rect.left,
                  y: rect.bottom,
                  items: getListItems(valRule),
                });
              }}
              style={{
                position: "absolute", right: 1, top: "50%", transform: "translateY(-50%)",
                width: 14, height: 14, opacity: 0.5, fontSize: 8, lineHeight: "14px", textAlign: "center",
                cursor: "pointer", borderRadius: 2,
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = "1"; (e.currentTarget as HTMLElement).style.background = "var(--fs-accent, #16a06d)"; (e.currentTarget as HTMLElement).style.color = "var(--fs-accent-foreground, #000)"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = "0.5"; (e.currentTarget as HTMLElement).style.background = "transparent"; (e.currentTarget as HTMLElement).style.color = ""; }}
            >▼</div>
          )}
          {cfIcon && <span style={{ marginRight: 2 }}>{cfIcon}</span>}
          {sparkData ? (
            <svg width={cw - 8} height={rh - 4} style={{ display: "block" }}>
              {renderSparkline(sparkData, cw - 8, rh - 4)}
            </svg>
          ) : safeImageSrc(cell?.imageUrl) ? (
            <img
              src={safeImageSrc(cell?.imageUrl) ?? undefined}
              alt={displayValue as string || "cell image"}
              style={{ maxWidth: cw - 4, maxHeight: rh - 2, objectFit: "contain", display: "block", margin: "0 auto" }}
              draggable={false}
            />
          ) : cell?.hyperlink ? (
            <span
              title={cell.hyperlink}
              style={{ color: "var(--fs-accent)", textDecoration: "underline", cursor: "pointer" }}
              onMouseDown={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.stopPropagation();
                  if (isSafeLink(cell.hyperlink)) window.open(cell.hyperlink, '_blank', 'noopener');
                }
              }}
            >{displayValue}</span>
          ) : displayValue}
        </div>
      );
    }
    // Never emit an empty row: role="row" requires gridcell/columnheader/rowheader
    // children (aria-required-children), and virtualization can legitimately clip
    // every cell of an in-range row. Rows keep explicit aria-rowindex, so skipping
    // an empty one does not disturb AT position announcements.
    if (rowCells.length > 0) {
      rowElements.push(
        <div key={`row-${r}`} role="row" aria-rowindex={r + 1}>
          {rowCells}
        </div>
      );
    }
  }

  // Editor overlay
  let editorElement: JSX.Element | null = null;
  if (isEditing) {
    const { row, col } = selection.active;
    const ex = colLeft(sheet, col) - scrollLeft + ROW_HEADER_WIDTH;
    const ey = rowTop(sheet, row) - scrollTop + COL_HEADER_HEIGHT;
    const ew = getColWidth(sheet, col);
    const eh = getRowHeight(sheet, row);
    editorElement = <CellEditor row={row} col={col} x={ex} y={ey} width={ew} height={eh} />;
  }

  // Frozen pane borders
  const frozenRowY = sheet.frozenRows > 0
    ? rowTop(sheet, sheet.frozenRows) + COL_HEADER_HEIGHT
    : 0;
  const frozenColX = sheet.frozenCols > 0
    ? colLeft(sheet, sheet.frozenCols) + ROW_HEADER_WIDTH
    : 0;

  return (
    <div
      ref={containerRef}
      className="relative flex-1 overflow-hidden"
      onKeyDown={handleKeyDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{ background: "var(--fs-bg)", fontSize: zoom !== 1.0 ? `${zoom * 100}%` : undefined }}
    >
      {/* Screen reader live region for cell announcements */}
      <div
        aria-live="polite"
        aria-atomic="true"
        role="status"
        style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap" }}
      >
        {liveAnnouncement}
      </div>

      {/* Scrollable area */}
      <div
        className="absolute inset-0 overflow-auto"
        onScroll={handleScroll}
        style={{ top: 0, left: 0 }}
      >
        {/* Spacer for scroll dimensions */}
        <div style={{ width: totalW + ROW_HEADER_WIDTH, height: totalH + COL_HEADER_HEIGHT, position: "relative" }}>
          {/* Cells — role="grid" wraps ONLY the rows so the ARIA grid contract
              (grid > row > gridcell) holds; chrome (live region, overlays, headers,
              calibration plate) lives outside as siblings. The wrapper exactly
              overlays the spacer (absolute inset 0), so cells keep the same
              absolute origin and the layout is unchanged. The grid itself owns
              tabIndex: assistive focus must land on the element with role="grid".
              Clicking a cell focuses this wrapper (nearest focusable ancestor);
              keydown bubbles up to the container's handler, so arrow
              navigation/editing stays wired exactly as before. */}
          <div
            role="grid"
            aria-label="Spreadsheet"
            aria-rowcount={totalRows}
            aria-colcount={totalCols}
            tabIndex={0}
            className="outline-none"
            style={{ position: "absolute", inset: 0 }}
          >
            {rowElements}
          </div>

          {/* Dependency lineage trace (reads the live formula graph; draws beneath selection) */}
          {showCellLens && (
            <DependencyTraceOverlay
              sheet={sheet}
              scrollLeft={scrollLeft}
              scrollTop={scrollTop}
              viewportWidth={viewportWidth}
              viewportHeight={viewportHeight}
            />
          )}

          {/* Selection overlay */}
          <SelectionOverlay sheet={sheet} scrollLeft={scrollLeft} scrollTop={scrollTop} />

          {/* Charts */}
          <ChartOverlay />

          {/* Slicers */}
          <SlicerContainer />

          {/* Cell editor */}
          {editorElement}
        </div>
      </div>

      {/* Calibration plate — first-run empty state (vanishes once any cell is filled) */}
      {sheet.cells.size === 0 && !isEditing && <CalibrationPlate />}

      {/* Column headers (fixed position) */}
      <ColumnHeader
        sheet={sheet}
        scrollLeft={scrollLeft}
        firstCol={firstCol}
        visibleCols={visCols}
        viewportWidth={viewportWidth}
      />

      {/* Row headers (fixed position) */}
      <RowHeader
        sheet={sheet}
        scrollTop={scrollTop}
        firstRow={firstRow}
        visibleRows={visRows}
        viewportHeight={viewportHeight}
      />

      {/* Frozen pane borders */}
      {sheet.frozenRows > 0 && (
        <div style={{
          position: "absolute",
          left: 0,
          top: frozenRowY,
          right: 0,
          height: 2,
          background: "var(--fs-frozen-border)",
          zIndex: 30,
          pointerEvents: "none",
        }} />
      )}
      {sheet.frozenCols > 0 && (
        <div style={{
          position: "absolute",
          left: frozenColX,
          top: 0,
          width: 2,
          bottom: 0,
          background: "var(--fs-frozen-border)",
          zIndex: 30,
          pointerEvents: "none",
        }} />
      )}

      {/* Inspection-mode frame — a tinted jade ring around the grid instrument while the
          Cell Lens is on; it firms up when the active cell has live lineage to inspect. */}
      {showCellLens && (
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            zIndex: 40,
            transition: "box-shadow 0.2s ease",
            boxShadow: inspectionActive
              ? "inset 0 0 0 1.5px rgba(22,160,109,0.55), inset 0 0 24px rgba(22,160,109,0.09)"
              : "inset 0 0 0 1px rgba(22,160,109,0.20)",
          }}
        />
      )}

      {/* Validation dropdown list popup */}
      {dropdown && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 99 }}
            onMouseDown={() => setDropdown(null)}
          />
          <div
            style={{
              position: "fixed",
              left: dropdown.x,
              top: dropdown.y,
              minWidth: 120,
              maxHeight: 200,
              overflowY: "auto",
              background: "var(--fs-bg, #1e1e2e)",
              border: "1px solid var(--fs-border, #333)",
              borderRadius: 4,
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
              zIndex: 100,
            }}
          >
            {dropdown.items.map((item) => (
              <div
                key={item}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setCellValue(dropdown.row, dropdown.col, item);
                  setDirty(true);
                  setDropdown(null);
                }}
                style={{
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  color: "var(--fs-text, #eee)",
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--fs-accent, #16a06d)"; (e.currentTarget as HTMLElement).style.color = "var(--fs-accent-foreground, #000)"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; (e.currentTarget as HTMLElement).style.color = "var(--fs-text, #eee)"; }}
              >
                {item}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Comment hover tooltip */}
      {commentHover && (
        <CommentTooltip
          x={commentHover.x}
          y={commentHover.y}
          comment={commentHover.comment}
          onMouseEnter={() => {
            if (commentHoverTimeout.current) clearTimeout(commentHoverTimeout.current);
          }}
          onMouseLeave={() => {
            setCommentHover(null);
          }}
        />
      )}
    </div>
  );
}
