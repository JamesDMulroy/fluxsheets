/**
 * Pure solver tests — closed-form problems with known optima, so the assertions
 * are about the answer, not about the implementation.
 */
import { describe, expect, it } from "vitest";
import {
  SOLVER_LIMITS,
  SOLVER_WORK_POLICY,
  SolverRequestError,
  parseA1,
  solve,
  solveCooperatively,
  solveSteps,
  validateSolverRequest,
  type SolverEvaluation,
  type SolverRequest,
  type SolverResult,
} from "./solverOptimizer";
import { MAX_COLS, MAX_ROWS } from "../types";

/** Build a request with sensible defaults for the fields a test does not care about. */
function request(overrides: Partial<SolverRequest> = {}): SolverRequest {
  return validateSolverRequest({
    objective: { cell: "C1", goal: "minimize" },
    variables: [{ cell: "A1" }],
    constraints: [],
    ...overrides,
  });
}

/** Wrap a plain objective function as a constraint-free model. */
function model(fn: (point: number[]) => number) {
  return (point: number[]): SolverEvaluation => ({ objective: fn(point), constraints: [] });
}

describe("parseA1", () => {
  it("accepts ordinary references and rejects everything else", () => {
    expect(parseA1("A1")).toEqual({ row: 0, col: 0 });
    expect(parseA1("c10")).toEqual({ row: 9, col: 2 });
    expect(parseA1("AA2")).toEqual({ row: 1, col: 26 });
    expect(parseA1(" B3 ")).toEqual({ row: 2, col: 1 });
    for (const bad of ["", "A0", "1A", "A", "$A$1", "Sheet1!A1", "A1:B2", "AAAA1", "A-1"]) {
      expect(parseA1(bad), `${bad} must not parse`).toBeNull();
    }
  });

  it("rejects references outside this workbook's grid", () => {
    // The shape regex alone accepts up to ZZZ / 9999999, both far past the grid
    // (MAX_COLS = 702, MAX_ROWS = 1_000_000) — and the app's own parser rejects
    // them. Accepting them let POST /api/solver name a variable cell the
    // workbook cannot address; a feasible solve then WROTE it, leaving a cell no
    // UI can reach. The last in-grid column and row must still parse.
    expect(parseA1("ZZ1")).toEqual({ row: 0, col: MAX_COLS - 1 });
    expect(parseA1(`A${MAX_ROWS}`)).toEqual({ row: MAX_ROWS - 1, col: 0 });
    for (const outside of ["AAA1", "ZZZ1", `A${MAX_ROWS + 1}`, "ZZZ9999999"]) {
      expect(parseA1(outside), `${outside} is outside the grid`).toBeNull();
    }
  });

  it("rejects an out-of-grid reference as a client error, not a silent write", () => {
    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "ZZZ9999999" }],
      }),
    ).toThrow(SolverRequestError);
  });
});

