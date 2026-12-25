/**
 * Constrained optimization — the paid "Solver" feature, as a PURE library.
 *
 * This is the single implementation behind both callers:
 *   - `components/SolverTool.tsx`  (the interactive dialog)
 *   - `api/bridge.ts` `solver_run` (POST /api/solver)
 *
 * It was previously a private function inside `SolverTool.tsx`, which is why the
 * REST route had nothing to call and answered HTTP 500 for every request.
 *
 * Purity is the point. The search reads and writes no store, no cell and no
 * random number: the caller supplies an `evaluate` callback and gets a result
 * back. That makes the algorithm testable on closed-form problems with known
 * optima, and it makes the two callers provably the same solver rather than two
 * drifting copies.
 *
 * The search is also RESUMABLE. `solveSteps` is a generator that performs one
 * model evaluation per `yield`, so a caller can run it in bounded slices and give
 * the thread back in between. `solveCooperatively` is the driver production uses;
 * `solve` is the no-pause drain the algorithm tests use. Both run the same
 * generator, so pausing cannot make the UI and the API disagree. Why this exists:
 * one evaluation is a whole-workbook recalculation costing anywhere from 0.24 ms
 * to 41.8 ms depending on the user's workbook, so a purely synchronous solve
 * froze the window for 9.6–83.6 s at the current evaluation ceiling. See the
 * Bounds note below and `SolverWorkPolicy`.
 *
 * Determinism: the simplex is seeded from the caller's starting point by a fixed
 * rule, every step is arithmetic, and there is no `Math.random` or `Date.now` in
 * the search itself — the ONLY clock is in the driver, deciding when to pause.
 * Where it pauses cannot change a number, so the same request against the same
 * model returns the same result whether it is drained or sliced. The single
 * exception is explicit and reported: a run stopped by the driver's time budget
 * or by a cancellation returns what it had, with `status` set to `"time-limit"`
 * or `"cancelled"`.
 *
 * NOT claimed: this is Nelder-Mead with a quadratic penalty. It finds a LOCAL
 * optimum of a continuous model and has no global-optimality guarantee.
 * `integer: true` is a BOUNDED LOCAL integer search — it optimizes the
 * continuous relaxation, then searches the integer corners adjacent to that
 * relaxed point and keeps the best FEASIBLE one. It is not branch-and-bound, not
 * a mixed-integer program, and can miss an integer optimum that is not adjacent
 * to the relaxed optimum; when no adjacent integer point is feasible it reports
 * infeasibility rather than writing an inferior rounded value. Above
 * `maxIntegerCandidates` corners — i.e. more than six fractional integer
 * variables — the corner search is skipped altogether for independent
 * nearest-rounding, which can turn a solvable problem into a reported
 * infeasibility; `integerSearchTruncated` says when that happened. `SolverResult`
 * (`status`, `feasible`, `evaluations`, `evaluationLimitReached`,
 * `timeLimitReached`, `cancelled`, `integerSearchTruncated`, `cooperative`,
 * `message`) and the dialog say so.
 */

import { MAX_COLS, MAX_ROWS } from "../types";

// ── Bounds ───────────────────────────────────────────────────────────────────
//
// A request arrives from an HTTP body, so every dimension that drives work is
// capped — and the real guarantee is `maxEvaluations`, a hard ceiling on the
// TOTAL number of model evaluations one `solve` call may perform. `solve`
// enforces it with a counter that covers simplex seeding, every penalty round,
// the bounded integer refinement, and the final read-backs; once the ceiling is
// reached the search stops and returns the best point found so far.
//
// This bounds WORK. It does NOT bound wall-clock, and it was a mistake to talk
// as though it did. Each evaluation is a synchronous full recalculation of the
// caller's model — for the store caller, a whole-workbook recalc — and its cost
// belongs to the user's workbook, not to this file: measured below, one
// evaluation ranges over a factor of 170 depending on shape. 2,000 evaluations
// is therefore about half a second on one workbook and 84 seconds on another.
// No single evaluation count can be "responsive"; only a clock can.
//
// Measured on this engine (Node 22, `recalcDirty` on the active sheet, one
// evaluation = write the variable cells + recalc + read objective/constraints):
//
//   workbook shape                                    ms / evaluation
//   ------------------------------------------------  ---------------
//   tiny model, 20k unrelated formula cells                     0.24
//   tiny model, 50k unrelated formula cells                     0.55
//   5,000-cell dependent formula chain                          4.8
//   20,000-cell dependent formula chain                        41.8
//
// `recalcDirty` rebuilds a reverse-dependency index over EVERY formula in the
// sheet on every call, so even a three-cell model pays a floor proportional to
// workbook size, and a model the variables actually feed pays the whole cone.
// At the original 20,000-evaluation ceiling that is ~95 s on the 5,000-cell
// chain and ~14 MINUTES on the 20,000-cell one. Lowering it to 2,000 bought
// ~9.6 s and ~83.6 s respectively — still an unbroken frozen window, which is
// why the ceiling alone was never the fix.
//
// So the ceiling below bounds WORK (deterministically, machine-independently),
// and `SolverWorkPolicy` / `solveCooperatively` further down bound WALL-CLOCK:
// the search is a generator that pauses between evaluations, the driver hands
// the thread back every `sliceMs`, and the whole solve stops at `timeBudgetMs`.
// The longest unbroken block is a slice plus the one evaluation that crossed it
// plus the caller's quiesce. Measured through the store on that 20,000-cell
// chain: a single 9,910 ms block becomes 138 blocks with a 57 ms median, a 77 ms
// 90th percentile and a 334 ms worst — reported per run in
// `SolverResult.cooperative.longestBlockMs` rather than asserted. The dialog
// still shows a "Solving…" state, but it now stays interactive and offers
// Cancel, and the workbook is put back to the user's own values before every
// pause.

