/**
 * Goal Seek — Reverse computation to find input values for desired outputs.
 *
 * Finds the input value needed to achieve a target result in a formula.
 * Uses Newton-Raphson and bisection methods for convergence. Supports
 * single-variable goal seek, data tables (1 & 2 variable), scenario
 * manager, and sensitivity analysis.
 */

export type SolverMethod = 'newton-raphson' | 'bisection' | 'secant' | 'brent';
export type ScenarioStatus = 'active' | 'saved' | 'archived';

export interface GoalSeekParams {
  /** Cell reference containing the formula */
  targetCell: string;
  /** Desired target value */
  targetValue: number;
  /** Cell to change (input variable) */
  changingCell: string;
  /** Initial guess */
  initialGuess: number;
  /** Convergence tolerance */
  tolerance: number;
  /** Maximum iterations */
  maxIterations: number;
  /** Solver method */
  method: SolverMethod;
  /** Lower bound for search */
  lowerBound: number;
  /** Upper bound for search */
  upperBound: number;
}

export interface GoalSeekResult {
  id: string;
  success: boolean;
  inputValue: number;
  achievedValue: number;
  error: number;
  iterations: number;
  convergenceHistory: Array<{ iteration: number; value: number; error: number }>;
  duration: number;
  method: SolverMethod;
  message: string;
}

export interface DataTable1D {
  id: string;
  name: string;
  inputCell: string;
  formulaCell: string;
  inputValues: number[];
  results: number[];
}

export interface DataTable2D {
  id: string;
  name: string;
  rowInputCell: string;
  colInputCell: string;
  formulaCell: string;
  rowValues: number[];
  colValues: number[];
  results: number[][];
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  status: ScenarioStatus;
  changingCells: Array<{ cell: string; value: number }>;
  resultCells: string[];
  results: Array<{ cell: string; value: number }>;
  createdAt: number;
}

export interface SensitivityResult {
  inputCell: string;
  baseValue: number;
  variations: Array<{
    inputValue: number;
    outputValue: number;
    percentChange: number;
    sensitivity: number;
  }>;
  elasticity: number;
}

// ── State ──

const seekResults = new Map<string, GoalSeekResult>();
const dataTables1D = new Map<string, DataTable1D>();
const dataTables2D = new Map<string, DataTable2D>();
const scenarios = new Map<string, Scenario>();
let nextId = 1;

function genId(prefix: string): string {
  return `${prefix}-${Date.now()}-${nextId++}`;
}

// ── Goal Seek Engine ──

export function goalSeek(
  params: GoalSeekParams,
  evaluator: (inputValue: number) => number,
): GoalSeekResult {
  const start = Date.now();
  const history: GoalSeekResult['convergenceHistory'] = [];

  const resultId = genId('seek');
  let result: GoalSeekResult;

  switch (params.method) {
    case 'newton-raphson':
      result = newtonRaphson(params, evaluator, history);
      break;
    case 'bisection':
      result = bisection(params, evaluator, history);
      break;
    case 'secant':
      result = secantMethod(params, evaluator, history);
      break;
    case 'brent':
      result = brentMethod(params, evaluator, history);
      break;
    default:
      result = newtonRaphson(params, evaluator, history);
  }

  result.id = resultId;
  result.duration = Date.now() - start;
  result.convergenceHistory = history;
  seekResults.set(resultId, result);
  return result;
}

function newtonRaphson(
  params: GoalSeekParams,
  f: (x: number) => number,
  history: GoalSeekResult['convergenceHistory'],
): GoalSeekResult {
  let x = params.initialGuess;
  const h = 1e-8;

  for (let i = 0; i < params.maxIterations; i++) {
    const fx = f(x) - params.targetValue;
    const error = Math.abs(fx);
    history.push({ iteration: i, value: x, error });

    if (error < params.tolerance) {
      return makeResult(true, x, f(x), error, i + 1, 'newton-raphson', 'Converged');
    }

    const fxh = f(x + h) - params.targetValue;
    const derivative = (fxh - fx) / h;

    if (Math.abs(derivative) < 1e-15) {
      return makeResult(false, x, f(x), error, i + 1, 'newton-raphson', 'Derivative near zero');
    }

    x = x - fx / derivative;
    x = Math.max(params.lowerBound, Math.min(params.upperBound, x));
  }

  return makeResult(false, x, f(x), Math.abs(f(x) - params.targetValue), params.maxIterations, 'newton-raphson', 'Max iterations reached');
}

