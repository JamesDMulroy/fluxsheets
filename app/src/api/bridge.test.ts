/**
 * `solver_run` through the REAL bridge and the REAL store.
 *
 * History this guards. The bridge first answered `{ ok: true }` for `solver_run`
 * without solving anything, so a caller who had paid for the `solver`
 * entitlement got fabricated success. That was replaced by an unconditional
 * throw — honest, but it meant `POST /api/solver` answered HTTP 500 for every
 * request that cleared the paywall, so the advertised Pro feature had no working
 * surface at all. Both of those are now regressions: the route runs the same
 * pure optimizer the SolverTool dialog uses.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { SOLVER_BAD_REQUEST_PREFIX, handleRequest } from "./bridge";
import { useSheetStore } from "../store/sheetStore";
import { createSheet } from "../lib/fileTypes";
import { SOLVER_LIMITS, SOLVER_WORK_POLICY } from "../lib/solverOptimizer";

// The store persists through localStorage on write; vitest runs in the "node"
// environment, so provide the same minimal shim the other store tests use.
if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
  });
}

/**
 * A tiny production model:
 *   A1  units          (the variable)
 *   C1  =A1*10-A1*A1   profit, maximized at A1 = 5
 *   D1  =A1            capacity, for constraints
 */
function loadModel(units = 0): void {
  const sheet = createSheet("solver-model", "Model");
  sheet.cells.set("0,0", { value: units });
  sheet.cells.set("0,2", { value: null, formula: "A1*10-A1*A1" });
  sheet.cells.set("0,3", { value: null, formula: "A1" });
  useSheetStore.getState().loadSheets([sheet], [], 0);
}

function valueAt(key: string): unknown {
  const cell = useSheetStore.getState().activeSheet().cells.get(key);
  return cell?.formula ? cell.computedValue : cell?.value;
}

const OK_BODY = {
  objective: { cell: "C1", goal: "maximize" },
  variables: [{ cell: "A1", min: 0, max: 100 }],
  constraints: [] as unknown[],
};

beforeEach(() => {
  localStorage.clear();
  loadModel(0);
});