export const SOLVER_LIMITS = {
  maxVariables: 20,
  maxConstraints: 50,
  maxIterations: 5_000,
  defaultIterations: 500,
  /**
   * Hard ceiling on total model evaluations per `solve`, enforced by a counter
   * that also covers seeding, integer refinement and the final read.
   *
   * 2,000 is chosen from two measurements, not from what the algorithm could
   * consume:
   *
   *   • COVERAGE. A `defaultIterations` (500) search at the full 20-variable
   *     cap costs 622–867 evaluations across four standard test objectives
   *     (smooth quadratic, Rosenbrock, L1, Chebyshev) — worst observed 867.
   *     2,000 leaves better than 2× headroom over that worst case, so the
   *     default search is not truncated on any model measured.
   *
   *   • TOTAL WORK. At the measured 4.8 ms/evaluation of a 5,000-cell dependent
   *     formula chain, 2,000 evaluations is ~9.6 s of total solve time (~83.6 s
   *     on a 20,000-cell chain), against ~95 s and ~14 min at the old 20,000.
   *
   * What it is NOT is a responsiveness bound. 9.6 s of TOTAL work is fine when
   * it is delivered in ~25 ms slices with the thread handed back between them;
   * it was never fine as one unbroken block, and lowering the count from 20,000
   * to 2,000 only made the block shorter. `SolverWorkPolicy` owns wall-clock;
   * this number owns determinism — the same request performs the same work on
   * every machine, which is what lets the tests assert exact counts.
   *
   * It is deliberately CONSERVATIVE rather than generous. A request that wants
   * more search than this does not get it silently truncated: `status` becomes
   * `"max-iterations"`, `evaluationLimitReached` is true, and the message says
   * the work limit stopped it. Raising the ceiling is a decision to make a user
   * wait proportionally longer, and should be taken with the table above in
   * hand — not because a hard problem "needs" it.
   *
   * NOTE: because the ceiling is below what a long search consumes, a request
   * asking for the full `maxIterations` (5,000) will normally stop here rather
   * than at its iteration budget — observed 6.5e3–7.8e3 evaluations uncapped at
   * 20 variables. That is the intended trade and it is reported, not hidden.
   */
  maxEvaluations: 2_000,
  /**
   * Ceiling on how many integer corner-candidates the bounded integer
   * refinement enumerates (2^k for k fractional integer variables). Above it,
   * refinement falls back to independent nearest-rounding so integer work — like
   * every other phase — stays inside `maxEvaluations`.
   */
  maxIntegerCandidates: 64,
  minTolerance: 1e-15,
  maxTolerance: 1,
  defaultTolerance: 1e-8,
  /** Bounds and constraint right-hand sides must be finite and sane. */
  maxMagnitude: 1e12,
} as const;

// ── Request / response types ─────────────────────────────────────────────────

export type SolverGoal = "maximize" | "minimize" | "target";
export type ConstraintOperator = "<=" | ">=" | "=";

export interface SolverObjective {
  /** A1-style reference of the cell holding the value being optimized. */
  cell: string;
  goal: SolverGoal;
  /** Required when `goal` is `"target"`; ignored otherwise. */
  targetValue?: number;
}

export interface SolverVariable {
  /** A1-style reference of a cell the solver may change. */
  cell: string;
  min?: number;
  max?: number;
  /** Round the final value to an integer. See the note at the top of the file. */
  integer?: boolean;
}

export interface SolverConstraint {
  /** A1-style reference of the cell the constraint applies to. */
  cell: string;
  operator: ConstraintOperator;
  value: number;
}

export interface SolverRequest {
  objective: SolverObjective;
  variables: SolverVariable[];
  constraints: SolverConstraint[];
  maxIterations: number;
  tolerance: number;
}

/** What the caller's model reports for one candidate point. */
export interface SolverEvaluation {
  objective: number;
  /** One value per request constraint, in the same order. */
  constraints: number[];
}

export interface SolverConstraintReport extends SolverConstraint {
  achieved: number;
  satisfied: boolean;
  /**
   * How far outside the feasible region the returned point sits for this
   * constraint, 0 when strictly satisfied. Reported rather than hidden: a
   * penalty method leaves a small residual by construction, and a caller
   * comparing against a hard business limit deserves the actual number.
   */
  residualViolation: number;
}

export interface SolverVariableReport {
  cell: string;
  value: number;
}

/**
 * How the search ended, in one machine-readable word.
 *
 * `"max-iterations"` covers both deterministic work stops — the caller's
 * `maxIterations` and the `maxEvaluations` ceiling; `evaluationLimitReached`
 * distinguishes them. `"time-limit"` and `"cancelled"` are the cooperative
 * driver's stops (see `solveCooperatively`) and are their own values precisely
 * because they are NOT deterministic: the same request on a slower workbook can
 * stop sooner, and a caller has to be able to see that rather than infer it.
 */
export type SolverStatus = "converged" | "max-iterations" | "time-limit" | "cancelled";

export interface SolverResult {
  status: SolverStatus;
  /** The objective cell's value at the returned point, in the user's own sense. */
  objectiveValue: number;
  iterations: number;
  /**
   * Total model evaluations this solve performed, across seeding, every penalty
   * round, integer refinement and the final reads. Always ≤ `maxEvaluations`;
   * exposed so callers can see the actual work done and the bound is observable.
   */
  evaluations: number;
  /**
   * True when the `maxEvaluations` ceiling — not the caller's `maxIterations` —
   * is what stopped the search, including when it stopped the bounded integer
   * refinement part-way through its corner enumeration.
   *
   * A first-class field rather than a phrase in `message`, because a caller has
   * to be able to tell "this model has no feasible point" from "we ran out of
   * the work we are willing to do synchronously and never got there". Those
   * were previously indistinguishable: exhaustion was mentioned only in the one
   * message branch that required the result to be BOTH feasible and
   * non-converged, so an exhausted-and-infeasible run read exactly like a
   * genuinely infeasible one.
   */
  evaluationLimitReached: boolean;
  /**
   * True when `solveCooperatively`'s total wall-clock budget
   * (`SolverWorkPolicy.timeBudgetMs`) is what stopped the search.
   *
   * Separate from `evaluationLimitReached` because the two mean different
   * things to a caller: the evaluation ceiling is deterministic — the same
   * request always stops at the same point — while the time limit depends on how
   * expensive THIS workbook's recalculation is, so the same request can stop
   * sooner on a slower machine or a bigger model. A caller deciding whether to
   * retry, simplify the model or raise the budget needs to know which one it
   * was. Always false for the synchronous `solve`, which has no clock.
   */
  timeLimitReached: boolean;
  /**
   * True when the caller's own abort signal stopped the search — a person
   * pressing Cancel, or a REST client hanging up. The result is still complete
   * and honest (the final read-back always runs), it is simply not the answer to
   * the question that was asked, and nothing is written to the workbook.
   */
  cancelled: boolean;
  /**
   * True when the bounded integer refinement did NOT enumerate every adjacent
   * corner — either because the corner count exceeded `maxIntegerCandidates`
   * (so it fell back to independent nearest-rounding), or because the
   * evaluation ceiling, the time budget or a cancellation cut the enumeration
   * short.
   *
   * Exposed because the fallback changes the answer, not just the runtime. With
   * seven fractional integer variables the corner count is 2^7 = 128, over the
   * 64 cap, so the search is skipped entirely: a problem whose corner search
   * WOULD have found a feasible mix of 2s and 3s is reported as having no
   * feasible solution, and nothing in the old result said the refinement never
   * ran. Always false when no variable is marked `integer`.
   */
  integerSearchTruncated: boolean;
  variables: SolverVariableReport[];
  constraints: SolverConstraintReport[];
  /** True only if every constraint and bound holds at the returned point. */
  feasible: boolean;
  message: string;
  /**
   * What the cooperative driver measured about its own pausing — the policy it
   * enforced, how many times it handed the thread back, and the longest
   * uninterrupted block it actually observed.
   *
   * `null` for the synchronous `solve`, which never pauses. Non-null is the only
   * honest basis for a responsiveness claim: an evaluation count says nothing
   * about wall-clock because per-evaluation cost belongs to the user's workbook.
   */
  cooperative: SolverCooperativeReport | null;
}