function bisection(
  params: GoalSeekParams,
  f: (x: number) => number,
  history: GoalSeekResult['convergenceHistory'],
): GoalSeekResult {
  let a = params.lowerBound;
  let b = params.upperBound;
  let fa = f(a) - params.targetValue;
  const fb = f(b) - params.targetValue;
  if (Math.abs(fa) < params.tolerance) {
    return makeResult(true, a, f(a), Math.abs(fa), 0, 'bisection', 'Converged');
  }
  if (Math.abs(fb) < params.tolerance) {
    return makeResult(true, b, f(b), Math.abs(fb), 0, 'bisection', 'Converged');
  }
  if (fa * fb > 0) {
    return makeResult(false, a, f(a), Math.abs(fa), 0, 'bisection', 'Target not bracketed');
  }
  let mid = (a + b) / 2;

  for (let i = 0; i < params.maxIterations; i++) {
    mid = (a + b) / 2;
    const fmid = f(mid) - params.targetValue;
    const error = Math.abs(fmid);
    history.push({ iteration: i, value: mid, error });

    if (error < params.tolerance) {
      return makeResult(true, mid, f(mid), error, i + 1, 'bisection', 'Converged');
    }

    if (fa * fmid < 0) {
      b = mid;
    } else {
      a = mid;
      fa = fmid;
    }
  }

  return makeResult(false, mid, f(mid), Math.abs(f(mid) - params.targetValue), params.maxIterations, 'bisection', 'Max iterations reached');
}

function secantMethod(
  params: GoalSeekParams,
  f: (x: number) => number,
  history: GoalSeekResult['convergenceHistory'],
): GoalSeekResult {
  let x0 = params.initialGuess;
  let x1 = x0 + 0.01;

  for (let i = 0; i < params.maxIterations; i++) {
    const f0 = f(x0) - params.targetValue;
    const f1 = f(x1) - params.targetValue;
    const error = Math.abs(f1);
    history.push({ iteration: i, value: x1, error });

    if (error < params.tolerance) {
      return makeResult(true, x1, f(x1), error, i + 1, 'secant', 'Converged');
    }

    const denom = f1 - f0;
    if (Math.abs(denom) < 1e-15) {
      return makeResult(false, x1, f(x1), error, i + 1, 'secant', 'Division by zero');
    }

    const x2 = x1 - f1 * (x1 - x0) / denom;
    x0 = x1;
    x1 = Math.max(params.lowerBound, Math.min(params.upperBound, x2));
  }

  return makeResult(false, x1, f(x1), Math.abs(f(x1) - params.targetValue), params.maxIterations, 'secant', 'Max iterations reached');
}

function brentMethod(
  params: GoalSeekParams,
  f: (x: number) => number,
  history: GoalSeekResult['convergenceHistory'],
): GoalSeekResult {
  let a = params.lowerBound;
  let b = params.upperBound;
  let fa = f(a) - params.targetValue;
  let fb = f(b) - params.targetValue;

  if (fa * fb > 0) {
    return makeResult(false, a, f(a), Math.abs(fa), 0, 'brent', 'Target not bracketed');
  }

  let c = a, fc = fa, d = b - a, e = d;

  for (let i = 0; i < params.maxIterations; i++) {
    if (fb * fc > 0) { c = a; fc = fa; d = b - a; e = d; }
    if (Math.abs(fc) < Math.abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }

    const tol = 2e-12 * Math.abs(b) + params.tolerance / 2;
    const m = (c - b) / 2;
    history.push({ iteration: i, value: b, error: Math.abs(fb) });

    if (Math.abs(fb) < params.tolerance || Math.abs(m) <= tol) {
      return makeResult(true, b, f(b), Math.abs(fb), i + 1, 'brent', 'Converged');
    }

    if (Math.abs(e) >= tol && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number, q: number;
      if (a === c) { p = 2 * m * s; q = 1 - s; }
      else { const r = fb / fc; q = fa / fc; p = s * (2 * m * q * (q - r) - (b - a) * (r - 1)); q = (q - 1) * (r - 1) * (s - 1); }
      if (p > 0) q = -q; else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(tol * q), Math.abs(e * q))) { e = d; d = p / q; }
      else { d = m; e = m; }
    } else { d = m; e = m; }

    a = b; fa = fb;
    b += Math.abs(d) > tol ? d : (m > 0 ? tol : -tol);
    fb = f(b) - params.targetValue;
  }

  return makeResult(false, b, f(b), Math.abs(f(b) - params.targetValue), params.maxIterations, 'brent', 'Max iterations reached');
}

function makeResult(success: boolean, inputValue: number, achievedValue: number, error: number, iterations: number, method: SolverMethod, message: string): GoalSeekResult {
  return { id: '', success, inputValue, achievedValue, error, iterations, convergenceHistory: [], duration: 0, method, message };
}

// ── Data Tables ──

