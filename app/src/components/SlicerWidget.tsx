import { useState, useRef, useCallback, useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import type { SlicerConfig } from "../types";
import { isValueSelected, isAllSelected } from "../lib/slicerEngine";
import { X, Filter, CheckSquare, Square, GripVertical } from "../lib/icons";

interface SlicerWidgetProps {
  slicer: SlicerConfig;
}

export default function SlicerWidget({ slicer }: SlicerWidgetProps) {
  const updateSlicerSelection = useSheetStore((s) => s.updateSlicerSelection);
  const removeSlicer = useSheetStore((s) => s.removeSlicer);
  const refreshSlicerValues = useSheetStore((s) => s.refreshSlicerValues);
  const updateSlicerPosition = useSheetStore((s) => s.updateSlicerPosition);

  const [searchTerm, setSearchTerm] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startY: number; origW: number; origH: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Filter values by search term
  const filteredValues = useMemo(() => {
    const term = searchTerm.toLowerCase();
    if (!term) return slicer.allValues;
    return slicer.allValues.filter((v) => v.toLowerCase().includes(term));
  }, [slicer.allValues, searchTerm]);

  const allSelected = isAllSelected(slicer);

  // ─── Drag handling ──────────────────────────────────
  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(true);
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: slicer.x,
        origY: slicer.y,
      };

      const handleMouseMove = (ev: MouseEvent) => {
        if (!dragRef.current) return;
        const dx = ev.clientX - dragRef.current.startX;
        const dy = ev.clientY - dragRef.current.startY;
        updateSlicerPosition(slicer.id, {
          x: Math.max(0, dragRef.current.origX + dx),
          y: Math.max(0, dragRef.current.origY + dy),
        });
      };

      const handleMouseUp = () => {
        setIsDragging(false);
        dragRef.current = null;
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [slicer.id, slicer.x, slicer.y, updateSlicerPosition]
  );

  // ─── Resize handling ───────────────────────────────
  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsResizing(true);
      resizeRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origW: slicer.width,
        origH: slicer.height,
      };

      const handleMouseMove = (ev: MouseEvent) => {
        if (!resizeRef.current) return;
        const dx = ev.clientX - resizeRef.current.startX;
        const dy = ev.clientY - resizeRef.current.startY;
        updateSlicerPosition(slicer.id, {
          width: Math.max(160, resizeRef.current.origW + dx),
          height: Math.max(140, resizeRef.current.origH + dy),
        });
      };

      const handleMouseUp = () => {
        setIsResizing(false);
        resizeRef.current = null;
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [slicer.id, slicer.width, slicer.height, updateSlicerPosition]
  );

  // ─── Selection handlers ────────────────────────────
  const handleSelectAll = useCallback(() => {
    updateSlicerSelection(slicer.id, []);
  }, [slicer.id, updateSlicerSelection]);

  const handleClearAll = useCallback(() => {
    updateSlicerSelection(slicer.id, ["__fs_none__"]);
  }, [slicer.id, updateSlicerSelection]);

  const handleToggleValue = useCallback(
    (value: string) => {
      if (slicer.multiSelect) {
        // Multi-select: toggle individual value
        if (slicer.selectedValues.length === 0) {
          // Currently all selected, deselect this one
          updateSlicerSelection(
            slicer.id,
            slicer.allValues.filter((v) => v !== value)
          );
        } else {
          const isSelected = slicer.selectedValues.includes(value);
          if (isSelected) {
            const next = slicer.selectedValues.filter((v) => v !== value);
            updateSlicerSelection(slicer.id, next.length === 0 ? ["__fs_none__"] : next);
          } else {
            const next = [...slicer.selectedValues, value];
            // If all values now selected, collapse to empty
            if (next.length >= slicer.allValues.length) {
              updateSlicerSelection(slicer.id, []);
            } else {
              updateSlicerSelection(slicer.id, next);
            }
          }
        }
      } else {
        // Single-select: toggle between this value and all
        const isSelected =
          slicer.selectedValues.length === 1 &&
          slicer.selectedValues[0] === value;
        updateSlicerSelection(slicer.id, isSelected ? [] : [value]);
      }
    },
    [slicer, updateSlicerSelection]
  );

  const headerBg = slicer.accentColor || "#16a06d";

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        left: slicer.x,
        top: slicer.y,
        width: slicer.width,
        height: slicer.height,
        zIndex: 30,
        display: "flex",
        flexDirection: "column",
        cursor: isDragging ? "grabbing" : isResizing ? "nwse-resize" : "default",
        userSelect: isDragging || isResizing ? "none" : "auto",
      }}
      className="bg-zinc-800 border border-zinc-600 rounded-lg shadow-xl overflow-hidden"
    >
      {/* Header — drag handle */}
      <div
        onMouseDown={handleDragStart}
        style={{
          backgroundColor: headerBg,
          cursor: isDragging ? "grabbing" : "grab",
          flexShrink: 0,
        }}
        className="flex items-center justify-between px-2 py-1.5 border-b border-zinc-600"
      >
        <div className="flex items-center gap-1.5 text-white text-xs font-medium truncate">
          <GripVertical size={12} className="opacity-60 flex-shrink-0" />
          <Filter size={12} className="flex-shrink-0" />
          <span className="truncate">{slicer.label}</span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            className="text-white/70 hover:text-white p-0.5"
            title="Refresh values"
            onClick={() => refreshSlicerValues(slicer.id)}
          >
            <Filter size={11} />
          </button>
          <button
            className="text-white/70 hover:text-white p-0.5"
            title="Remove slicer"
            onClick={() => removeSlicer(slicer.id)}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Search input */}
      <div className="px-2 py-1.5 border-b border-zinc-700 flex-shrink-0">
        <input
          type="text"
          placeholder="Search values..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full bg-zinc-900 text-zinc-100 text-xs px-2 py-1 rounded outline-none border border-zinc-700 focus:border-[var(--fs-accent)] placeholder-zinc-500"
        />
      </div>

      {/* Select All / Clear All buttons */}
      <div className="flex items-center border-b border-zinc-700 flex-shrink-0">
        <button
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700 transition-colors"
          onClick={handleSelectAll}
          title="Select All"
        >
          <CheckSquare size={11} className="text-[var(--fs-accent)]" />
          Select All
        </button>
        <div className="w-px h-4 bg-zinc-700" />
        <button
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700 transition-colors"
          onClick={handleClearAll}
          title="Clear All"
        >
          <Square size={11} />
          Clear
        </button>
      </div>

      {/* Scrollable values list */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {filteredValues.map((val) => {
          const selected = isValueSelected(slicer, val);
          return (
            <button
              key={val}
              className={`flex items-center gap-2 px-3 py-0.5 w-full text-xs hover:bg-zinc-700 transition-colors ${
                selected ? "text-zinc-100" : "text-zinc-500"
              }`}
              onClick={() => handleToggleValue(val)}
            >
              {selected ? (
                <CheckSquare
                  size={12}
                  className="flex-shrink-0"
                  style={{ color: headerBg }}
                />
              ) : (
                <Square size={12} className="flex-shrink-0" />
              )}
              <span className="truncate">{val || "(Blank)"}</span>
            </button>
          );
        })}
        {filteredValues.length === 0 && (
          <div className="px-3 py-3 text-xs text-zinc-500 italic text-center">
            No matching values
          </div>
        )}
      </div>

      {/* Status bar */}
      <div className="px-2 py-1 border-t border-zinc-700 text-[10px] text-zinc-500 flex-shrink-0 flex justify-between">
        <span>
          {allSelected
            ? `All ${slicer.allValues.length}`
            : `${slicer.selectedValues.filter((v) => v !== "__fs_none__").length} of ${slicer.allValues.length}`}
        </span>
        <span>Col {String.fromCharCode(65 + (slicer.sourceColumn % 26))}</span>
      </div>

      {/* Resize handle (bottom-right corner) */}
      <div
        onMouseDown={handleResizeStart}
        style={{
          position: "absolute",
          right: 0,
          bottom: 0,
          width: 14,
          height: 14,
          cursor: "nwse-resize",
        }}
        className="opacity-40 hover:opacity-80"
      >
        <svg viewBox="0 0 14 14" width="14" height="14">
          <path
            d="M12 2L2 12M12 6L6 12M12 10L10 12"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-zinc-400"
          />
        </svg>
      </div>
    </div>
  );
}