describe("validateSolverRequest", () => {
  it("fills in the documented defaults", () => {
    const parsed = validateSolverRequest({
      objective: { cell: "c10", goal: "maximize" },
      variables: [{ cell: "b2" }],
    });
    expect(parsed.maxIterations).toBe(SOLVER_LIMITS.defaultIterations);
    expect(parsed.tolerance).toBe(SOLVER_LIMITS.defaultTolerance);
    expect(parsed.constraints).toEqual([]);
    // References are normalized once, so downstream never re-parses casing.
    expect(parsed.objective.cell).toBe("C10");
    expect(parsed.variables[0].cell).toBe("B2");
  });

  it("requires a target value only for the target goal", () => {
    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "target" },
        variables: [{ cell: "A1" }],
      }),
    ).toThrow(/objective.targetValue/);
    expect(
      validateSolverRequest({
        objective: { cell: "C1", goal: "target", targetValue: 7 },
        variables: [{ cell: "A1" }],
      }).objective.targetValue,
    ).toBe(7);
  });

  it.each([
    [undefined, "request body must be a JSON object"],
    [[], "request body must be a JSON object"],
    [{ variables: [{ cell: "A1" }] }, "objective is required"],
    [{ objective: { cell: "A1", goal: "wat" }, variables: [{ cell: "A1" }] }, "objective.goal"],
    [{ objective: { cell: "nope", goal: "minimize" }, variables: [{ cell: "A1" }] }, "objective.cell"],
    [{ objective: { cell: "C1", goal: "minimize" }, variables: [] }, "at least one variable"],
    [
      { objective: { cell: "C1", goal: "minimize" }, variables: [{ cell: "A1" }, { cell: "a1" }] },
      "repeats cell A1",
    ],
    [
      { objective: { cell: "C1", goal: "minimize" }, variables: [{ cell: "A1", min: 5, max: 1 }] },
      "min 5 above max 1",
    ],
    [
      { objective: { cell: "C1", goal: "minimize" }, variables: [{ cell: "A1", min: "0" }] },
      "variables[0].min must be a finite number",
    ],
    [
      { objective: { cell: "C1", goal: "minimize" }, variables: [{ cell: "A1", min: 1e30 }] },
      "must be within",
    ],
    [
      {
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        constraints: [{ cell: "D1", operator: "<", value: 1 }],
      },
      "constraints[0].operator",
    ],
    [
      { objective: { cell: "C1", goal: "minimize" }, variables: [{ cell: "A1" }], constraints: {} },
      "constraints must be an array",
    ],
    [
      {
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        maxIterations: 0,
      },
      "maxIterations must be an integer",
    ],
    [
      {
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        maxIterations: 1.5,
      },
      "maxIterations must be an integer",
    ],
    [
      {
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        tolerance: 10,
      },
      "tolerance must be a number",
    ],
  ])("rejects %j", (body, expected) => {
    expect(() => validateSolverRequest(body)).toThrow(SolverRequestError);
    expect(() => validateSolverRequest(body)).toThrow(new RegExp(expected.replace(/[[\]().\\]/g, "\\$&")));
  });

  it("caps the dimensions that drive work", () => {
    const many = (n: number, prefix: string) =>
      Array.from({ length: n }, (_, i) => ({ cell: `${prefix}${i + 1}` }));

    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: many(SOLVER_LIMITS.maxVariables + 1, "A"),
      }),
    ).toThrow(/at most 20 variable cells/);

    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        constraints: many(SOLVER_LIMITS.maxConstraints + 1, "B").map((c) => ({
          ...c,
          operator: "<=",
          value: 1,
        })),
      }),
    ).toThrow(/at most 50 constraints/);

    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "A1" }],
        maxIterations: SOLVER_LIMITS.maxIterations + 1,
      }),
    ).toThrow(/between 1 and 5000/);
  });

  it("rejects an objective cell that is also a variable cell", () => {
    // Optimizing a cell the solver sets directly is meaningless and breaks the
    // snapshot/restore contract. Casing must not smuggle it past the check.
    expect(() =>
      validateSolverRequest({
        objective: { cell: "A1", goal: "maximize" },
        variables: [{ cell: "a1" }],
      }),
    ).toThrow(/objective.cell A1 is also a variable cell/);
  });
});