export function createDataTable1D(
  name: string,
  inputCell: string,
  formulaCell: string,
  inputValues: number[],
  evaluator: (inputValue: number) => number,
): DataTable1D {
  const results = inputValues.map(v => evaluator(v));
  const table: DataTable1D = {
    id: genId('dt1'),
    name, inputCell, formulaCell, inputValues, results,
  };
  dataTables1D.set(table.id, table);
  return table;
}

export function createDataTable2D(
  name: string,
  rowInputCell: string,
  colInputCell: string,
  formulaCell: string,
  rowValues: number[],
  colValues: number[],
  evaluator: (rowValue: number, colValue: number) => number,
): DataTable2D {
  const results: number[][] = [];
  for (const rv of rowValues) {
    const row: number[] = [];
    for (const cv of colValues) {
      row.push(evaluator(rv, cv));
    }
    results.push(row);
  }

  const table: DataTable2D = {
    id: genId('dt2'),
    name, rowInputCell, colInputCell, formulaCell, rowValues, colValues, results,
  };
  dataTables2D.set(table.id, table);
  return table;
}

export function getDataTable1D(id: string): DataTable1D | null {
  return dataTables1D.get(id) ?? null;
}

export function getDataTable2D(id: string): DataTable2D | null {
  return dataTables2D.get(id) ?? null;
}

// ── Scenario Manager ──

export function createScenario(
  name: string,
  changingCells: Array<{ cell: string; value: number }>,
  resultCells: string[],
  evaluator: (values: Map<string, number>) => Map<string, number>,
  description = '',
): Scenario {
  const valueMap = new Map(changingCells.map(c => [c.cell, c.value]));
  const resultMap = evaluator(valueMap);
  const results = resultCells.map(cell => ({ cell, value: resultMap.get(cell) ?? 0 }));

  const scenario: Scenario = {
    id: genId('scen'),
    name, description,
    status: 'active',
    changingCells, resultCells, results,
    createdAt: Date.now(),
  };
  scenarios.set(scenario.id, scenario);
  return scenario;
}

export function getScenario(id: string): Scenario | null {
  return scenarios.get(id) ?? null;
}

export function deleteScenario(id: string): boolean {
  return scenarios.delete(id);
}

export function listScenarios(): Scenario[] {
  return [...scenarios.values()];
}

export function compareScenarios(ids: string[]): Array<{ cell: string; values: Array<{ scenarioName: string; value: number }> }> {
  const scenarioList = ids.map(id => scenarios.get(id)).filter(Boolean) as Scenario[];
  if (scenarioList.length === 0) return [];

  const allCells = new Set<string>();
  for (const s of scenarioList) {
    for (const r of s.results) allCells.add(r.cell);
    for (const c of s.changingCells) allCells.add(c.cell);
  }

  const comparison: Array<{ cell: string; values: Array<{ scenarioName: string; value: number }> }> = [];
  for (const cell of allCells) {
    const values = scenarioList.map(s => {
      const result = s.results.find(r => r.cell === cell);
      const changing = s.changingCells.find(c => c.cell === cell);
      return { scenarioName: s.name, value: result?.value ?? changing?.value ?? 0 };
    });
    comparison.push({ cell, values });
  }

  return comparison;
}

// ── Sensitivity Analysis ──

export function sensitivityAnalysis(
  inputCell: string,
  baseValue: number,
  outputEvaluator: (inputValue: number) => number,
  steps = 10,
  range = 0.5,
): SensitivityResult {
  const baseOutput = outputEvaluator(baseValue);
  const variations: SensitivityResult['variations'] = [];

  for (let i = -steps; i <= steps; i++) {
    const pct = (i / steps) * range;
    const inputValue = baseValue * (1 + pct);
    const outputValue = outputEvaluator(inputValue);
    const outputPctChange = baseOutput !== 0 ? ((outputValue - baseOutput) / baseOutput) * 100 : 0;

    variations.push({
      inputValue,
      outputValue,
      percentChange: pct * 100,
      sensitivity: pct !== 0 ? outputPctChange / (pct * 100) : 0,
    });
  }

  const avgSensitivity = variations.filter(v => v.percentChange !== 0);
  const elasticity = avgSensitivity.length > 0
    ? avgSensitivity.reduce((s, v) => s + Math.abs(v.sensitivity), 0) / avgSensitivity.length
    : 0;

  return { inputCell, baseValue, variations, elasticity };
}

// ── Results ──

export function getSeekResult(id: string): GoalSeekResult | null {
  return seekResults.get(id) ?? null;
}

export function listSeekResults(): GoalSeekResult[] {
  return [...seekResults.values()];
}

export function clearAll(): void {
  seekResults.clear();
  dataTables1D.clear();
  dataTables2D.clear();
  scenarios.clear();
}