// ── Validation ───────────────────────────────────────────────────────────────

/** Thrown for a request that cannot be solved as written. */
export class SolverRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SolverRequestError";
  }
}

const A1_REFERENCE = /^[A-Z]{1,3}[1-9][0-9]{0,6}$/;

/**
 * Parse an A1 reference into zero-based row/col, or null if it is malformed OR
 * outside this workbook's grid.
 *
 * The grid bound is not pedantry. The shape regex alone accepts up to `ZZZ`
 * (column 18,277) and a seven-digit row, both far past `MAX_COLS` (702) and
 * `MAX_ROWS` (1,000,000) — and the app's own reference parser
 * (`cellUtils.parseA1`) returns null for exactly those. Accepting them here let
 * `POST /api/solver` name a variable cell the workbook cannot address: the
 * store happily wrote it, the run reported `feasible: true`, and the workbook
 * was left carrying a cell no UI can show and no exporter should emit. A
 * reference the grid does not contain is a client error, so it is rejected
 * before anything is written.
 */
export function parseA1(reference: string): { row: number; col: number } | null {
  const normalized = String(reference ?? "").trim().toUpperCase();
  if (!A1_REFERENCE.test(normalized)) return null;
  const match = /^([A-Z]{1,3})([0-9]+)$/.exec(normalized);
  if (!match) return null;
  let col = 0;
  for (const character of match[1]) col = col * 26 + (character.charCodeAt(0) - 64);
  const row = Number(match[2]) - 1;
  if (col - 1 >= MAX_COLS || row >= MAX_ROWS) return null;
  return { row, col: col - 1 };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SolverRequestError(`${label} must be a finite number`);
  }
  if (Math.abs(value) > SOLVER_LIMITS.maxMagnitude) {
    throw new SolverRequestError(
      `${label} must be within ±${SOLVER_LIMITS.maxMagnitude}`,
    );
  }
  return value;
}

function requireReference(value: unknown, label: string): string {
  if (typeof value !== "string" || parseA1(value) === null) {
    throw new SolverRequestError(
      `${label} must be an A1-style cell reference such as "C10"`,
    );
  }
  return value.trim().toUpperCase();
}

/**
 * Normalize and bounds-check an untrusted request body.
 *
 * Throws `SolverRequestError` with a specific, caller-facing message on the
 * first problem. Everything downstream may assume the returned request is
 * well-formed, in range, and free of duplicate variable cells.
 */
export function validateSolverRequest(input: unknown): SolverRequest {
  if (!isPlainObject(input)) {
    throw new SolverRequestError("request body must be a JSON object");
  }

  // ── objective ──
  if (!isPlainObject(input.objective)) {
    throw new SolverRequestError("objective is required");
  }
  const goal = input.objective.goal;
  if (goal !== "maximize" && goal !== "minimize" && goal !== "target") {
    throw new SolverRequestError(
      'objective.goal must be "maximize", "minimize" or "target"',
    );
  }
  const objective: SolverObjective = {
    cell: requireReference(input.objective.cell, "objective.cell"),
    goal,
  };
  if (goal === "target") {
    objective.targetValue = requireFiniteNumber(
      input.objective.targetValue,
      "objective.targetValue",
    );
  }

  // ── variables ──
  if (!Array.isArray(input.variables) || input.variables.length === 0) {
    throw new SolverRequestError("at least one variable cell is required");
  }
  if (input.variables.length > SOLVER_LIMITS.maxVariables) {
    throw new SolverRequestError(
      `at most ${SOLVER_LIMITS.maxVariables} variable cells are supported (got ${input.variables.length})`,
    );
  }
  const seen = new Set<string>();
  const variables: SolverVariable[] = input.variables.map((raw, index) => {
    if (!isPlainObject(raw)) {
      throw new SolverRequestError(`variables[${index}] must be an object`);
    }
    const cell = requireReference(raw.cell, `variables[${index}].cell`);
    if (seen.has(cell)) {
      // Two entries for one cell would silently fight each other every step.
      throw new SolverRequestError(`variables[${index}] repeats cell ${cell}`);
    }
    seen.add(cell);

    const variable: SolverVariable = { cell };
    if (raw.min !== undefined && raw.min !== null) {
      variable.min = requireFiniteNumber(raw.min, `variables[${index}].min`);
    }
    if (raw.max !== undefined && raw.max !== null) {
      variable.max = requireFiniteNumber(raw.max, `variables[${index}].max`);
    }
    if (
      variable.min !== undefined &&
      variable.max !== undefined &&
      variable.min > variable.max
    ) {
      throw new SolverRequestError(
        `variables[${index}] has min ${variable.min} above max ${variable.max}`,
      );
    }
    if (raw.integer !== undefined && raw.integer !== null) {
      if (typeof raw.integer !== "boolean") {
        throw new SolverRequestError(`variables[${index}].integer must be a boolean`);
      }
      variable.integer = raw.integer;
    }
    return variable;
  });

  // ── model shape ──
  // The objective cell must be a formula the solver reads, not a cell it drives:
  // if the objective IS a variable, "optimizing" it is meaningless (the solver
  // sets that cell directly) and it also breaks the snapshot/restore contract by
  // making the objective reading depend on the search's own writes.
  if (seen.has(objective.cell)) {
    throw new SolverRequestError(
      `objective.cell ${objective.cell} is also a variable cell; the objective must be a separate cell the solver reads, not one it sets`,
    );
  }

  // ── constraints ──
  const rawConstraints = input.constraints === undefined ? [] : input.constraints;
  if (!Array.isArray(rawConstraints)) {
    throw new SolverRequestError("constraints must be an array");
  }
  if (rawConstraints.length > SOLVER_LIMITS.maxConstraints) {
    throw new SolverRequestError(
      `at most ${SOLVER_LIMITS.maxConstraints} constraints are supported (got ${rawConstraints.length})`,
    );
  }
  const constraints: SolverConstraint[] = rawConstraints.map((raw, index) => {
    if (!isPlainObject(raw)) {
      throw new SolverRequestError(`constraints[${index}] must be an object`);
    }
    const operator = raw.operator;
    if (operator !== "<=" && operator !== ">=" && operator !== "=") {
      throw new SolverRequestError(
        `constraints[${index}].operator must be "<=", ">=" or "="`,
      );
    }
    return {
      cell: requireReference(raw.cell, `constraints[${index}].cell`),
      operator,
      value: requireFiniteNumber(raw.value, `constraints[${index}].value`),
    };
  });

  // ── iteration budget + tolerance ──
  let maxIterations: number = SOLVER_LIMITS.defaultIterations;
  if (input.maxIterations !== undefined && input.maxIterations !== null) {
    const requested = input.maxIterations;
    if (
      typeof requested !== "number" ||
      !Number.isInteger(requested) ||
      requested < 1 ||
      requested > SOLVER_LIMITS.maxIterations
    ) {
      throw new SolverRequestError(
        `maxIterations must be an integer between 1 and ${SOLVER_LIMITS.maxIterations}`,
      );
    }
    maxIterations = requested;
  }

  let tolerance: number = SOLVER_LIMITS.defaultTolerance;
  if (input.tolerance !== undefined && input.tolerance !== null) {
    const requested = input.tolerance;
    if (
      typeof requested !== "number" ||
      !Number.isFinite(requested) ||
      requested < SOLVER_LIMITS.minTolerance ||
      requested > SOLVER_LIMITS.maxTolerance
    ) {
      throw new SolverRequestError(
        `tolerance must be a number between ${SOLVER_LIMITS.minTolerance} and ${SOLVER_LIMITS.maxTolerance}`,
      );
    }
    tolerance = requested;
  }

  return { objective, variables, constraints, maxIterations, tolerance };
}