describe("solve", () => {
  it("minimizes a quadratic to its known optimum", () => {
    // f(x) = (x - 3)^2 + 5, minimum 5 at x = 3.
    const result = solve(request(), model(([x]) => (x - 3) ** 2 + 5), [0]);
    expect(result.status).toBe("converged");
    expect(result.feasible).toBe(true);
    expect(result.variables[0].value).toBeCloseTo(3, 4);
    expect(result.objectiveValue).toBeCloseTo(5, 4);
  });

  it("maximizes by minimizing the negation", () => {
    // f(x) = -(x - 2)^2 + 10, maximum 10 at x = 2.
    const result = solve(
      request({ objective: { cell: "C1", goal: "maximize" } } as Partial<SolverRequest>),
      model(([x]) => -((x - 2) ** 2) + 10),
      [-5],
    );
    expect(result.variables[0].value).toBeCloseTo(2, 4);
    expect(result.objectiveValue).toBeCloseTo(10, 4);
  });

  it("hits a target value from either side", () => {
    const target = validateSolverRequest({
      objective: { cell: "C1", goal: "target", targetValue: 42 },
      variables: [{ cell: "A1" }],
    });
    for (const start of [0, 1000]) {
      const result = solve(target, model(([x]) => 3 * x + 6), [start]);
      expect(result.objectiveValue).toBeCloseTo(42, 3);
      expect(result.variables[0].value).toBeCloseTo(12, 3);
    }
  });

  it("solves a two-variable problem", () => {
    // Rosenbrock-lite: minimum 0 at (1, 1).
    const two = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1" }, { cell: "A2" }],
      maxIterations: 2000,
    });
    const result = solve(two, model(([x, y]) => (x - 1) ** 2 + (y - 1) ** 2), [-3, 4]);
    expect(result.variables.map((v) => v.value)).toEqual([
      expect.closeTo(1, 3),
      expect.closeTo(1, 3),
    ]);
    expect(result.variables.map((v) => v.cell)).toEqual(["A1", "A2"]);
  });

  it("respects box bounds", () => {
    // Unconstrained optimum is x = 3; the box forbids anything above 1.
    const bounded = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1", min: -1, max: 1 }],
    });
    const result = solve(bounded, model(([x]) => (x - 3) ** 2), [0]);
    expect(result.variables[0].value).toBeLessThanOrEqual(1);
    expect(result.variables[0].value).toBeCloseTo(1, 3);
    expect(result.feasible).toBe(true);
  });

  it("honours <=, >= and = constraints and reports what each achieved", () => {
    // Minimize x, subject to x >= 10. Optimum is exactly 10.
    const constrained = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1" }],
      constraints: [{ cell: "D1", operator: ">=", value: 10 }],
      maxIterations: 2000,
    });
    const result = solve(
      constrained,
      (point) => ({ objective: point[0], constraints: [point[0]] }),
      [50],
    );
    expect(result.feasible).toBe(true);
    expect(result.variables[0].value).toBeCloseTo(10, 2);
    expect(result.constraints).toHaveLength(1);
    expect(result.constraints[0].satisfied).toBe(true);
    expect(result.constraints[0].achieved).toBeCloseTo(10, 5);
    expect(result.constraints[0].operator).toBe(">=");
    // A single-weight penalty method lands marginally OUTSIDE the boundary by
    // construction; the escalating schedule squeezes that residual away. It is
    // reported either way rather than hidden.
    expect(result.constraints[0].residualViolation).toBeGreaterThanOrEqual(0);
    expect(result.constraints[0].residualViolation).toBeLessThan(1e-6);
  });

  it("reports infeasibility instead of pretending to have solved it", () => {
    // x <= 1 and x >= 100 cannot both hold.
    const impossible = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1" }],
      constraints: [
        { cell: "D1", operator: "<=", value: 1 },
        { cell: "D2", operator: ">=", value: 100 },
      ],
    });
    const result = solve(
      impossible,
      (point) => ({ objective: point[0], constraints: [point[0], point[0]] }),
      [0],
    );
    expect(result.feasible).toBe(false);
    expect(result.message).toMatch(/No feasible solution/);
    expect(result.constraints.some((c) => !c.satisfied)).toBe(true);
  });

  it("rounds integer variables and re-reads the model at the rounded point", () => {
    const integral = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1", integer: true }],
    });
    // Continuous optimum is 2.4; the reported objective must be f(2), not f(2.4).
    const result = solve(integral, model(([x]) => (x - 2.4) ** 2), [0]);
    expect(Number.isInteger(result.variables[0].value)).toBe(true);
    expect(result.variables[0].value).toBe(2);
    expect(result.objectiveValue).toBeCloseTo(0.16, 6);
  });

  it("stops at the iteration budget and says so", () => {
    const budgeted = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1" }, { cell: "A2" }],
      maxIterations: 3,
      tolerance: 1e-15,
    });
    const result = solve(budgeted, model(([x, y]) => (x - 50) ** 2 + (y + 70) ** 2), [0, 0]);
    expect(result.status).toBe("max-iterations");
    expect(result.iterations).toBe(3);
    expect(result.message).toMatch(/3-iteration limit|iteration limit/);
  });

  it("is deterministic — identical requests give byte-identical results", () => {
    const spec = request({ maxIterations: 200 } as Partial<SolverRequest>);
    const run = () => solve(spec, model(([x]) => Math.cosh(x - 1.234)), [17]);
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it("treats a non-finite model reading as infeasible rather than throwing", () => {
    const result = solve(request(), model(() => Number.NaN), [0]);
    expect(result.feasible).toBe(false);
    expect(() => solve(request(), model(() => Number.NaN), [0])).not.toThrow();
  });

  it("bounds the number of model evaluations by the iteration budget", () => {
    let calls = 0;
    const budgeted = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1" }, { cell: "A2" }, { cell: "A3" }],
      maxIterations: 25,
      tolerance: 1e-15,
    });
    solve(
      budgeted,
      model(([x, y, z]) => {
        calls += 1;
        return x * x + y * y + z * z;
      }),
      [1, 1, 1],
    );
    // Seed (n+1) + at most 3 probes per iteration + one final re-read.
    expect(calls).toBeLessThanOrEqual(4 + 25 * 3 + 1);
  });

  it("rejects a starting point that does not match the variable count", () => {
    expect(() => solve(request(), model(([x]) => x), [1, 2])).toThrow(SolverRequestError);
  });

  it("clamps an out-of-box starting point before searching", () => {
    const bounded = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1", min: 0, max: 10 }],
    });
    const seen: number[] = [];
    solve(
      bounded,
      model(([x]) => {
        seen.push(x);
        return (x - 5) ** 2;
      }),
      [-1000],
    );
    expect(seen[0]).toBe(0);
  });

  it("reports how many evaluations it performed", () => {
    const result = solve(request(), model(([x]) => (x - 3) ** 2 + 5), [0]);
    expect(result.evaluations).toBeGreaterThan(0);
    expect(result.evaluations).toBeLessThanOrEqual(SOLVER_LIMITS.maxEvaluations);
  });

  it("finds a feasible integer neighbour instead of an infeasible nearest round", () => {
    // Maximize x, integer, subject to x <= 2.9. The relaxed optimum sits just
    // above 2.9, so nearest-rounding gives 3 — which VIOLATES the constraint.
    // The bounded integer search must fall to the feasible corner x = 2 rather
    // than reporting the infeasible rounded point (pre-fix: rounds to 3 → infeasible).
    const req = validateSolverRequest({
      objective: { cell: "C1", goal: "maximize" },
      variables: [{ cell: "A1", integer: true }],
      constraints: [{ cell: "D1", operator: "<=", value: 2.9 }],
      maxIterations: 2000,
    });
    const result = solve(req, (point) => ({ objective: point[0], constraints: [point[0]] }), [0]);
    expect(result.feasible).toBe(true);
    expect(result.variables[0].value).toBe(2);
    expect(Number.isInteger(result.variables[0].value)).toBe(true);
    expect(result.constraints[0].satisfied).toBe(true);
  });

  it("says so when there are too many integer variables to search the corners", () => {
    // 7 integer variables → 2^7 = 128 adjacent corners, over the 64 cap, so the
    // corner search is SKIPPED for independent nearest-rounding. Each x relaxes
    // to ~2.5 and rounds to 3, summing to 21 against a limit of 17.5 — a problem
    // a corner search solves with a mix of 2s and 3s is reported infeasible
    // instead, and the old result said nothing about the refinement not running.
    const k = 7;
    const many = validateSolverRequest({
      objective: { cell: "C1", goal: "maximize" },
      variables: Array.from({ length: k }, (_, i) => ({ cell: `A${i + 1}`, integer: true, min: 0, max: 10 })),
      constraints: [{ cell: "D1", operator: "<=", value: 17.5 }],
      maxIterations: 2000,
    });
    const total = (p: number[]) => p.reduce((sum, v) => sum + v, 0);
    const result = solve(many, (p) => ({ objective: total(p), constraints: [total(p)] }),
      Array.from({ length: k }, () => 0));
    expect(2 ** k).toBeGreaterThan(SOLVER_LIMITS.maxIntegerCandidates);
    expect(result.integerSearchTruncated).toBe(true);
    expect(result.message).toMatch(/did not cover every adjacent corner/);
  });

  it("does NOT claim truncation when the corner search actually ran", () => {
    const k = 4; // 2^4 = 16, inside the cap
    const few = validateSolverRequest({
      objective: { cell: "C1", goal: "maximize" },
      variables: Array.from({ length: k }, (_, i) => ({ cell: `A${i + 1}`, integer: true, min: 0, max: 10 })),
      constraints: [{ cell: "D1", operator: "<=", value: 9.5 }],
      maxIterations: 2000,
    });
    const total = (p: number[]) => p.reduce((sum, v) => sum + v, 0);
    const result = solve(few, (p) => ({ objective: total(p), constraints: [total(p)] }),
      Array.from({ length: k }, () => 0));
    expect(result.integerSearchTruncated).toBe(false);
    expect(result.feasible).toBe(true);
    expect(total(result.variables.map((v) => v.value))).toBeLessThanOrEqual(9);
  });

  it("leaves integerSearchTruncated false for a continuous problem", () => {
    expect(solve(request(), model(([x]) => (x - 3) ** 2), [0]).integerSearchTruncated).toBe(false);
  });

  it("reports infeasible when the integer box admits no integer point", () => {
    // min/max leave no integer between them: honest infeasibility, not a silent
    // out-of-box round.
    const req = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: [{ cell: "A1", min: 0.2, max: 0.8, integer: true }],
    });
    const result = solve(req, model(([x]) => (x - 0.5) ** 2), [0.5]);
    expect(result.feasible).toBe(false);
    expect(result.message).toMatch(/No feasible solution/);
  });

  it("does not report convergence when a dominating penalty saturates the arithmetic", () => {
    // REGRESSION. With PENALTY_SCHEDULE[0] = 1e6 and a violation of 1e9 the
    // penalty is ~1e24, where a double's ulp is ~1e8 — so every vertex of the
    // starting simplex compared EXACTLY equal on value, the old spread-only
    // termination fired immediately, and the solver returned
    // `status: "converged"` after ZERO iterations without having searched.
    const dims = SOLVER_LIMITS.maxVariables;
    const saturating = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
      constraints: [{ cell: "D1", operator: ">=", value: 1e9 }],
      maxIterations: SOLVER_LIMITS.maxIterations,
      tolerance: SOLVER_LIMITS.minTolerance,
    });
    const result = solve(
      saturating,
      (point) => ({
        objective: point.reduce((sum, v) => sum + Math.abs(v - 3.14159), 0),
        constraints: [0], // never reaches 1e9 — permanently, hugely violated
      }),
      Array.from({ length: dims }, () => 100),
    );
    expect(result.status).toBe("max-iterations");
    expect(result.feasible).toBe(false);
    expect(result.iterations).toBeGreaterThan(0);
  });

  it("does not report convergence when no probe ever produced a usable reading", () => {
    // A model reading NaN everywhere scores every vertex with the same internal
    // sentinel, which the spread-only test also read as convergence.
    const result = solve(request({ maxIterations: 40 } as Partial<SolverRequest>), model(() => Number.NaN), [0]);
    expect(result.status).toBe("max-iterations");
    expect(result.feasible).toBe(false);
  });

  it("says the work limit ran out even when the run is ALSO infeasible", () => {
    // The exhaustion sentence used to live only in the branch that required the
    // result to be both feasible and non-converged, so an exhausted-and-
    // infeasible run was word-for-word indistinguishable from a model that
    // genuinely has no feasible point.
    const dims = SOLVER_LIMITS.maxVariables;
    const impossible = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
      constraints: [{ cell: "D1", operator: ">=", value: 1e6 }],
      maxIterations: SOLVER_LIMITS.maxIterations,
      tolerance: SOLVER_LIMITS.minTolerance,
    });
    const result = solve(
      impossible,
      (point) => ({
        objective: point.reduce((sum, v) => sum + Math.abs(v - 3.14159), 0),
        constraints: [0],
      }),
      Array.from({ length: dims }, () => 100),
    );
    expect(result.evaluationLimitReached).toBe(true);
    expect(result.feasible).toBe(false);
    expect(result.message).toMatch(/No feasible solution/);
    expect(result.message).toMatch(/evaluation work limit/);
  });

  it("reports evaluationLimitReached false for a search that finished on its own", () => {
    const result = solve(request({ maxIterations: 400 } as Partial<SolverRequest>), model(([x]) => (x - 3) ** 2), [0]);
    expect(result.evaluationLimitReached).toBe(false);
    expect(result.evaluations).toBeLessThan(SOLVER_LIMITS.maxEvaluations);
    expect(result.status).toBe("converged");
  });

  it("pins the synchronous-recalculation ceiling to its chosen value", () => {
    // The ceiling is a PRODUCT decision, not an implementation detail: one
    // evaluation is a synchronous whole-workbook recalc (measured 0.24 ms on a
    // 20k-cell workbook the model barely touches, 4.8 ms on a 5,000-cell
    // dependent chain, 41.8 ms on a 20,000-cell one), so the ceiling is the
    // wall-clock the UI and the REST worker are willing to block for. Changing
    // it means re-deciding that, which is why the number is asserted here.
    expect(SOLVER_LIMITS.maxEvaluations).toBe(2_000);
  });

  it("leaves the DEFAULT search room to finish at the full variable cap", () => {
    // The coverage half of the ceiling's justification: 2,000 has to be big
    // enough that an ordinary `defaultIterations` run is never truncated. Four
    // standard objectives at the 20-variable cap, worst observed 867.
    const dims = SOLVER_LIMITS.maxVariables;
    const objectives: Array<[string, (p: number[]) => number]> = [
      ["quadratic", (p) => p.reduce((sum, v) => sum + (v - 3.14159) ** 2, 0)],
      ["rosenbrock", (p) => { let sum = 0; for (let i = 0; i < p.length - 1; i += 1) sum += 100 * (p[i + 1] - p[i] ** 2) ** 2 + (1 - p[i]) ** 2; return sum; }],
      ["L1", (p) => p.reduce((sum, v) => sum + Math.abs(v - 3.14159), 0)],
      ["chebyshev", (p) => Math.max(...p.map((v) => Math.abs(v - 3.14159)))],
    ];
    for (const [name, fn] of objectives) {
      const spec = validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
        maxIterations: SOLVER_LIMITS.defaultIterations,
        tolerance: SOLVER_LIMITS.minTolerance,
      });
      const result = solve(spec, model(fn), Array.from({ length: dims }, () => 100));
      expect(result.evaluationLimitReached, `${name} must not hit the ceiling`).toBe(false);
      expect(result.evaluations, `${name} evaluations`).toBeLessThan(SOLVER_LIMITS.maxEvaluations);
    }
  });

  it("never performs more model evaluations than the ceiling, and stops there", () => {
    // A hostile request: the full variable + iteration caps against a non-smooth
    // objective the simplex cannot collapse below 1e-15 in the budget. Uncapped
    // this would demand ~1.1e5 recalculations; the counter must stop it dead.
    let calls = 0;
    const dims = SOLVER_LIMITS.maxVariables;
    const req = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
      maxIterations: SOLVER_LIMITS.maxIterations,
      tolerance: SOLVER_LIMITS.minTolerance,
    });
    const result = solve(
      req,
      (point) => {
        calls += 1;
        return { objective: point.reduce((sum, v) => sum + Math.abs(v - 3.14159), 0), constraints: [] };
      },
      Array.from({ length: dims }, () => 100),
    );
    // The hard guarantee: the model is never read past the ceiling.
    expect(calls).toBeLessThanOrEqual(SOLVER_LIMITS.maxEvaluations);
    expect(result.evaluations).toBe(calls);
    // And for this request the ceiling actually engaged.
    expect(result.evaluations).toBe(SOLVER_LIMITS.maxEvaluations);
    expect(result.status).toBe("max-iterations");
    expect(result.message).toMatch(/evaluation work limit/);
    expect(result.evaluationLimitReached).toBe(true);
  });
});

