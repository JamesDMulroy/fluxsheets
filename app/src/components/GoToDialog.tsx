import { useState, useRef, useEffect } from "react";
import { useSheetStore } from "../store/sheetStore";
import { X } from "../lib/icons";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { MAX_ROWS, MAX_COLS } from "../types";

interface GoToDialogProps {
  onClose: () => void;
}

export function parseRef(ref: string, maxRows: number, maxCols: number): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  const row = parseInt(m[2], 10);
  if (row < 1 || col < 1 || row > maxRows || col > maxCols) return null;
  return { row: row - 1, col: col - 1 };
}

export function GoToDialog({ onClose }: GoToDialogProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  const go = () => {
    const s = useSheetStore.getState();
    const cell = parseRef(value, MAX_ROWS, MAX_COLS);
    if (!cell) { setError("Invalid cell reference (e.g. A1, B5, AA10)"); return; }
    s.setSelection({ active: cell, ranges: [{ start: cell, end: cell }] });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Go To Cell"
        className="relative w-80 bg-[var(--fs-bg-2)] border border-[var(--fs-border)] rounded-lg shadow-xl p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-semibold text-[var(--fs-text)]">Go To Cell</span>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-[var(--fs-bg-3)] text-[var(--fs-text-dim)]"><X size={14} /></button>
        </div>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") go(); if (e.key === "Escape") onClose(); }}
          placeholder="A1, B5, AA10..."
          className="w-full px-3 py-1.5 text-sm rounded border border-[var(--fs-border)] bg-[var(--fs-bg-1)] text-[var(--fs-text)] placeholder:text-[var(--fs-text-dim)] focus:outline-none focus:border-[var(--fs-accent)]"
        />
        {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
        <div className="flex justify-end mt-3 gap-2">
          <button onClick={onClose} className="px-3 py-1 text-xs rounded border border-[var(--fs-border)] text-[var(--fs-text-dim)] hover:bg-[var(--fs-bg-3)]">Cancel</button>
          <button onClick={go} className="px-3 py-1 text-xs rounded bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] hover:opacity-90">Go</button>
        </div>
      </div>
    </div>
  );
}