// ── The solver ───────────────────────────────────────────────────────────────

/**
 * Escalating weights on the quadratic penalty for a violated bound or
 * constraint, applied in order.
 *
 * A single-weight exterior penalty converges to a point OUTSIDE the feasible
 * region by an amount proportional to |gradient| / (2 · weight). At 1e6 that is
 * micrometres for a flat objective but ~3e-6 for a model whose objective is
 * still climbing at the boundary — enough to report a correctly-solved problem
 * as infeasible, which is exactly the failure a binding constraint produces.
 *
 * Rather than loosening what counts as "satisfied" (which would hide real
 * violations), each round re-seeds from the previous round's best point with a
 * heavier penalty, squeezing the residual down by four orders of magnitude a
 * round. The iteration budget is SHARED across rounds, so escalation costs
 * accuracy-per-iteration, never extra work beyond `maxIterations`.
 */
export const PENALTY_SCHEDULE = [1e6, 1e8, 1e10] as const;

/**
 * Deadband inside which an `=` constraint is not penalized at all. Tight: this
 * is what the SEARCH steers by, and a loose value here would let the optimizer
 * drift away from an equality on purpose.
 */
const EQUALITY_DEADBAND = 1e-9;

/**
 * Slack inside which a constraint is REPORTED as satisfied.
 *
 * Deliberately looser than the deadband, because an exterior penalty method
 * converges to a point marginally OUTSIDE the feasible region by construction:
 * at the optimum the objective's marginal gain balances the penalty's marginal
 * cost, leaving a residual violation on the order of |gradient| / (2 ·
 * PENALTY_WEIGHT) — around 5e-7 for a unit-gradient model at the current weight.
 * Reporting that as "constraint violated" would mark every correctly solved
 * problem infeasible. The slack is relative to the constraint's own magnitude
 * with an absolute floor, so it scales with the model rather than being tuned to
 * one test. `residualViolation` on the report lets a caller see the real number.
 */
function feasibilitySlack(value: number): number {
  return Math.max(1e-6, Math.abs(value) * 1e-9);
}

/**
 * The sentinel `penalized` returns for a point it could not usefully score — a
 * non-finite reading, or a probe refused because the evaluation ceiling was
 * reached. Named because the convergence test has to be able to recognise it:
 * a simplex whose BEST vertex is still the sentinel has not converged on
 * anything, it has failed to find a single usable point.
 */
const UNUSABLE = Number.MAX_VALUE;

/**
 * Relative width below which the simplex counts as collapsed, as a multiple of
 * the caller's `tolerance`.
 *
 * Nelder-Mead used to terminate on the objective SPREAD alone, which is unsafe
 * the moment a penalty dominates the objective. With weight 1e6 and a violation
 * of ~1e9 the penalty is ~1e24, where a double's ulp is ~1e8 — so every vertex
 * of the starting simplex compares EXACTLY equal, the spread is 0, and the
 * solver reported `status: "converged"` after ZERO iterations without having
 * searched at all. (A model reading NaN everywhere did the same via the
 * `UNUSABLE` sentinel.) Requiring the simplex to have physically collapsed as
 * well makes "converged" mean the search actually went somewhere: at seeding
 * the simplex is ~5% of the coordinate magnitude wide, nowhere near this.
 */
const DOMAIN_TOLERANCE_FACTOR = 1;

/** The simplex's widest edge, relative to the magnitude of the coordinates. */
function simplexDomainSpread(
  simplex: Array<{ point: number[]; value: number }>,
  dimensions: number,
): number {
  let widest = 0;
  for (let j = 0; j < dimensions; j += 1) {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < simplex.length; i += 1) {
      const value = simplex[i].point[j];
      if (!Number.isFinite(value)) return Number.POSITIVE_INFINITY;
      if (value < lo) lo = value;
      if (value > hi) hi = value;
    }
    const scale = Math.max(1, Math.abs(lo), Math.abs(hi));
    const relative = (hi - lo) / scale;
    if (relative > widest) widest = relative;
  }
  return widest;
}

/** Standard Nelder-Mead coefficients (reflection, expansion, contraction, shrink). */
const ALPHA = 1;
const GAMMA = 2;
const RHO = 0.5;
const SIGMA = 0.5;

/** How far outside the feasible region `achieved` sits (0 when satisfied). */
function violation(
  operator: ConstraintOperator,
  achieved: number,
  value: number,
): number {
  if (!Number.isFinite(achieved)) return Number.POSITIVE_INFINITY;
  if (operator === "<=") return Math.max(0, achieved - value);
  if (operator === ">=") return Math.max(0, value - achieved);
  return Math.abs(achieved - value);
}

function constraintSatisfied(
  operator: ConstraintOperator,
  achieved: number,
  value: number,
): boolean {
  return violation(operator, achieved, value) <= feasibilitySlack(value);
}

function constraintPenaltyTerm(
  operator: ConstraintOperator,
  achieved: number,
  value: number,
): number {
  if (operator === "<=") return achieved > value ? (achieved - value) ** 2 : 0;
  if (operator === ">=") return achieved < value ? (value - achieved) ** 2 : 0;
  const gap = Math.abs(achieved - value);
  return gap > EQUALITY_DEADBAND ? gap ** 2 : 0;
}

/** Map a raw objective reading onto the quantity the solver minimizes. */
function toMinimized(objective: SolverObjective, raw: number): number {
  if (objective.goal === "maximize") return -raw;
  if (objective.goal === "target") return Math.abs(raw - (objective.targetValue ?? 0));
  return raw;
}

/** Snap `n` to the nearest integer inside the variable's box `[min, max]`. */
function clampInteger(n: number, min?: number, max?: number): number {
  const lo = min === undefined ? Number.NEGATIVE_INFINITY : Math.ceil(min);
  const hi = max === undefined ? Number.POSITIVE_INFINITY : Math.floor(max);
  return Math.min(hi, Math.max(lo, n));
}

/**
 * The integer corners adjacent to `value` inside `[min, max]`: floor and ceil,
 * each snapped into the integer sub-box. One value when they coincide (or when
 * the box admits a single integer). Used by the bounded integer refinement to
 * explore the neighbourhood of the relaxed optimum rather than blindly rounding.
 */