describe("api bridge solver_run", () => {
  it("actually solves — no fabricated success, no unconditional failure", async () => {
    const response = await handleRequest({ id: 1, method: "solver_run", params: OK_BODY });

    expect(response.id).toBe(1);
    expect(response.error).toBeUndefined();

    const result = response.result as {
      status: string;
      feasible: boolean;
      objectiveValue: number;
      variables: { cell: string; value: number }[];
      iterations: number;
    };
    expect(result.feasible).toBe(true);
    expect(result.status).toBe("converged");
    expect(result.variables).toHaveLength(1);
    expect(result.variables[0].cell).toBe("A1");
    // Maximum of 10x - x^2 is 25 at x = 5.
    expect(result.variables[0].value).toBeCloseTo(5, 3);
    expect(result.objectiveValue).toBeCloseTo(25, 3);
    expect(result.iterations).toBeGreaterThan(0);
    // The old stub's shape must never come back.
    expect((result as unknown as { ok?: boolean }).ok).toBeUndefined();
  });

  it("writes the solution back into the sheet on success", async () => {
    await handleRequest({ id: 2, method: "solver_run", params: OK_BODY });
    expect(valueAt("0,0") as number).toBeCloseTo(5, 3);
    expect(valueAt("0,2") as number).toBeCloseTo(25, 3);
  });

  it("is deterministic across identical requests", async () => {
    const first = await handleRequest({ id: 3, method: "solver_run", params: OK_BODY });
    loadModel(0);
    const second = await handleRequest({ id: 4, method: "solver_run", params: OK_BODY });
    // Everything the caller is answering ON must be identical. `cooperative` is
    // excluded because it is a MEASUREMENT of this run (how long the longest
    // block was, how many times the thread was handed back) rather than part of
    // the answer — asserting byte-equality on a clock reading would be asserting
    // that two runs took the same number of nanoseconds.
    const answer = (envelope: typeof first) => {
      const { cooperative: _cooperative, ...rest } = envelope.result as Record<string, unknown>;
      return JSON.stringify(rest);
    };
    expect(answer(second)).toBe(answer(first));
    // And the measurement itself is present and sane on both.
    for (const envelope of [first, second]) {
      const { cooperative } = envelope.result as { cooperative: { policy: { sliceMs: number } } };
      expect(cooperative.policy.sliceMs).toBe(SOLVER_WORK_POLICY.sliceMs);
    }
  });

  it("honours a constraint that binds the optimum away from its free value", async () => {
    const response = await handleRequest({
      id: 5,
      method: "solver_run",
      params: { ...OK_BODY, constraints: [{ cell: "D1", operator: "<=", value: 2 }] },
    });
    const result = response.result as {
      feasible: boolean;
      variables: { value: number }[];
      constraints: { satisfied: boolean; achieved: number }[];
    };
    expect(result.feasible).toBe(true);
    // Free optimum is 5; the constraint caps it at 2.
    expect(result.variables[0].value).toBeCloseTo(2, 2);
    expect(result.constraints[0].satisfied).toBe(true);
    expect(result.constraints[0].achieved).toBeCloseTo(2, 2);
  });

  it("leaves the sheet untouched when the request is rejected", async () => {
    loadModel(7);
    const response = await handleRequest({
      id: 6,
      method: "solver_run",
      params: { objective: { cell: "C1", goal: "maximize" }, variables: [] },
    });
    expect(response.result).toBeUndefined();
    expect(response.error).toContain(SOLVER_BAD_REQUEST_PREFIX);
    expect(response.error).toContain("at least one variable");
    // The whole point: a rejected request is not allowed to move a single cell.
    expect(valueAt("0,0")).toBe(7);
    expect(valueAt("0,2") as number).toBeCloseTo(7 * 10 - 49, 6);
  });

  it("leaves the sheet untouched when no feasible solution exists", async () => {
    loadModel(7);
    const response = await handleRequest({
      id: 7,
      method: "solver_run",
      params: {
        ...OK_BODY,
        constraints: [
          { cell: "D1", operator: "<=", value: 1 },
          { cell: "D1", operator: ">=", value: 90 },
        ],
      },
    });
    const result = response.result as { feasible: boolean; message: string };
    expect(result.feasible).toBe(false);
    expect(result.message).toMatch(/No feasible solution/);
    // The search probes hundreds of points; none of them may survive it.
    expect(valueAt("0,0")).toBe(7);
    expect(valueAt("0,2") as number).toBeCloseTo(7 * 10 - 49, 6);
  });

  it("tags every validation failure with the prefix api.rs maps to HTTP 400", async () => {
    const bad: Record<string, unknown>[] = [
      {},
      { objective: { cell: "C1", goal: "sideways" }, variables: [{ cell: "A1" }] },
      { objective: { cell: "not-a-ref", goal: "maximize" }, variables: [{ cell: "A1" }] },
      { ...OK_BODY, maxIterations: 10_000_000 },
      { ...OK_BODY, constraints: [{ cell: "D1", operator: "≤", value: 1 }] },
    ];
    for (const [index, params] of bad.entries()) {
      const response = await handleRequest({ id: 100 + index, method: "solver_run", params });
      expect(response.result, `params #${index} must not produce a result`).toBeUndefined();
      expect(response.error, `params #${index} must be tagged as a client error`).toContain(
        SOLVER_BAD_REQUEST_PREFIX,
      );
    }
  });

  it("bounds the work a single request can demand", async () => {
    const tooMany = Array.from({ length: 21 }, (_, i) => ({ cell: `A${i + 1}` }));
    const response = await handleRequest({
      id: 8,
      method: "solver_run",
      params: { ...OK_BODY, variables: tooMany },
    });
    expect(response.error).toContain("at most 20 variable cells");
  });

  it("refuses a variable cell locked by sheet protection, as a client (400) error", async () => {
    // Whole-sheet protection → A1 (the variable) is not editable. The solve must
    // be refused BEFORE any work, tagged so api.rs answers 400 not 500, and must
    // not move a single cell. Pre-fix, setCellValue silently no-op'd the write:
    // the reported "solution" was never applied and the error 500'd.
    const sheet = createSheet("solver-model", "Model");
    sheet.cells.set("0,0", { value: 3 });
    sheet.cells.set("0,2", { value: null, formula: "A1*10-A1*A1" });
    sheet.cells.set("0,3", { value: null, formula: "A1" });
    // Whole-sheet protection with every permission denied — the full
    // SheetProtection shape, because a partial literal does not typecheck
    // and `tsc -b` is part of this project's gate.
    sheet.protection = {
      enabled: true,
      allowSelectLocked: true,
      allowSelectUnlocked: true,
      allowFormatCells: false,
      allowFormatColumns: false,
      allowFormatRows: false,
      allowInsertColumns: false,
      allowInsertRows: false,
      allowDeleteColumns: false,
      allowDeleteRows: false,
      allowSort: false,
      allowFilter: false,
    };
    useSheetStore.getState().loadSheets([sheet], [], 0);

    const response = await handleRequest({ id: 9, method: "solver_run", params: OK_BODY });
    expect(response.result).toBeUndefined();
    expect(response.error).toContain(SOLVER_BAD_REQUEST_PREFIX);
    expect(response.error).toContain("locked by sheet protection");
    expect(valueAt("0,0")).toBe(3);
  });

  it("refuses a cell reference the workbook grid does not contain, as a 400", async () => {
    // A1-SHAPED is not the same as ADDRESSABLE. "ZZZ9999999" passes the shape
    // check but sits past MAX_COLS (702) and MAX_ROWS (1,000,000); the route
    // used to accept it, and a feasible solve then WROTE a cell no UI can reach
    // and no exporter should emit. Client error, refused before any work.
    loadModel(7);
    const response = await handleRequest({
      id: 20,
      method: "solver_run",
      params: { ...OK_BODY, variables: [{ cell: "ZZZ9999999" }] },
    });
    expect(response.result).toBeUndefined();
    expect(response.error).toContain(SOLVER_BAD_REQUEST_PREFIX);
    expect(valueAt("0,0")).toBe(7);
    const outOfGrid = [...useSheetStore.getState().activeSheet().cells.keys()].filter((k) => {
      const [row, col] = k.split(",").map(Number);
      return row >= 1_000_000 || col >= 702;
    });
    expect(outOfGrid).toEqual([]);
  });

  it("reports the synchronous work limit to the API caller as a field, not just prose", async () => {
    // The REST caller is a machine. "We ran out of the work we are willing to do
    // synchronously" has to be readable without parsing `message`, and an
    // ordinary solve must not raise the flag.
    loadModel(0);
    const response = await handleRequest({ id: 21, method: "solver_run", params: OK_BODY });
    const result = response.result as { evaluationLimitReached: boolean; evaluations: number };
    expect(result.evaluationLimitReached).toBe(false);
    expect(result.evaluations).toBeGreaterThan(0);
    expect(result.evaluations).toBeLessThanOrEqual(SOLVER_LIMITS.maxEvaluations);
  });

  it("applies a feasible solve as ONE undoable edit", async () => {
    await handleRequest({ id: 10, method: "solver_run", params: OK_BODY });
    expect(valueAt("0,0") as number).toBeCloseTo(5, 3);

    // A single undo must revert the entire solve — the variable AND its dependent
    // recalc — proving the write was one atomic history entry, not one-per-cell.
    useSheetStore.getState().undo();
    expect(valueAt("0,0")).toBe(0);
    expect(valueAt("0,2") as number).toBeCloseTo(0, 6);
  });
});
