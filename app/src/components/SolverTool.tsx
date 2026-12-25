import { Calculator, Play, Trash2, TrendingUp, X, Plus, AlertCircle } from "../lib/icons";
import { useState, useCallback, useEffect, useRef } from 'react';
import { useSheetStore } from '../store/sheetStore';
import { useAppStore } from '../store/appStore';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  SOLVER_LIMITS,
  SOLVER_WORK_POLICY,
  SolverRequestError,
  validateSolverRequest,
} from '../lib/solverOptimizer';
import type {
  ConstraintOperator,
  SolverGoal,
  SolverResult,
} from '../lib/solverOptimizer';

// The optimizer, its request/response types and its validation all live in
// lib/solverOptimizer.ts. They used to live here as a private function, which is
// why POST /api/solver had nothing to call and answered HTTP 500 for every
// request. This dialog is now purely the
// form around that library, and `sheetStore.solverRun` is the single binding
// between it and the workbook — so the API and the UI cannot drift apart.

interface ObjectiveDraft {
  cellRef: string;
  type: SolverGoal;
  targetValue?: number;
}

interface ConstraintDraft {
  id: string;
  cellRef: string;
  operator: ConstraintOperator;
  value: number;
}

interface VariableDraft {
  ref: string;
  min?: number;
  max?: number;
  integer?: boolean;
}

export function createSolverRequestGuard() {
  let requestId = 0;
  return {
    begin: () => ++requestId,
    cancel: () => { requestId++; },
    isCurrent: (id: number) => requestId === id,
  };
}

