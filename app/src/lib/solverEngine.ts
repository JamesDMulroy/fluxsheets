/**
 * Solver Engine — Goal Seek, Scenarios, and What-If Analysis.
 *
 * Provides Goal Seek (find input for target output),
 * Scenario Manager (named parameter sets), and Data Tables (1D/2D
 * sensitivity analysis). Essential for financial modeling and engineering.
 */

import type { CellValue, CellKey } from '../types';

// ── Goal Seek ──

export interface GoalSeekConfig {
  /** Cell containing the formula to target */
  targetCell: CellKey;
  /** Desired value for the target cell */
  targetValue: number;
  /** Cell to change (input variable) */
  changingCell: CellKey;
  /** Maximum iterations */
  maxIterations: number;
  /** Convergence tolerance */
  tolerance: number;
}

export interface GoalSeekResult {
  found: boolean;
  value: number;
  targetAchieved: number;
  iterations: number;
  error: number;
  convergenceHistory: number[];
}

/**
 * Goal Seek using secant method with bisection fallback.
 * @param evaluate - Function that sets the changing cell value and returns the target cell value
 */
export function goalSeek(
  config: GoalSeekConfig,
  evaluate: (inputValue: number) => number,
): GoalSeekResult {
  const { targetValue, maxIterations, tolerance } = config;
  const history: number[] = [];

  // Initial guesses
  let x0 = 0;
  let x1 = 1;
  let f0 = evaluate(x0) - targetValue;
  let f1 = evaluate(x1) - targetValue;
  history.push(Math.abs(f0), Math.abs(f1));

  // If first guess is already close enough
  if (Math.abs(f0) < tolerance) {
    return { found: true, value: x0, targetAchieved: evaluate(x0), iterations: 1, error: Math.abs(f0), convergenceHistory: history };
  }
  if (Math.abs(f1) < tolerance) {
    return { found: true, value: x1, targetAchieved: evaluate(x1), iterations: 2, error: Math.abs(f1), convergenceHistory: history };
  }

  // Secant method
  for (let i = 2; i < maxIterations; i++) {
    if (Math.abs(f1 - f0) < 1e-15) {
      // Denominator too small, perturb
      x1 += 0.001;
      f1 = evaluate(x1) - targetValue;
    }

    const x2 = x1 - f1 * (x1 - x0) / (f1 - f0);
    const f2 = evaluate(x2) - targetValue;
    history.push(Math.abs(f2));

    if (Math.abs(f2) < tolerance) {
      return { found: true, value: x2, targetAchieved: evaluate(x2), iterations: i + 1, error: Math.abs(f2), convergenceHistory: history };
    }

    // Check for divergence and switch to bisection
    if (Math.abs(f2) > Math.abs(f1) * 10) {
      const bisectResult = bisectionSearch(targetValue, x0 < x1 ? x0 : x1, x0 < x1 ? x1 : x0, maxIterations - i, tolerance, evaluate);
      return { ...bisectResult, convergenceHistory: [...history, ...bisectResult.convergenceHistory] };
    }

    x0 = x1;
    f0 = f1;
    x1 = x2;
    f1 = f2;
  }

  return { found: false, value: x1, targetAchieved: evaluate(x1), iterations: maxIterations, error: Math.abs(f1), convergenceHistory: history };
}

