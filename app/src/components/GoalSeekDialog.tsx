import { useState, useRef, useCallback } from "react";
import { X, Target, Play, CheckCircle2, AlertTriangle } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { cellKey, colToLetter, letterToCol } from "../lib/cellUtils";
import type { GoalSeekResult } from "../lib/goalSeek";
import type { SolverMethod } from "../lib/goalSeek";

/** Parse a cell reference like "A1" or "B3" into {row, col}. Returns null if invalid. */
function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  const col = letterToCol(m[1]);
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

function formatRef(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}

export function GoalSeekDialog({ onClose }: { onClose: () => void }) {
  const theme = useAppStore(s => s.settings.theme);
  const activeRow = useSheetStore(s => s.selection.active.row);
  const activeCol = useSheetStore(s => s.selection.active.col);
  const dark = theme === "dark";
  const { dialogRef, dialogProps } = useDialogA11y(true);

  // Pre-fill target cell with current selection
  const initRef = useRef<string>(formatRef(activeRow, activeCol));
  const [targetRef, setTargetRef] = useState(initRef.current);
  const [targetValue, setTargetValue] = useState("0");
  const [inputRef, setInputRef] = useState("");
  const [method, setMethod] = useState<SolverMethod>("newton-raphson");
  const [tolerance, setTolerance] = useState("0.00001");
  const [maxIterations, setMaxIterations] = useState("200");
  const [lowerBound, setLowerBound] = useState("-1000000000000");
  const [upperBound, setUpperBound] = useState("1000000000000");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [result, setResult] = useState<GoalSeekResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  // Parsed coordinates cached for Apply
  const parsedInput = useRef<{ row: number; col: number } | null>(null);

  const handleSeek = useCallback(() => {
    setError(null);
    setResult(null);
    setApplied(false);

    const target = parseCellRef(targetRef);
    if (!target) { setError("Invalid target cell reference"); return; }

    const input = parseCellRef(inputRef);
    if (!input) { setError("Invalid input cell reference"); return; }

    if (targetRef.trim().toUpperCase() === inputRef.trim().toUpperCase()) {
      setError("Set cell and changing cell must be different");
      return;
    }

    const desired = parseFloat(targetValue);
    if (isNaN(desired)) { setError("Target value must be a number"); return; }

    // Verify target cell has a formula
    const ss = useSheetStore.getState();
    const sheet = ss.sheets.find(s => s.id === ss.activeSheetId);
    const tKey = cellKey(target.row, target.col);
    const tCell = sheet?.cells.get(tKey);
    if (!tCell?.formula) {
      setError(`${targetRef.toUpperCase()} does not contain a formula`);
      return;
    }

    parsedInput.current = input;
    const parsedTolerance = parseFloat(tolerance);
    const parsedMaxIterations = parseInt(maxIterations, 10);
    const parsedLower = parseFloat(lowerBound);
    const parsedUpper = parseFloat(upperBound);

    const res = ss.goalSeek(target.row, target.col, input.row, input.col, desired, {
      method,
      tolerance: Number.isFinite(parsedTolerance) && parsedTolerance > 0 ? parsedTolerance : 0.00001,
      maxIterations: Number.isFinite(parsedMaxIterations) && parsedMaxIterations > 0 ? parsedMaxIterations : 200,
      lowerBound: Number.isFinite(parsedLower) ? parsedLower : -1e12,
      upperBound: Number.isFinite(parsedUpper) ? parsedUpper : 1e12,
    });
    setResult(res);
  }, [targetRef, targetValue, inputRef, method, tolerance, maxIterations, lowerBound, upperBound]);

  const handleApply = useCallback(() => {
    if (!result || !parsedInput.current) return;
    useSheetStore.getState().setCellValue(
      parsedInput.current.row,
      parsedInput.current.col,
      String(result.inputValue),
    );
    setApplied(true);
  }, [result]);

  const inputCls = dark
    ? "w-full h-9 px-3 rounded text-sm border border-zinc-600 bg-zinc-700 text-zinc-100 outline-none focus:border-[var(--fs-accent)] transition-colors"
    : "w-full h-9 px-3 rounded text-sm border border-zinc-300 bg-zinc-50 text-zinc-900 outline-none focus:border-[var(--fs-accent)] transition-colors";

  const panelBg = dark ? "bg-zinc-800" : "bg-white";
  const panelBorder = dark ? "border-zinc-600" : "border-zinc-300";
  const textPrimary = dark ? "text-zinc-100" : "text-zinc-900";
  const textSecondary = dark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Goal Seek"
        className={`w-[400px] rounded-lg shadow-2xl ${panelBg} border ${panelBorder} ${textPrimary} flex flex-col overflow-hidden`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-4 py-3 border-b ${panelBorder} shrink-0`}>
          <div className="flex items-center gap-2">
            <Target size={16} className="text-[var(--fs-accent)]" />
            <span className="text-sm font-semibold">Goal Seek</span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className={`w-6 h-6 rounded flex items-center justify-center ${textSecondary} hover:${textPrimary}`}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4">
          <div>
            <label className={`block text-xs ${textSecondary} mb-1`}>Set cell (formula cell)</label>
            <input
              value={targetRef}
              onChange={e => setTargetRef(e.target.value)}
              placeholder="e.g. B5"
              className={inputCls}
            />
          </div>
          <div>
            <label className={`block text-xs ${textSecondary} mb-1`}>To value</label>
            <input
              value={targetValue}
              onChange={e => setTargetValue(e.target.value)}
              placeholder="e.g. 100"
              type="number"
              className={inputCls}
            />
          </div>
          <div>
            <label className={`block text-xs ${textSecondary} mb-1`}>By changing cell</label>
            <input
              value={inputRef}
              onChange={e => setInputRef(e.target.value)}
              placeholder="e.g. A1"
              className={inputCls}
            />
          </div>
          <div className="rounded border border-zinc-300/30 px-3 py-2 space-y-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((value) => !value)}
              className={`text-xs font-medium ${textSecondary}`}
            >
              {showAdvanced ? "Hide advanced options" : "Show advanced options"}
            </button>
            <div>
              <label className={`block text-xs ${textSecondary} mb-1`}>Method</label>
              <select
                aria-label="Method"
                value={method}
                onChange={(e) => setMethod(e.target.value as SolverMethod)}
                className={inputCls}
              >
                <option value="newton-raphson">Newton-Raphson</option>
                <option value="bisection">Bisection</option>
                <option value="secant">Secant</option>
                <option value="brent">Brent</option>
              </select>
            </div>
            {showAdvanced && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs ${textSecondary} mb-1`}>Tolerance</label>
                  <input value={tolerance} onChange={e => setTolerance(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={`block text-xs ${textSecondary} mb-1`}>Max iterations</label>
                  <input value={maxIterations} onChange={e => setMaxIterations(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={`block text-xs ${textSecondary} mb-1`}>Lower bound</label>
                  <input value={lowerBound} onChange={e => setLowerBound(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={`block text-xs ${textSecondary} mb-1`}>Upper bound</label>
                  <input value={upperBound} onChange={e => setUpperBound(e.target.value)} className={inputCls} />
                </div>
              </div>
            )}
          </div>

          {/* Error */}
          {error && (
            <div className="text-xs px-3 py-2 rounded border border-red-500/30 bg-red-500/10 text-red-400">
              {error}
            </div>
          )}

          {/* Result */}
          {result && (
            <div className={`rounded border px-3 py-3 space-y-2 ${
              result.success
                ? "border-emerald-500/30 bg-emerald-500/10"
                : "border-amber-500/30 bg-amber-500/10"
            }`}>
              <div className={`flex items-center gap-2 text-sm font-medium ${
                result.success ? "text-emerald-400" : "text-amber-400"
              }`}>
                {result.success
                  ? <CheckCircle2 size={16} />
                  : <AlertTriangle size={16} />
                }
                {result.success
                  ? "Solution found"
                  : result.message || "Could not find solution"
                }
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className={`${textSecondary} mb-0.5`}>Input Value</div>
                  <div className={`${textPrimary} font-mono`}>
                    {result.inputValue.toPrecision(8)}
                  </div>
                </div>
                <div>
                  <div className={`${textSecondary} mb-0.5`}>Achieved</div>
                  <div className={`${textPrimary} font-mono`}>
                    {result.achievedValue.toPrecision(8)}
                  </div>
                </div>
                <div>
                  <div className={`${textSecondary} mb-0.5`}>Iterations</div>
                  <div className={`${textPrimary} font-mono`}>{result.iterations}</div>
                </div>
              </div>
              {result.error !== 0 && (
                <div className={`text-[10px] ${textSecondary}`}>
                  Error: {result.error.toExponential(4)} | Method: {result.method}
                  {result.duration > 0 && ` | ${result.duration}ms`}
                </div>
              )}
            </div>
          )}

          {/* Applied confirmation */}
          {applied && (
            <div className="text-xs px-3 py-2 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              Value applied to {inputRef.toUpperCase()}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={`flex justify-between items-center px-4 py-3 border-t ${panelBorder} shrink-0`}>
          <button
            onClick={onClose}
            className={`px-3 py-1.5 rounded text-xs border ${panelBorder} ${textSecondary} hover:${textPrimary}`}
          >
            Close
          </button>
          <div className="flex gap-2">
            {result && !applied && (
              <button
                onClick={handleApply}
                className="px-4 py-1.5 rounded text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-500"
              >
                Apply
              </button>
            )}
            <button
              onClick={handleSeek}
              className="flex items-center gap-1 px-4 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] hover:bg-[var(--fs-accent-hover)]"
            >
              <Play size={12} />
              Seek
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