function integerCandidates(value: number, min?: number, max?: number): number[] {
  const lo = clampInteger(Math.floor(value), min, max);
  const hi = clampInteger(Math.ceil(value), min, max);
  return lo === hi ? [lo] : [lo, hi];
}

// ── Cooperative execution ────────────────────────────────────────────────────
//
// The search itself is a GENERATOR, not a loop. `solveSteps` performs exactly
// one model evaluation between consecutive `yield`s, so a caller decides how
// much work runs before control goes back to the event loop. That is the whole
// mechanism behind the responsiveness guarantee below: nothing about the
// algorithm changed, only who owns the pauses.
//
// Two callers exist and they run the same code path:
//
//   `solve`                — drains the generator with no pauses at all. Pure,
//                            clock-free, deterministic; used by the algorithm
//                            tests and by nothing that owns a UI thread.
//   `solveCooperatively`   — the PRODUCTION driver. Reads a clock, releases the
//                            thread whenever a slice is spent, enforces a total
//                            time budget and honours cancellation.
//
// Determinism, precisely. The generator contains no clock and no randomness, so
// WHERE the driver chooses to pause cannot change a single number it produces —
// `solve(...)` and `solveCooperatively(...)` return identical results for the
// same model, and so do two cooperative runs with different slice sizes. The one
// exception is deliberate and reported: if the total time budget or a
// cancellation stops the search, the answer is whatever had been found by then,
// and `status` / `timeLimitReached` / `cancelled` say so. A time limit is a
// machine-dependent stop, which is exactly why it is a first-class field rather
// than a silent truncation.

/** Which phase of the solve an in-flight evaluation belongs to. */
export type SolverPhase = "seed" | "search" | "integer-refinement" | "final-read";

/** Reported once per model evaluation, so a driver can pace and a UI can count. */
export interface SolverProgress {
  phase: SolverPhase;
  /** Model evaluations performed so far, including this one. */
  evaluations: number;
  /** Completed Nelder-Mead iterations so far, across every penalty round. */
  iterations: number;
}

/**
 * Why a driver asked the search to stop. Both values are cooperative: the search
 * finishes the evaluation in flight, declines the next one, performs its single
 * mandatory final read-back and returns an honest, fully-populated result.
 */
export type SolverStopSignal = "time-limit" | "cancelled";

/**
 * The channel a driver uses to stop a running `solveSteps`. Shared mutable state
 * on purpose: the generator reads `stop` at every evaluation boundary, so a
 * driver that sets it between two `next()` calls is obeyed at the next boundary
 * — no unwinding, no exception, no partial result.
 */
export interface SolverControl {
  stop: SolverStopSignal | null;
  /** Set by the driver purely so the result message can name the limit it hit. */
  timeBudgetMs?: number;
}

/**
 * The responsiveness policy, in the two units that actually bound a wait.
 *
 * `maxEvaluations` alone can NOT bound wall-clock: one evaluation is a
 * synchronous whole-workbook recalculation, measured between 0.24 ms and 41.8 ms
 * on this engine depending on the workbook, so the same 2,000-evaluation ceiling
 * is half a second on one model and 84 seconds on another. Cost per evaluation
 * is a property of the user's workbook, not of the solver, which is why the
 * responsiveness guarantee is stated in TIME and enforced by a clock.
 */
export interface SolverWorkPolicy {
  /**
   * Longest stretch of solver work between two releases of the thread.
   *
   * The bound on one unbroken block is `sliceMs` PLUS the evaluation that ran
   * over the slice boundary PLUS whatever the caller's `beforeYield` does. An
   * evaluation is a whole-workbook recalculation and cannot be interrupted
   * part-way, so the block inherits that recalculation's own tail — this is a
   * bound in the shape of the workbook, not a fixed millisecond promise.
   *
   * Measured end-to-end through the store binding (Node 22, a 20,000-cell
   * dependent formula chain, `maxIterations` at the cap, `beforeYield` doing the
   * full quiesce-and-recalculate):
   *
   *   unpaced, one block ....... 9,910 ms   ← what the UI used to freeze for
   *   paced, median block .......... 57 ms
   *   paced, 90th percentile ....... 77 ms
   *   paced, worst of 138 blocks .. 334 ms
   *
   * On a 5,000-cell chain the same comparison is 1,001 ms unpaced against a
   * 40 ms worst block. Pacing is not free: quiescing before each pause costs
   * about one extra recalculation per slice, roughly doubling TOTAL solve time
   * on those workbooks. That is the trade — a solve that takes twice as long but
   * stays interactive between blocks beats one that finishes sooner behind a
   * single frozen window. There is no fixed maximum-block guarantee: the worst
   * measured block above (334 ms) is a data point, not a promise, since one
   * evaluation plus the caller's quiesce remain indivisible.
   */
  sliceMs: number;
  /**
   * Total wall-clock budget for one solve. Reached, the search stops at the next
   * evaluation boundary and returns `status: "time-limit"` with
   * `timeLimitReached: true` — an explicit, machine-readable early stop, never a
   * result dressed up as complete.
   */
  timeBudgetMs: number;
  /** Echo of `SOLVER_LIMITS.maxEvaluations`, the deterministic work half. */
  maxEvaluations: number;
}

/**
 * The policy production runs under. A 25 ms slice prevents the optimizer from
 * chaining many evaluations into one uninterrupted block; one evaluation and
 * the caller's quiesce step remain indivisible and can extend a block beyond a
 * frame, as the measurements above show. Ten seconds is the total search budget
 * before the result reports an explicit time-limit stop.
 */
export const SOLVER_WORK_POLICY = {
  sliceMs: 25,
  timeBudgetMs: 10_000,
} as const;

/** Structural subset of the DOM `AbortSignal`; an `AbortController.signal` fits. */
export interface SolverAbortSignal {
  readonly aborted: boolean;
}

/** What the cooperative driver measured about its own pausing. */
export interface SolverCooperativeReport {
  /** The policy actually enforced for this solve. */
  policy: SolverWorkPolicy;
  /** How many times the thread was handed back to the event loop. */
  yields: number;
  /**
   * The longest single uninterrupted stretch of solver work, in ms, MEASURED —
   * not inferred from an evaluation count. This is the number the responsiveness
   * claim rests on, so it is reported rather than asserted.
   */
  longestBlockMs: number;
  elapsedMs: number;
}

/** Driver seams. Production passes only `beforeYield`, `onResume` and `signal`. */
export interface SolverYieldEnvironment {
  /** Monotonic millisecond clock. Injected by tests; defaults to `performance.now`. */
  now?: () => number;
  /** How the thread is released. Defaults to a macrotask, so a browser can paint. */
  yieldControl?: () => Promise<void>;
  /**
   * Run synchronously immediately BEFORE control is released, while the search
   * is paused.
   *
   * This is how a stateful caller keeps its probe state invisible: the store
   * binding restores every variable cell to its pre-solve value and recalculates
   * here, so anything that runs during the gap — a React render, another REST
   * request, an autosave — sees the user's workbook, never a half-searched one.
   */
  beforeYield?: (progress: SolverProgress) => void;
  /**
   * Run synchronously immediately AFTER control comes back. May throw to abandon
   * the solve — the store binding uses it to refuse to keep searching a workbook
   * that something else edited while it was paused.
   */
  onResume?: (progress: SolverProgress) => void;
  /** Cooperative cancellation. Checked once per evaluation boundary. */
  signal?: SolverAbortSignal;
  /** Overrides for `SOLVER_WORK_POLICY`. Tests use this; production does not. */
  policy?: Partial<Pick<SolverWorkPolicy, "sliceMs" | "timeBudgetMs">>;
}