export function SolverTool({ onClose }: { onClose?: () => void }) {
  const theme = useAppStore(s => s.settings.theme);
  const dark = theme === 'dark';
  const solverRun = useSheetStore(s => s.solverRun);
  const setDirty = useAppStore(s => s.setDirty);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  const [objective, setObjective] = useState<ObjectiveDraft>({
    cellRef: '',
    type: 'maximize'
  });
  const [variables, setVariables] = useState<VariableDraft[]>([
    { ref: '', min: 0, max: 100 }
  ]);
  const [constraints, setConstraints] = useState<ConstraintDraft[]>([]);
  const [solving, setSolving] = useState(false);
  const [result, setResult] = useState<SolverResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The live solve's cancellation handle. A ref, not state: pressing Cancel must
  // reach the running search immediately, not on the next render.
  const abortRef = useRef<AbortController | null>(null);
  const requestGuardRef = useRef(createSolverRequestGuard());

  // Escape closes this dialog (App.tsx owns that), and the search outlives the
  // component because it is asynchronous. Abandon it on unmount rather than
  // leaving a detached solve probing the workbook with nowhere to report.
  useEffect(() => () => abortRef.current?.abort(), []);

  const addVariable = () => {
    setVariables([...variables, { ref: '', min: 0 }]);
  };

  const removeVariable = (index: number) => {
    setVariables(variables.filter((_, i) => i !== index));
  };

  const addConstraint = () => {
    setConstraints([
      ...constraints,
      { id: `constraint-${constraints.length}-${constraints.reduce((n, c) => n + c.cellRef.length, 0)}`, cellRef: '', operator: '<=', value: 0 }
    ]);
  };

  const removeConstraint = (id: string) => {
    setConstraints(constraints.filter(c => c.id !== id));
  };

  const solve = useCallback(async () => {
    const requestId = requestGuardRef.current.begin();
    setError(null);
    setResult(null);
    setSolving(true);

    try {
      // Validation is the library's, so the dialog and POST /api/solver reject
      // exactly the same inputs with exactly the same wording.
      const request = validateSolverRequest({
        objective: {
          cell: objective.cellRef,
          goal: objective.type,
          ...(objective.type === 'target' ? { targetValue: objective.targetValue ?? 0 } : {}),
        },
        variables: variables
          .filter(v => v.ref.trim() !== '')
          .map(v => ({ cell: v.ref, min: v.min, max: v.max, integer: v.integer })),
        constraints: constraints.map(c => ({
          cell: c.cellRef,
          operator: c.operator,
          value: c.value,
        })),
        // The library's OWN defaults, not a number picked here. A dialog that
        // asked for 1000 iterations while POST /api/solver defaulted to 500 gave
        // the two surfaces different answers for the same problem — and the
        // dialog is the one that freezes a person's window while it runs.
        maxIterations: SOLVER_LIMITS.defaultIterations,
        tolerance: SOLVER_LIMITS.defaultTolerance,
      });

      // Yield once so the button reaches its "Solving…" state before the first
      // slice of the search occupies the thread.
      await new Promise(resolve => setTimeout(resolve, 0));

      // solverRun snapshots and restores every variable cell around the search,
      // and only writes a solution back when the result is feasible — so a
      // rejected, failed, cancelled or infeasible run leaves the workbook
      // untouched instead of stranded on the last point the optimizer probed.
      // It also yields the thread every ~25 ms, which is what keeps this window
      // — including the Cancel button below — alive while it runs.
      const controller = new AbortController();
      abortRef.current = controller;
      const solved = await solverRun(request, { signal: controller.signal });
      if (!requestGuardRef.current.isCurrent(requestId)) return;
      setResult(solved);
      if (solved.feasible) setDirty(true);
    } catch (e) {
      if (!requestGuardRef.current.isCurrent(requestId)) return;
      setError(
        e instanceof SolverRequestError || e instanceof Error ? e.message : String(e),
      );
    } finally {
      if (requestGuardRef.current.isCurrent(requestId)) {
        abortRef.current = null;
        setSolving(false);
      }
    }
  }, [objective, variables, constraints, solverRun, setDirty]);

  const cancelSolve = useCallback(() => {
    requestGuardRef.current.cancel();
    abortRef.current?.abort();
  }, []);

  const bg = dark ? 'bg-gray-800' : 'bg-white';
  const text = dark ? 'text-gray-100' : 'text-gray-900';
  const border = dark ? 'border-gray-600' : 'border-gray-300';
  const inputBg = dark ? 'bg-gray-700 text-gray-100' : 'bg-white text-gray-900';
  const muted = dark ? 'text-gray-400' : 'text-gray-500';
  const btnPrimary = 'bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] hover:bg-[var(--fs-accent-hover)] disabled:opacity-50';
  const panelBg = dark ? 'bg-gray-750' : 'bg-gray-50';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => { if (onClose && e.target === e.currentTarget) onClose(); }}
    >
      {/* role/aria-modal/focus-trap/focus-restore come from useDialogA11y, the
          same wiring every other feature modal uses. Escape-to-close is handled
          globally in App.tsx. */}
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-labelledby="solver-dialog-title"
        data-testid="solver-dialog"
        className={`${bg} ${text} rounded-lg shadow-xl w-[480px] max-h-[90vh] flex flex-col`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${border}`}>
          <div className="flex items-center gap-2">
            <Calculator size={18} className="text-[var(--fs-accent)]" aria-hidden="true" />
            <h2 id="solver-dialog-title" className="font-semibold">Solver</h2>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              aria-label="Close Solver"
              data-testid="solver-close"
              className="p-1 hover:bg-gray-600 rounded"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Objective */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Set Objective</label>
            <input
              type="text"
              value={objective.cellRef}
              onChange={(e) => setObjective({ ...objective, cellRef: e.target.value.toUpperCase() })}
              placeholder="e.g., C10"
              className={`w-full px-3 py-2 border ${border} rounded text-sm ${inputBg}`}
            />
            <div className="flex gap-2">
              {(['maximize', 'minimize', 'target'] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setObjective({ ...objective, type })}
                  className={`flex-1 px-3 py-2 rounded text-sm font-medium transition-colors ${
                    objective.type === type ? btnPrimary : `${dark ? 'bg-gray-700 hover:bg-gray-600' : 'bg-gray-100 hover:bg-gray-200'}`
                  }`}
                >
                  {type.charAt(0).toUpperCase() + type.slice(1)}
                </button>
              ))}
            </div>
            {objective.type === 'target' && (
              <input
                type="number"
                value={objective.targetValue ?? ''}
                onChange={(e) => setObjective({ ...objective, targetValue: parseFloat(e.target.value) || 0 })}
                placeholder="Target value"
                className={`w-full px-3 py-2 border ${border} rounded text-sm ${inputBg}`}
              />
            )}
          </div>

          {/* Variable Cells */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Variable Cells</label>
              <button onClick={addVariable} className="flex items-center gap-1 text-xs text-[var(--fs-text)] hover:underline">
                <Plus size={12} /> Add
              </button>
            </div>
            {variables.map((variable, index) => (
              <div key={index} className="flex gap-2 items-center">
                <input
                  type="text"
                  value={variable.ref}
                  onChange={(e) => {
                    const newVars = [...variables];
                    newVars[index] = { ...newVars[index], ref: e.target.value.toUpperCase() };
                    setVariables(newVars);
                  }}
                  placeholder="Cell"
                  className={`flex-1 px-3 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                />
                <input
                  type="number"
                  value={variable.min ?? ''}
                  onChange={(e) => {
                    const newVars = [...variables];
                    newVars[index] = { ...newVars[index], min: e.target.value ? parseFloat(e.target.value) : undefined };
                    setVariables(newVars);
                  }}
                  placeholder="Min"
                  className={`w-20 px-2 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                />
                <input
                  type="number"
                  value={variable.max ?? ''}
                  onChange={(e) => {
                    const newVars = [...variables];
                    newVars[index] = { ...newVars[index], max: e.target.value ? parseFloat(e.target.value) : undefined };
                    setVariables(newVars);
                  }}
                  placeholder="Max"
                  className={`w-20 px-2 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                />
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={variable.integer ?? false}
                    onChange={(e) => {
                      const newVars = [...variables];
                      newVars[index] = { ...newVars[index], integer: e.target.checked };
                      setVariables(newVars);
                    }}
                  />
                  Int
                </label>
                {variables.length > 1 && (
                  <button onClick={() => removeVariable(index)} className="text-red-400 hover:text-red-300">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Constraints */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Constraints</label>
              <button onClick={addConstraint} className="flex items-center gap-1 text-xs text-[var(--fs-text)] hover:underline">
                <Plus size={12} /> Add
              </button>
            </div>
            {constraints.map((constraint) => (
              <div key={constraint.id} className="flex gap-2 items-center">
                <input
                  type="text"
                  value={constraint.cellRef}
                  onChange={(e) => {
                    setConstraints(constraints.map(c =>
                      c.id === constraint.id ? { ...c, cellRef: e.target.value.toUpperCase() } : c
                    ));
                  }}
                  placeholder="Cell"
                  className={`flex-1 px-3 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                />
                <select
                  value={constraint.operator}
                  onChange={(e) => {
                    setConstraints(constraints.map(c =>
                      c.id === constraint.id ? { ...c, operator: e.target.value as ConstraintOperator } : c
                    ));
                  }}
                  className={`px-2 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                >
                  <option value=">=">{'≥'}</option>
                  <option value="<=">{'≤'}</option>
                  <option value="=">=</option>
                </select>
                <input
                  type="number"
                  value={constraint.value}
                  onChange={(e) => {
                    setConstraints(constraints.map(c =>
                      c.id === constraint.id ? { ...c, value: parseFloat(e.target.value) || 0 } : c
                    ));
                  }}
                  className={`w-24 px-2 py-1.5 border ${border} rounded text-sm ${inputBg}`}
                />
                <button onClick={() => removeConstraint(constraint.id)} className="text-red-400 hover:text-red-300">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {constraints.length === 0 && (
              <p className={`text-xs ${muted}`}>No constraints. Solver will find unconstrained optimum.</p>
            )}
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-start gap-2 p-3 bg-red-900/30 border border-red-700 rounded text-sm text-red-300">
              <AlertCircle size={16} className="mt-0.5" />
              {error}
            </div>
          )}

          {/* Results.
              Three honest states, not two: a converged FEASIBLE solve, a solve
              that ran out of iterations while feasible, and one that could not
              satisfy the constraints at all. The last case writes nothing to the
              sheet, so calling it a "solution" would be a lie. */}
          {result && (
            <div
              data-testid="solver-result"
              className={`p-3 rounded border ${
                !result.feasible
                  ? 'border-red-600 bg-red-900/20'
                  : result.status === 'converged'
                    ? 'border-green-600 bg-green-900/20'
                    : 'border-yellow-600 bg-yellow-900/20'
              }`}
            >
              <div
                className={`flex items-center gap-2 mb-2 ${
                  !result.feasible
                    ? 'text-red-400'
                    : result.status === 'converged'
                      ? 'text-green-400'
                      : 'text-yellow-400'
                }`}
              >
                {result.feasible
                  ? <TrendingUp size={16} aria-hidden="true" />
                  : <AlertCircle size={16} aria-hidden="true" />}
                <span className="font-medium text-sm">
                  {!result.feasible
                    ? 'No Feasible Solution'
                    : result.status === 'converged'
                      ? 'Solution Found'
                      : 'Approximate Solution'}
                </span>
              </div>
              <div className="text-sm space-y-1">
                <div>Objective value: <span className="font-mono font-medium">{Number.isFinite(result.objectiveValue) ? result.objectiveValue.toFixed(6) : '—'}</span></div>
                <div>Iterations: {result.iterations}</div>
                {/* The work limit is called out on its own line rather than left
                    at the tail of `message`: "we stopped early" is a different
                    claim from "this is the answer", and a person reading a green
                    or yellow panel needs to see it without parsing a sentence. */}
                {result.integerSearchTruncated && (
                  <div className="text-yellow-400" data-testid="solver-integer-truncated">
                    Too many integer variables to check every nearby whole-number
                    combination — they were rounded independently, so a better whole-number
                    answer may exist.
                  </div>
                )}
                {result.evaluationLimitReached && (
                  <div className="text-yellow-400" data-testid="solver-work-limit">
                    Stopped at the {SOLVER_LIMITS.maxEvaluations}-recalculation work limit.
                    The search was cut short, so this is not necessarily the best point.
                  </div>
                )}
                {/* A time limit and a cancellation are DIFFERENT claims from the
                    work limit and from each other, so each gets its own line
                    rather than being folded into "approximate". */}
                {result.timeLimitReached && (
                  <div className="text-yellow-400" data-testid="solver-time-limit">
                    Stopped after {Math.round(SOLVER_WORK_POLICY.timeBudgetMs / 1000)} seconds —
                    this workbook recalculates too slowly to finish the search in that
                    time. The search was cut short, so this is not necessarily the best point.
                  </div>
                )}
                {result.cancelled && (
                  <div className="text-yellow-400" data-testid="solver-cancelled">
                    You cancelled this solve, so the search did not finish.
                  </div>
                )}
                {result.variables.map((v) => (
                  <div key={v.cell}>{v.cell} = <span className="font-mono font-medium">{v.value.toFixed(6)}</span></div>
                ))}
                {result.constraints.filter(c => !c.satisfied).map((c) => (
                  <div key={c.cell} className="text-red-400">
                    {c.cell} {c.operator} {c.value} — reached {Number.isFinite(c.achieved) ? c.achieved.toFixed(6) : '—'}
                  </div>
                ))}
                <div className={muted}>{result.message}</div>
                {/* Cancelling withdraws the request, so a cancelled run writes
                    nothing even when the point it had reached was feasible. */}
                {(!result.feasible || result.cancelled) && (
                  <div className={muted}>Your sheet was left unchanged.</div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className={`p-4 border-t ${border} flex gap-2`}>
          <button
            onClick={solve}
            disabled={solving || !objective.cellRef || variables.every(v => !v.ref)}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded ${btnPrimary} disabled:cursor-not-allowed`}
          >
            {solving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Solving...</span>
              </>
            ) : (
              <>
                <Play size={16} />
                <span>Solve</span>
              </>
            )}
          </button>
          {/* Only meaningful because the search yields the thread: a synchronous
              solve could render this button but never process the click. */}
          {solving && (
            <button
              onClick={cancelSolve}
              data-testid="solver-cancel"
              className={`px-4 py-2 rounded border ${border} ${dark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'}`}
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