/** Bisection fallback for when secant diverges */
function bisectionSearch(
  targetValue: number,
  lo: number,
  hi: number,
  maxIter: number,
  tolerance: number,
  evaluate: (v: number) => number,
): GoalSeekResult {
  const history: number[] = [];

  // Expand range if signs don't differ
  let fLo = evaluate(lo) - targetValue;
  let fHi = evaluate(hi) - targetValue;

  if (fLo * fHi > 0) {
    // Try expanding the range
    for (let scale = 2; scale <= 1024; scale *= 2) {
      lo = lo - scale;
      hi = hi + scale;
      fLo = evaluate(lo) - targetValue;
      fHi = evaluate(hi) - targetValue;
      if (fLo * fHi <= 0) break;
    }
  }

  for (let i = 0; i < maxIter; i++) {
    const mid = (lo + hi) / 2;
    const fMid = evaluate(mid) - targetValue;
    history.push(Math.abs(fMid));

    if (Math.abs(fMid) < tolerance || (hi - lo) / 2 < tolerance) {
      return { found: true, value: mid, targetAchieved: evaluate(mid), iterations: i + 1, error: Math.abs(fMid), convergenceHistory: history };
    }

    if (fLo * fMid < 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }

  const finalValue = (lo + hi) / 2;
  return { found: false, value: finalValue, targetAchieved: evaluate(finalValue), iterations: maxIter, error: Math.abs(evaluate(finalValue) - targetValue), convergenceHistory: history };
}

// ── Scenario Manager ──

export interface Scenario {
  id: string;
  name: string;
  description: string;
  /** Cell → value pairs */
  values: Record<CellKey, CellValue>;
  /** When created */
  createdAt: number;
  /** Whether this is the "current" scenario */
  isActive: boolean;
}

export interface ScenarioSummary {
  scenarioName: string;
  /** Result cells with their computed values */
  results: Record<CellKey, CellValue>;
}

let scenarios: Scenario[] = [];

/** Create a new scenario */
export function createScenario(name: string, description: string, values: Record<CellKey, CellValue>): Scenario {
  const scenario: Scenario = {
    id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    description,
    values: { ...values },
    createdAt: Date.now(),
    isActive: false,
  };
  scenarios.push(scenario);
  return scenario;
}

/** Get all scenarios */
export function getScenarios(): Scenario[] {
  return JSON.parse(JSON.stringify(scenarios)) as Scenario[];
}

/** Get a scenario by ID */
export function getScenario(id: string): Scenario | undefined {
  return scenarios.find(s => s.id === id);
}

/** Update scenario values */
export function updateScenario(id: string, values: Record<CellKey, CellValue>): void {
  const s = scenarios.find(sc => sc.id === id);
  if (s) s.values = { ...values };
}

/** Delete a scenario */
export function deleteScenario(id: string): void {
  scenarios = scenarios.filter(s => s.id !== id);
}

/**
 * Apply a scenario — returns the cell values that should be set.
 * The caller is responsible for actually setting them in the spreadsheet.
 */
export function applyScenario(id: string): Record<CellKey, CellValue> | null {
  const s = scenarios.find(sc => sc.id === id);
  if (!s) return null;
  scenarios.forEach(sc => { sc.isActive = sc.id === id; });
  return { ...s.values };
}

/**
 * Generate a scenario summary table.
 * @param resultCells - Cells to include in the summary
 * @param evaluate - Function that applies scenario values and returns result cell values
 */
export function generateScenarioSummary(
  _resultCells: CellKey[],
  evaluate: (scenarioValues: Record<CellKey, CellValue>) => Record<CellKey, CellValue>,
): ScenarioSummary[] {
  return scenarios.map(s => {
    const evaluated = evaluate(s.values);
    return {
      scenarioName: s.name,
      results: Object.fromEntries(_resultCells.flatMap(cell =>
        Object.prototype.hasOwnProperty.call(evaluated, cell) ? [[cell, evaluated[cell]]] : [],
      )),
    };
  });
}

/** Export scenarios as JSON */
export function exportScenarios(): string {
  return JSON.stringify(scenarios, null, 2);
}

/** Import scenarios from JSON */
export function importScenarios(json: string): number {
  const imported = JSON.parse(json) as Scenario[];
  let count = 0;
  for (const s of imported) {
    if (!scenarios.find(existing => existing.id === s.id)) {
      scenarios.push(s);
      count++;
    }
  }
  return count;
}

// ── Data Tables (Sensitivity Analysis) ──

export interface DataTable1DConfig {
  /** Row/column input values */
  inputValues: number[];
  /** Cell that the input values substitute into */
  inputCell: CellKey;
  /** Formula cell to evaluate */
  formulaCell: CellKey;
  /** Orientation */
  orientation: 'row' | 'column';
}

export interface DataTable2DConfig {
  /** Row input values */
  rowInputValues: number[];
  /** Column input values */
  colInputValues: number[];
  /** Row input cell */
  rowInputCell: CellKey;
  /** Column input cell */
  colInputCell: CellKey;
  /** Formula cell */
  formulaCell: CellKey;
}

export interface DataTable1DResult {
  inputs: number[];
  outputs: number[];
}

export interface DataTable2DResult {
  rowInputs: number[];
  colInputs: number[];
  /** 2D array of outputs[row][col] */
  outputs: number[][];
}

/**
 * Compute a 1D data table (sensitivity to one variable).
 * @param evaluate - Function that sets the input cell and returns the formula cell value
 */
export function computeDataTable1D(
  config: DataTable1DConfig,
  evaluate: (inputValue: number) => number,
): DataTable1DResult {
  const outputs = config.inputValues.map(v => evaluate(v));
  return { inputs: [...config.inputValues], outputs };
}

/**
 * Compute a 2D data table (sensitivity to two variables).
 * @param evaluate - Function that sets both input cells and returns the formula cell value
 */
export function computeDataTable2D(
  config: DataTable2DConfig,
  evaluate: (rowInput: number, colInput: number) => number,
): DataTable2DResult {
  const outputs: number[][] = [];
  for (const rowVal of config.rowInputValues) {
    const row: number[] = [];
    for (const colVal of config.colInputValues) {
      row.push(evaluate(rowVal, colVal));
    }
    outputs.push(row);
  }
  return {
    rowInputs: [...config.rowInputValues],
    colInputs: [...config.colInputValues],
    outputs,
  };
}

// ── Break-Even Analysis ──

export interface BreakEvenResult {
  breakEvenPoint: number;
  /** Revenue at break-even */
  breakEvenRevenue: number;
  /** Whether a break-even point was found */
  found: boolean;
}

/**
 * Find the break-even point where revenue equals cost.
 * @param revenue - Function that computes revenue for a given quantity
 * @param cost - Function that computes cost for a given quantity
 * @param searchRange - [min, max] range to search
 */
export function findBreakEven(
  revenue: (quantity: number) => number,
  cost: (quantity: number) => number,
  searchRange: [number, number] = [0, 10000],
  tolerance: number = 0.01,
): BreakEvenResult {
  const evaluate = (q: number) => revenue(q) - cost(q);
  const result = goalSeek(
    {
      targetCell: '' as CellKey,
      targetValue: 0,
      changingCell: '' as CellKey,
      maxIterations: 100,
      tolerance,
    },
    evaluate,
  );

  if (result.found) {
    return {
      breakEvenPoint: result.value,
      breakEvenRevenue: revenue(result.value),
      found: true,
    };
  }

  // Linear search fallback
  const [lo, hi] = searchRange;
  const step = (hi - lo) / 1000;
  for (let q = lo; q <= hi; q += step) {
    if (Math.abs(evaluate(q)) < tolerance * 10) {
      return { breakEvenPoint: q, breakEvenRevenue: revenue(q), found: true };
    }
  }

  return { breakEvenPoint: 0, breakEvenRevenue: 0, found: false };
}

/** Reset all scenarios (for testing) */
export function resetScenarios(): void {
  scenarios = [];
}