const defaultNow = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

/**
 * A macrotask, not a microtask. `await Promise.resolve()` would drain straight
 * back into the same task and block for exactly as long as before; `setTimeout`
 * lets the browser render, deliver input and answer another request first.
 */
const defaultYieldControl = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Solve `request` against a model exposed through `evaluate`, one evaluation per
 * `yield`.
 *
 * `evaluate(point)` receives one value per request variable, in request order,
 * and returns the objective cell's value plus one value per constraint cell, in
 * request order. It must be a pure read of the model at that point — the caller
 * is responsible for restoring any state it mutates to do so.
 *
 * Never throws for a well-formed request: a model that returns non-finite
 * numbers is treated as an infeasible point rather than an error, so one bad
 * probe cannot abort a search.
 *
 * The generator always runs to a complete `SolverResult`, including when a
 * driver stops it early — a stop skips remaining search, never the final
 * read-back and never the reporting.
 */
export function* solveSteps(
  request: SolverRequest,
  evaluate: (point: number[]) => SolverEvaluation,
  startingPoint: number[],
  control: SolverControl = { stop: null },
): Generator<SolverProgress, SolverResult, void> {
  const { variables, constraints, objective, maxIterations, tolerance } = request;
  const dimensions = variables.length;

  if (startingPoint.length !== dimensions) {
    throw new SolverRequestError(
      `starting point has ${startingPoint.length} values for ${dimensions} variables`,
    );
  }

  // Clamp the start into its box so the search does not begin in penalty space.
  const start = startingPoint.map((value, index) => {
    const safe = Number.isFinite(value) ? value : 0;
    const { min, max } = variables[index];
    return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, safe));
  });

  // ── Evaluation budget ──
  // One counter for the whole solve. `probe` is the gated read the search uses:
  // it returns null the instant the ceiling is reached OR a driver asks to stop,
  // so no round, seeding step or integer candidate can push the count past
  // `maxEvaluations` or run past a cancellation. `read` is the ungated read for
  // the single mandatory reporting read — still counted, so `evaluations` is the
  // true total and stays within the ceiling (which is sized to leave room for
  // it).
  const evaluationCeiling = SOLVER_LIMITS.maxEvaluations;
  // Every gated probe stops one short of the ceiling so the single mandatory
  // final read-back below always has room; the grand total (probes + that read)
  // is therefore at most `evaluationCeiling`.
  const searchCeiling = evaluationCeiling - 1;
  let evaluations = 0;
  let iterations = 0;
  let budgetExhausted = false;
  /** The driver's stop signal, latched at the boundary where it took effect. */
  let haltedBy: SolverStopSignal | null = null;
  let phase: SolverPhase = "seed";

  /** True once nothing further may be probed, for either reason. */
  const halted = (): boolean => budgetExhausted || haltedBy !== null;

  function* probe(point: number[]): Generator<SolverProgress, SolverEvaluation | null, void> {
    // Checked BEFORE the ceiling so a cancelled run is reported as cancelled
    // rather than as an exhausted budget it never actually reached.
    if (haltedBy === null && control.stop !== null) haltedBy = control.stop;
    if (haltedBy !== null) return null;
    if (evaluations >= searchCeiling) {
      budgetExhausted = true;
      return null;
    }
    evaluations += 1;
    const reading = evaluate(point);
    yield { phase, evaluations, iterations };
    return reading;
  }

  function* read(point: number[]): Generator<SolverProgress, SolverEvaluation, void> {
    phase = "final-read";
    evaluations += 1;
    const reading = evaluate(point);
    yield { phase, evaluations, iterations };
    return reading;
  }

  /** Objective + penalty at `weight`: the scalar one round's simplex minimizes. */
  function* penalized(point: number[], weight: number): Generator<SolverProgress, number, void> {
    const reading = yield* probe(point);
    if (reading === null || !Number.isFinite(reading.objective)) return UNUSABLE;

    let penalty = 0;
    for (let i = 0; i < dimensions; i += 1) {
      const { min, max } = variables[i];
      if (min !== undefined && point[i] < min) penalty += weight * (min - point[i]) ** 2;
      if (max !== undefined && point[i] > max) penalty += weight * (point[i] - max) ** 2;
    }
    for (let i = 0; i < constraints.length; i += 1) {
      const achieved = reading.constraints[i];
      if (!Number.isFinite(achieved)) return UNUSABLE;
      penalty +=
        weight *
        constraintPenaltyTerm(constraints[i].operator, achieved, constraints[i].value);
    }
    return toMinimized(objective, reading.objective) + penalty;
  }

  /**
   * One Nelder-Mead run at a fixed penalty weight, from `origin`.
   *
   * The simplex seed is the origin plus one perturbation per dimension. The step
   * is relative to the coordinate's own magnitude with an absolute floor, so a
   * model scaled in millions and one scaled in fractions both get a usable
   * initial spread. Fixed rule, no randomness — hence reproducible runs.
   */
  function* runSimplex(
    origin: number[],
    weight: number,
    budget: number,
  ): Generator<SolverProgress, { point: number[]; iterations: number; converged: boolean }, void> {
    phase = "seed";
    const simplex: Array<{ point: number[]; value: number }> = [
      { point: [...origin], value: yield* penalized(origin, weight) },
    ];
    for (let i = 0; i < dimensions; i += 1) {
      const perturbed = [...origin];
      perturbed[i] += Math.max(1, Math.abs(perturbed[i]) * 0.05);
      simplex.push({ point: perturbed, value: yield* penalized(perturbed, weight) });
    }

    phase = "search";
    let localIterations = 0;
    let converged = false;

    for (; localIterations < budget; localIterations += 1) {
      // Stop the moment the evaluation ceiling is hit or a driver asks — do not
      // burn iteration count on steps whose probes would all short-circuit.
      if (halted()) break;
      simplex.sort((a, b) => a.value - b.value);

      // Converged means: the objective is flat across the simplex, the simplex
      // has physically collapsed, AND at least one vertex produced a usable
      // reading. All three — see DOMAIN_TOLERANCE_FACTOR for why the value test
      // alone is not safe under a dominating penalty.
      if (
        simplex[0].value < UNUSABLE &&
        Math.abs(simplex[dimensions].value - simplex[0].value) < tolerance &&
        simplexDomainSpread(simplex, dimensions) < tolerance * DOMAIN_TOLERANCE_FACTOR
      ) {
        converged = true;
        break;
      }

      // Centroid of every vertex except the worst.
      const centroid = new Array<number>(dimensions).fill(0);
      for (let i = 0; i < dimensions; i += 1) {
        for (let j = 0; j < dimensions; j += 1) centroid[j] += simplex[i].point[j];
      }
      for (let j = 0; j < dimensions; j += 1) centroid[j] /= dimensions;

      const worst = simplex[dimensions];
      const reflected = centroid.map((c, j) => c + ALPHA * (c - worst.point[j]));
      const reflectedValue = yield* penalized(reflected, weight);

      if (reflectedValue < simplex[0].value) {
        const expanded = centroid.map((c, j) => c + GAMMA * (reflected[j] - c));
        const expandedValue = yield* penalized(expanded, weight);
        simplex[dimensions] =
          expandedValue < reflectedValue
            ? { point: expanded, value: expandedValue }
            : { point: reflected, value: reflectedValue };
      } else if (reflectedValue < simplex[dimensions - 1].value) {
        simplex[dimensions] = { point: reflected, value: reflectedValue };
      } else {
        const contracted = centroid.map((c, j) => c + RHO * (worst.point[j] - c));
        const contractedValue = yield* penalized(contracted, weight);
        if (contractedValue < worst.value) {
          simplex[dimensions] = { point: contracted, value: contractedValue };
        } else {
          for (let i = 1; i <= dimensions; i += 1) {
            const shrunk = simplex[i].point.map(
              (v, j) => simplex[0].point[j] + SIGMA * (v - simplex[0].point[j]),
            );
            simplex[i] = { point: shrunk, value: yield* penalized(shrunk, weight) };
          }
        }
      }
      // Counted only once the pass has actually done its work, so a pass that
      // exits on convergence or on a stop is not billed as an iteration. Kept in
      // the shared counter as well as the local one so `SolverProgress` can
      // report a live iteration count mid-round.
      iterations += 1;
    }

    simplex.sort((a, b) => a.value - b.value);
    return { point: simplex[0].point, iterations: localIterations, converged };
  }

  let best = start;
  let converged = dimensions === 0;

  if (dimensions > 0) {
    // Share the caller's budget across the escalation rounds so the total work
    // stays bounded by `maxIterations` no matter how many weights there are.
    const perRound = Math.max(1, Math.ceil(maxIterations / PENALTY_SCHEDULE.length));
    for (const weight of PENALTY_SCHEDULE) {
      if (halted()) break;
      // `iterations` is the live total the rounds share, so this is the caller's
      // remaining iteration budget without a second accumulator to drift.
      const remaining = maxIterations - iterations;
      if (remaining <= 0) break;
      const round = yield* runSimplex(best, weight, Math.min(perRound, remaining));
      best = round.point;
      converged = round.converged;
    }
  }

  // The relaxed optimum, clamped into every variable's box.
  const relaxed = best.map((value, index) => {
    const { min, max } = variables[index];
    return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));
  });

  // ── Bounded integer refinement ──
  // For integer variables, search the corner neighbourhood of the relaxed
  // optimum (each integer var's floor/ceil inside its box) and keep the best
  // FEASIBLE integer point. Local heuristic, not branch-and-bound: it can miss a
  // non-adjacent integer optimum. When the product of corners exceeds the cap it
  // falls back to independent nearest-rounding so integer work stays bounded, and
  // when no corner is feasible it falls back to the nearest-rounded point and
  // lets the feasibility check below report the honest (infeasible) result —
  // never dressing an inferior or infeasible rounded point up as the optimum.
  phase = "integer-refinement";
  const integerDims = variables.map((_, i) => i).filter((i) => variables[i].integer);
  let integerSearchTruncated = false;
  let solution: number[];
  if (integerDims.length === 0) {
    solution = relaxed;
  } else {
    const nearestRounded = relaxed.map((value, index) =>
      variables[index].integer
        ? clampInteger(Math.round(value), variables[index].min, variables[index].max)
        : value,
    );
    const perDim = integerDims.map((i) =>
      integerCandidates(relaxed[i], variables[i].min, variables[i].max),
    );
    const combos = perDim.reduce((n, choices) => n * choices.length, 1);

    if (combos > SOLVER_LIMITS.maxIntegerCandidates) {
      // Over the cap: no corner search at all, just independent rounding. This
      // is a DIFFERENT ANSWER, not merely a faster one, so it is recorded and
      // reported rather than absorbed silently.
      integerSearchTruncated = true;
      solution = nearestRounded;
    } else {
      let bestFeasible: { point: number[]; objective: number } | null = null;
      for (let n = 0; n < combos; n += 1) {
        const candidate = [...relaxed];
        let remainder = n;
        for (let k = 0; k < integerDims.length; k += 1) {
          const choices = perDim[k];
          candidate[integerDims[k]] = choices[remainder % choices.length];
          remainder = Math.floor(remainder / choices.length);
        }
        const reading = yield* probe(candidate);
        // Ceiling hit — or a driver stopped us — mid-enumeration: stop, and let
        // `budgetExhausted` / `haltedBy` carry that out through
        // `evaluationLimitReached`, `timeLimitReached`, `cancelled` and the
        // message. The corners not yet tried might have held a better — or the
        // only — feasible integer point, so this must never read as a completed
        // search.
        if (reading === null) {
          integerSearchTruncated = true;
          break;
        }
        const feasibleHere =
          Number.isFinite(reading.objective) &&
          candidate.every(
            (val, i) => val >= (variables[i].min ?? -Infinity) && val <= (variables[i].max ?? Infinity),
          ) &&
          constraints.every(
            (c, ci) =>
              Number.isFinite(reading.constraints[ci]) &&
              constraintSatisfied(c.operator, reading.constraints[ci], c.value),
          );
        if (feasibleHere) {
          const objective_ = toMinimized(objective, reading.objective);
          if (bestFeasible === null || objective_ < bestFeasible.objective) {
            bestFeasible = { point: candidate, objective: objective_ };
          }
        }
      }
      solution = bestFeasible ? bestFeasible.point : nearestRounded;
    }
  }

  // Re-read the model at the chosen point so the reported numbers are the values
  // the caller will actually see in the cells — not the solver's internal point.
  // This happens even for a stopped run: a caller that asked us to stop is still
  // owed numbers that match the point being reported.
  const final = yield* read(solution);

  const constraintReports: SolverConstraintReport[] = constraints.map((constraint, index) => {
    const achieved = final.constraints[index];
    return {
      ...constraint,
      achieved,
      satisfied:
        Number.isFinite(achieved) &&
        constraintSatisfied(constraint.operator, achieved, constraint.value),
      residualViolation: violation(constraint.operator, achieved, constraint.value),
    };
  });

  const boundsHold = solution.every((value, index) => {
    const { min, max } = variables[index];
    return value >= (min ?? -Infinity) && value <= (max ?? Infinity);
  });
  const feasible =
    Number.isFinite(final.objective) &&
    boundsHold &&
    constraintReports.every((c) => c.satisfied);

  // Precedence, most specific first. A driver stop outranks everything: it means
  // the remaining escalation rounds — and possibly part of the integer corner
  // search — never ran, and calling that "converged" would let an early stop
  // masquerade as a finished search. Exhaustion outranks convergence for the
  // same reason: a round can only report `converged` for the weight it ran at.
  const status: SolverStatus =
    haltedBy === "cancelled"
      ? "cancelled"
      : haltedBy === "time-limit"
        ? "time-limit"
        : converged && !budgetExhausted
          ? "converged"
          : "max-iterations";
  const violated = constraintReports.filter((c) => !c.satisfied).length;

  // Said in EVERY branch, not just the feasible/non-converged one. An exhausted,
  // timed-out or cancelled run that found nothing feasible has to say why it
  // stopped, or the caller reads it as "this model has no solution".
  const exhausted = budgetExhausted
    ? ` Stopped at the ${evaluationCeiling}-evaluation work limit before the search finished, so the model space was not fully explored.`
    : "";

  const timeBudget = control.timeBudgetMs ?? SOLVER_WORK_POLICY.timeBudgetMs;
  const interrupted =
    haltedBy === "cancelled"
      ? `Cancelled after ${iterations} iterations (${evaluations} evaluations), so the search did not finish.`
      : haltedBy === "time-limit"
        ? `Stopped at the ${timeBudget} ms solve time limit after ${iterations} iterations (${evaluations} evaluations), so the search did not finish.`
        : "";

  const truncatedIntegers = integerSearchTruncated
    ? ` The integer search did not cover every adjacent corner (over ${SOLVER_LIMITS.maxIntegerCandidates} candidates, or stopped at a work or time limit), so integer variables were rounded independently and a better — or the only — feasible integer point may have been missed.`
    : "";

  let message: string;
  if (!feasible) {
    const why = `${exhausted}${interrupted ? ` ${interrupted}` : ""}${truncatedIntegers}`;
    message =
      violated > 0
        ? `No feasible solution found: ${violated} constraint${violated === 1 ? "" : "s"} still violated after ${iterations} iterations.${why}`
        : `No feasible solution found after ${iterations} iterations.${why}`;
  } else if (interrupted) {
    message = `${interrupted} The result satisfies every constraint but may not be optimal.${truncatedIntegers}`;
  } else if (status === "converged") {
    message = `Solution found after ${iterations} iterations.${truncatedIntegers}`;
  } else if (budgetExhausted) {
    message = `Stopped at the ${evaluationCeiling}-evaluation work limit (${iterations} iterations). The result satisfies every constraint but may not be optimal.${truncatedIntegers}`;
  } else {
    message = `Stopped at the ${maxIterations}-iteration limit. The result satisfies every constraint but may not be optimal.${truncatedIntegers}`;
  }

  return {
    status,
    objectiveValue: final.objective,
    iterations,
    evaluations,
    evaluationLimitReached: budgetExhausted,
    timeLimitReached: haltedBy === "time-limit",
    cancelled: haltedBy === "cancelled",
    integerSearchTruncated,
    variables: solution.map((value, index) => ({ cell: variables[index].cell, value })),
    constraints: constraintReports,
    feasible,
    message,
    cooperative: null,
  };
}