describe("cooperative execution", () => {
  /**
   * A model whose every evaluation costs `costMs` on an injected clock.
   *
   * 40 ms is not an arbitrary number: it is the measured cost of ONE evaluation
   * against a 20,000-cell dependent formula chain in this app (41.8 ms), where
   * an evaluation is "write the variable cells, recalculate the sheet, read the
   * objective and constraints". That is the workbook this whole mechanism
   * exists for.
   */
  const EXPENSIVE_EVALUATION_MS = 40;

  function pacedModel(clock: { ms: number }, costMs: number, fn: (point: number[]) => number) {
    return (point: number[]): SolverEvaluation => {
      clock.ms += costMs;
      return { objective: fn(point), constraints: [] };
    };
  }

  /** Everything in a result except the driver's own timing measurements. */
  function answerOf(result: SolverResult): string {
    const { cooperative: _cooperative, ...rest } = result;
    return JSON.stringify(rest);
  }

  /** A yield that really returns to the event loop, as production's does. */
  const macrotask = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  /**
   * The same await-a-promise control flow without the timer's ~1–4 ms floor.
   * Used where a test performs hundreds of yields and only cares about what the
   * search does around them, not about which queue the resumption came from —
   * `macrotask` (which is what production actually uses) covers that.
   */
  const fastYield = () => Promise.resolve();

  it("pins the responsiveness policy to its chosen values", () => {
    // Like `maxEvaluations`, these are PRODUCT decisions and not implementation
    // details. 25 ms is the slice, so the thread comes back inside a frame or
    // two even when one evaluation is slow; 10 s is the longest a person — or an
    // unattended POST /api/solver caller — is held before being told in a field
    // that the search was cut short. Changing either means re-deciding that.
    expect(SOLVER_WORK_POLICY.sliceMs).toBe(25);
    expect(SOLVER_WORK_POLICY.timeBudgetMs).toBe(10_000);
  });

  it("performs exactly one model evaluation per yield", () => {
    // The contract the whole wall-clock bound rests on: if the generator could
    // run two evaluations between pauses, a "25 ms slice" would be a 25 ms slice
    // plus TWO uninterruptible recalculations, and the bound below would be
    // wrong by an evaluation.
    let calls = 0;
    const steps = solveSteps(
      request({ maxIterations: 30 } as Partial<SolverRequest>),
      (point) => { calls += 1; return { objective: (point[0] - 3) ** 2, constraints: [] }; },
      [0],
    );
    let yields = 0;
    let step = steps.next();
    while (!step.done) {
      yields += 1;
      expect(step.value.evaluations).toBe(yields);
      expect(calls).toBe(yields);
      step = steps.next();
    }
    expect(yields).toBeGreaterThan(10);
    expect(step.value.evaluations).toBe(calls);
  });

  it("never blocks for one long stretch, even when every evaluation is expensive", async () => {
    // THE REGRESSION. Before this, `solve` ran the whole search synchronously:
    // at the measured 41.8 ms/evaluation of a 20,000-cell dependent chain, the
    // 2,000-evaluation ceiling was 83.6 SECONDS of frozen window, and lowering
    // the ceiling only shortened the freeze. The fix is not a smaller number, it
    // is that the thread comes back.
    const clock = { ms: 0 };
    const dims = 4;
    const spec = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
      maxIterations: SOLVER_LIMITS.defaultIterations,
      tolerance: SOLVER_LIMITS.minTolerance,
    });
    const result = await solveCooperatively(
      spec,
      pacedModel(clock, EXPENSIVE_EVALUATION_MS, (p) => p.reduce((sum, v) => sum + (v - 3.14159) ** 2, 0)),
      Array.from({ length: dims }, () => 100),
      {
        now: () => clock.ms,
        yieldControl: fastYield,
        // The store binding restores the variable cells and recalculates before
        // each pause, which costs about one more evaluation. Modelled, because
        // it is part of the block a user actually feels.
        beforeYield: () => { clock.ms += EXPENSIVE_EVALUATION_MS; },
        policy: { timeBudgetMs: Number.MAX_SAFE_INTEGER },
      },
    );

    const report = result.cooperative;
    expect(report).not.toBeNull();
    if (!report) return;

    // What the same solve would have cost as one unbroken block — the thing
    // being fixed. Well past any interactive tolerance.
    const unbrokenBlockMs = result.evaluations * EXPENSIVE_EVALUATION_MS;
    expect(unbrokenBlockMs).toBeGreaterThan(10_000);

    // What it actually cost: a slice, plus the evaluation that crossed the slice
    // boundary (an evaluation cannot be interrupted part-way), plus the quiesce.
    // The clock here is injected and every evaluation costs the same, so this
    // pins the MECHANISM exactly. On a real workbook the block inherits that
    // workbook's recalculation tail — measured on a 20,000-cell chain: 57 ms
    // median, 334 ms worst, against a single 9,910 ms block unpaced — which is
    // why production reports `longestBlockMs` per run rather than promising a
    // number here.
    const bound = report.policy.sliceMs + 2 * EXPENSIVE_EVALUATION_MS;
    expect(report.longestBlockMs).toBeLessThanOrEqual(bound);
    expect(bound).toBeLessThan(200);
    expect(report.yields).toBeGreaterThan(50);
    // The work still all happened — this is pacing, not truncation.
    expect(result.evaluationLimitReached).toBe(false);
    expect(result.timeLimitReached).toBe(false);
    expect(result.feasible).toBe(true);
  });

  it("gives the same answer however finely it is sliced", async () => {
    // Determinism is the property that makes POST /api/solver usable, and
    // pausing must not touch it: the generator holds no clock, so WHERE the
    // driver stops for breath cannot move a single number.
    const spec = request({ maxIterations: 300 } as Partial<SolverRequest>);
    const objective = ([x]: number[]) => Math.cosh(x - 1.234) + (x - 2) ** 2;

    const drained = solve(spec, model(objective), [17]);
    const everyEvaluation = await solveCooperatively(spec, model(objective), [17], {
      yieldControl: fastYield,
      policy: { sliceMs: 0 },
    });
    const oneBlock = await solveCooperatively(spec, model(objective), [17], {
      yieldControl: fastYield,
      policy: { sliceMs: Number.MAX_SAFE_INTEGER },
    });

    expect(answerOf(everyEvaluation)).toBe(answerOf(drained));
    expect(answerOf(oneBlock)).toBe(answerOf(drained));
    // ...and the two cooperative runs really did pause differently.
    expect(everyEvaluation.cooperative?.yields).toBe(everyEvaluation.evaluations);
    expect(oneBlock.cooperative?.yields).toBe(0);
    // The synchronous drain reports no measurement, because it made none.
    expect(drained.cooperative).toBeNull();
  });

  it("stops at the wall-clock budget and reports it as its own field", async () => {
    // The honest answer for a workbook too slow to finish inside the budget:
    // not "converged", not "we hit the evaluation ceiling" (it did not), but a
    // named time limit with the reason in `message`.
    const clock = { ms: 0 };
    const dims = 8;
    const spec = validateSolverRequest({
      objective: { cell: "C1", goal: "minimize" },
      variables: Array.from({ length: dims }, (_, i) => ({ cell: `A${i + 1}` })),
      maxIterations: SOLVER_LIMITS.maxIterations,
      tolerance: SOLVER_LIMITS.minTolerance,
    });
    const result = await solveCooperatively(
      spec,
      pacedModel(clock, 100, (p) => p.reduce((sum, v) => sum + Math.abs(v - 3.14159), 0)),
      Array.from({ length: dims }, () => 100),
      { now: () => clock.ms, yieldControl: fastYield, policy: { timeBudgetMs: 1_000 } },
    );

    expect(result.status).toBe("time-limit");
    expect(result.timeLimitReached).toBe(true);
    expect(result.cancelled).toBe(false);
    // NOT the evaluation ceiling: it stopped nowhere near 2,000 evaluations, and
    // saying otherwise would send a caller looking at the wrong limit.
    expect(result.evaluationLimitReached).toBe(false);
    expect(result.evaluations).toBeLessThan(20);
    expect(result.message).toMatch(/1000 ms solve time limit/);
    // The stop skipped search, never the reporting: the numbers still describe
    // the point being returned.
    expect(result.variables).toHaveLength(dims);
    expect(Number.isFinite(result.objectiveValue)).toBe(true);
    expect(result.objectiveValue).toBeCloseTo(
      result.variables.reduce((sum, v) => sum + Math.abs(v.value - 3.14159), 0),
      9,
    );
  });

  it("honours cancellation at the next evaluation boundary", async () => {
    const signal = { aborted: false };
    let calls = 0;
    const spec = request({ maxIterations: 400 } as Partial<SolverRequest>);
    const result = await solveCooperatively(
      spec,
      (point) => {
        calls += 1;
        if (calls === 12) signal.aborted = true;
        return { objective: (point[0] - 3) ** 2, constraints: [] };
      },
      [0],
      { yieldControl: fastYield, signal, policy: { sliceMs: 0 } },
      // sliceMs 0 makes the driver check the signal after every evaluation, so
      // "the next boundary" is observable rather than a slice away.
    );

    expect(result.status).toBe("cancelled");
    expect(result.cancelled).toBe(true);
    expect(result.timeLimitReached).toBe(false);
    expect(result.evaluationLimitReached).toBe(false);
    // One more evaluation than the abort: the mandatory final read-back, which a
    // cancelled run still performs so its reported numbers are true.
    expect(calls).toBe(13);
    expect(result.evaluations).toBe(13);
    expect(result.message).toMatch(/^Cancelled after \d+ iterations \(13 evaluations\)/);
  });

  it("does not claim convergence for a run something else stopped", async () => {
    // An easy problem that WOULD converge, handed a signal that is already up.
    // The result must not inherit the convergence flag of the round it was in,
    // and — because the driver checks before it advances the search rather than
    // after — must not recalculate the workbook even once on the way out.
    const signal = { aborted: true };
    const result = await solveCooperatively(
      request({ maxIterations: 400 } as Partial<SolverRequest>),
      model(([x]) => (x - 3) ** 2),
      [3],
      { yieldControl: fastYield, signal, policy: { sliceMs: 0 } },
    );
    expect(result.status).toBe("cancelled");
    expect(result.status).not.toBe("converged");
    // Nothing was searched at all — the signal was already up.
    expect(result.iterations).toBe(0);
    expect(result.evaluations).toBe(1); // the final read-back only
  });

  it("reports the policy it actually enforced", async () => {
    const result = await solveCooperatively(
      request(),
      model(([x]) => (x - 3) ** 2),
      [0],
      { yieldControl: macrotask },
    );
    expect(result.cooperative?.policy).toEqual({
      sliceMs: SOLVER_WORK_POLICY.sliceMs,
      timeBudgetMs: SOLVER_WORK_POLICY.timeBudgetMs,
      maxEvaluations: SOLVER_LIMITS.maxEvaluations,
    });
    expect(result.cooperative?.elapsedMs).toBeGreaterThanOrEqual(0);
  });
});