/**
 * Run `solveSteps` straight through with no pauses.
 *
 * Pure and clock-free, which is what lets the algorithm tests assert on exact
 * iteration counts. It is NOT the production entry point: it blocks its thread
 * for the whole solve, which on a large workbook is tens of seconds. Anything
 * holding a UI thread or an HTTP request uses `solveCooperatively`.
 */
export function solve(
  request: SolverRequest,
  evaluate: (point: number[]) => SolverEvaluation,
  startingPoint: number[],
): SolverResult {
  const steps = solveSteps(request, evaluate, startingPoint);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * The production entry point: the same search, paced against a clock.
 *
 * Work runs in slices. After every evaluation the driver asks how long the
 * current unbroken block has lasted; once it reaches `policy.sliceMs` the
 * caller's `beforeYield` runs (the store binding uses it to put the workbook
 * back exactly as the user left it) and the thread is handed to the event loop.
 * The block a caller can actually observe is therefore `sliceMs` + the one
 * evaluation that crossed the boundary + `beforeYield` — bounded in TIME, on the
 * user's own workbook, rather than inferred from an evaluation count whose cost
 * we do not control.
 *
 * Stopping is explicit and machine-readable in every case:
 *   `signal.aborted`               → `status: "cancelled"`,      `cancelled: true`
 *   `policy.timeBudgetMs` spent    → `status: "time-limit"`,     `timeLimitReached: true`
 *   `SOLVER_LIMITS.maxEvaluations` → `status: "max-iterations"`, `evaluationLimitReached: true`
 * and `result.cooperative` reports the policy enforced, the number of yields and
 * the longest block actually measured.
 */
export async function solveCooperatively(
  request: SolverRequest,
  evaluate: (point: number[]) => SolverEvaluation,
  startingPoint: number[],
  environment: SolverYieldEnvironment = {},
): Promise<SolverResult> {
  const policy: SolverWorkPolicy = {
    sliceMs: environment.policy?.sliceMs ?? SOLVER_WORK_POLICY.sliceMs,
    timeBudgetMs: environment.policy?.timeBudgetMs ?? SOLVER_WORK_POLICY.timeBudgetMs,
    maxEvaluations: SOLVER_LIMITS.maxEvaluations,
  };
  const now = environment.now ?? defaultNow;
  const releaseControl = environment.yieldControl ?? defaultYieldControl;
  const control: SolverControl = { stop: null, timeBudgetMs: policy.timeBudgetMs };

  const startedAt = now();
  let blockStartedAt = startedAt;
  let longestBlockMs = 0;
  let yields = 0;

  const steps = solveSteps(request, evaluate, startingPoint, control);
  for (;;) {
    // Checked BEFORE advancing the generator, not after, so a request that
    // arrives already cancelled or already out of budget performs no search at
    // all rather than one stray whole-workbook recalculation.
    if (control.stop === null) {
      // Cancellation outranks the time limit: if a caller has already asked us
      // to stop, saying we ran out of time would be the wrong reason.
      if (environment.signal?.aborted) control.stop = "cancelled";
      else if (now() - startedAt >= policy.timeBudgetMs) control.stop = "time-limit";
    }
    const step = steps.next();
    if (step.done) {
      const finishedAt = now();
      if (finishedAt - blockStartedAt > longestBlockMs) {
        longestBlockMs = finishedAt - blockStartedAt;
      }
      return {
        ...step.value,
        cooperative: { policy, yields, longestBlockMs, elapsedMs: finishedAt - startedAt },
      };
    }
    const stamp = now();
    if (control.stop !== null || stamp - blockStartedAt >= policy.sliceMs) {
      try {
        environment.beforeYield?.(step.value);
        const blockEndedAt = now();
        if (blockEndedAt - blockStartedAt > longestBlockMs) {
          longestBlockMs = blockEndedAt - blockStartedAt;
        }
        yields += 1;
        await releaseControl();
      } finally {
        environment.onResume?.(step.value);
      }
      blockStartedAt = now();
    }
  }
}
