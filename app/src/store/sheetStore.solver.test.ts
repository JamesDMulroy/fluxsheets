/**
 * `sheetStore.solverRun` — the binding between the pure optimizer and a real
 * workbook, and the only place a solve can touch cells, history or dirty state.
 *
 * These are state-safety tests, not algorithm tests: the optimizer's own suite
 * proves it finds optima. What is proved here is that the search LEAVES NOTHING
 * BEHIND — every probe rolled back, a rejected or infeasible run byte-identical,
 * a feasible run applied atomically — because that is what makes the paid REST
 * route safe to point at a user's open workbook.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { cellKey } from "../lib/cellUtils";
import {
  SOLVER_WORK_POLICY,
  SolverRequestError,
  validateSolverRequest,
  type SolverRequest,
} from "../lib/solverOptimizer";
import {
  markWorkbookTrusted,
  __resetExternalContentTrust,
} from "../lib/externalContentTrust";
import type { Cell, Sheet, SheetProtection } from "../types";

const A1 = cellKey(0, 0);
const A2 = cellKey(1, 0);
const C1 = cellKey(0, 2);
const D1 = cellKey(0, 3);

/** Every permission denied — the shape `isCellEditable` reads. */
const LOCKED_SHEET: SheetProtection = {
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

/**
 * A2 is the objective's second variable; C1 is a bowl with its minimum at
 * (3, 4); D1 mirrors A1 so a constraint can be pointed at it.
 */
function model(patch: (sheet: Sheet) => void = () => {}): Sheet {
  const sheet = createSheet(generateSheetId(), "Model");
  sheet.cells.set(A1, { value: 0 });
  sheet.cells.set(A2, { value: 0 });
  sheet.cells.set(C1, { value: null, formula: "(A1-3)*(A1-3)+(A2-4)*(A2-4)" });
  sheet.cells.set(D1, { value: null, formula: "A1" });
  patch(sheet);
  return sheet;
}

function load(sheet: Sheet): Sheet {
  useSheetStore
    .getState()
    .loadSheets([sheet], [], 0, undefined, undefined, undefined, { trust: "trusted" });
  return useSheetStore.getState().activeSheet();
}

const live = () => useSheetStore.getState().activeSheet();
const cellAt = (key: string): Cell | undefined => live().cells.get(key);

/** Every cell in the active sheet, order-independent — the rollback yardstick. */
const fingerprint = () =>
  JSON.stringify([...live().cells.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)));

function bowl(overrides: Record<string, unknown> = {}): SolverRequest {
  return validateSolverRequest({
    objective: { cell: "C1", goal: "minimize" },
    variables: [{ cell: "A1" }, { cell: "A2" }],
    maxIterations: 400,
    ...overrides,
  });
}

beforeEach(() => {
  __resetExternalContentTrust();
  markWorkbookTrusted();
});

describe("solverRun leaves nothing behind", () => {
  it("an INFEASIBLE run changes no cell, no history and no formula", async () => {
    load(model((s) => s.cells.set(cellKey(4, 0), { value: null, formula: "SEQUENCE(3)" })));
    const before = fingerprint();
    expect(useSheetStore.getState().canUndo()).toBe(false);

    const result = await useSheetStore.getState().solverRun(
      bowl({
        // Mutually exclusive: D1 cannot be both ≥ 1e6 and ≤ -1e6.
        constraints: [
          { cell: "D1", operator: ">=", value: 1e6 },
          { cell: "D1", operator: "<=", value: -1e6 },
        ],
      }),
    );

    expect(result.feasible).toBe(false);
    expect(fingerprint()).toBe(before);
    expect(useSheetStore.getState().canUndo()).toBe(false);
    expect(cellAt(C1)?.formula).toBe("(A1-3)*(A1-3)+(A2-4)*(A2-4)");
  });

  it("a REJECTED run (locked variable) throws before touching anything", async () => {
    load(model((s) => { s.protection = LOCKED_SHEET; }));
    const before = fingerprint();

    await expect(useSheetStore.getState().solverRun(bowl())).rejects.toThrow(SolverRequestError);
    expect(fingerprint()).toBe(before);
    expect(useSheetStore.getState().canUndo()).toBe(false);
  });

  it("a variable cell the grid cannot address is refused, not written", () => {
    load(model());
    const before = fingerprint();
    expect(() =>
      validateSolverRequest({
        objective: { cell: "C1", goal: "minimize" },
        variables: [{ cell: "ZZZ9999999" }],
      }),
    ).toThrow(SolverRequestError);
    expect(fingerprint()).toBe(before);
  });

  it("a model that THROWS mid-search restores the cells and surfaces the REAL error", async () => {
    // Fault injection: the sheet's own map starts failing part-way through the
    // search, and keeps failing — so the rollback's recalculation trips over the
    // same fault on its way out. That is the case the old `finally { restore() }`
    // got wrong: a throw inside a `finally` REPLACES the exception in flight, so
    // the caller was handed the rollback's error and the actual cause vanished.
    const sheet = load(model());
    const before = fingerprint();
    const realGet = sheet.cells.get.bind(sheet.cells);
    let reads = 0;
    let throws = 0;
    (sheet.cells as unknown as { get: (k: string) => Cell | undefined }).get = (k: string) => {
      reads += 1;
      if (reads > 25) {
        throws += 1;
        throw new Error(throws === 1 ? "model exploded" : "rollback exploded");
      }
      return realGet(k);
    };

    let caught: unknown;
    try {
      await useSheetStore.getState().solverRun(bowl());
    } catch (e) {
      caught = e;
    } finally {
      (sheet.cells as unknown as { get: unknown }).get = realGet;
    }

    // The cause, not the collateral damage.
    expect((caught as Error)?.message).toBe("model exploded");
    // Stored values are already back — that half of the rollback cannot fail,
    // by construction, because it is nothing but map writes.
    expect(cellAt(A1)?.value).toBe(0);
    expect(cellAt(A2)?.value).toBe(0);
    expect(useSheetStore.getState().canUndo()).toBe(false);
    // Dependent computed values may be stale until the next pass, since the
    // rollback refused to let its own recalc failure mask the solve error. One
    // ordinary recalculation must put the workbook back exactly as it was.
    useSheetStore.getState().recalcAll();
    expect(fingerprint()).toBe(before);
  });
});

describe("solverRun applies a feasible solve atomically", () => {
  it("writes every variable and ONE undo restores them all", async () => {
    load(model());
    const result = await useSheetStore.getState().solverRun(bowl());

    expect(result.feasible).toBe(true);
    expect(cellAt(A1)?.value as number).toBeCloseTo(3, 3);
    expect(cellAt(A2)?.value as number).toBeCloseTo(4, 3);
    expect(useSheetStore.getState().canUndo()).toBe(true);

    useSheetStore.getState().undo();
    expect(cellAt(A1)?.value).toBe(0);
    expect(cellAt(A2)?.value).toBe(0);
    // One entry, not one per cell: a second undo must find nothing of this solve.
    expect(useSheetStore.getState().canUndo()).toBe(false);
  });

  it("keeps the note, link and image on a cell whose NUMBER it changed", async () => {
    // A solve changes a value. Rebuilding the cell from `{ value, styleIndex }`
    // silently deleted everything else the user had attached to it.
    load(
      model((s) => {
        s.cells.set(A1, {
          value: 0,
          comment: "assumption: units sold",
          hyperlink: "https://example.invalid/model",
          imageUrl: "data:image/png;base64,AA",
        });
      }),
    );

    expect((await useSheetStore.getState().solverRun(bowl())).feasible).toBe(true);
    const solved = cellAt(A1);
    expect(solved?.value as number).toBeCloseTo(3, 3);
    expect(solved?.comment).toBe("assumption: units sold");
    expect(solved?.hyperlink).toBe("https://example.invalid/model");
    expect(solved?.imageUrl).toBe("data:image/png;base64,AA");
    // The cell is now a literal — the formula machinery must be gone.
    expect(solved?.formula).toBeUndefined();
    expect(solved?.computedValue).toBeUndefined();
  });

  it("does not re-lock an explicitly unlocked cell on a protected sheet", async () => {
    // On a protected sheet `locked: false` is the ONLY reason a cell is
    // editable. Dropping it while writing the solution re-locked the very cell
    // the solver had just changed, so the SECOND run of the same solve failed
    // the protection check that the first one passed.
    load(
      model((s) => {
        s.protection = LOCKED_SHEET;
        s.cells.set(A1, { value: 0, locked: false });
        s.cells.set(A2, { value: 0, locked: false });
      }),
    );

    expect((await useSheetStore.getState().solverRun(bowl())).feasible).toBe(true);
    expect(cellAt(A1)?.locked).toBe(false);
    expect(cellAt(A2)?.locked).toBe(false);
    // The proof that matters: it can be run again.
    await expect(useSheetStore.getState().solverRun(bowl())).resolves.toBeTruthy();
  });

  it("recalculates the dependents of the cells it wrote", async () => {
    load(model());
    await useSheetStore.getState().solverRun(bowl());
    expect(cellAt(C1)?.computedValue as number).toBeCloseTo(0, 4);
    expect(cellAt(D1)?.computedValue as number).toBeCloseTo(3, 3);
  });
});

/**
 * The pauses. `solverRun` now hands the thread back roughly every 25 ms instead
 * of occupying it for the whole search — measured at 0.24–41.8 ms per probe,
 * the old synchronous path froze the window for 9.6–83.6 s at the evaluation
 * ceiling. Yielding buys responsiveness and creates one new obligation: the gap
 * between slices is a moment when React can render and another API request can
 * read this workbook, so what is visible in that gap is now part of the
 * contract.
 */
describe("solverRun keeps its probes out of sight while it yields", () => {
  /** Yield without a timer's ~1–4 ms floor; production uses `setTimeout(0)`. */
  const fastYield = () => Promise.resolve();
  /** Pause after EVERY evaluation, so the gaps are many and observable. */
  const pauseAlways = { policy: { sliceMs: 0 }, yieldControl: fastYield };

  it("shows the user's own workbook at every pause, never a probe value", async () => {
    load(model());
    const before = fingerprint();
    const seenWhilePaused: string[] = [];

    const result = await useSheetStore.getState().solverRun(bowl(), {
      runtime: { ...pauseAlways, beforeYield: () => seenWhilePaused.push(fingerprint()) },
    });

    // It really did pause, many times — otherwise the assertion below is vacuous
    // and this test would pass against a fully synchronous solve.
    expect(seenWhilePaused.length).toBeGreaterThan(50);
    expect(result.cooperative?.yields).toBe(seenWhilePaused.length);
    // And every one of those moments showed the workbook as the user left it:
    // no probe value, no half-recalculated dependent, not even a stale
    // computedValue on C1 or D1.
    const distinct = [...new Set(seenWhilePaused)];
    expect(distinct).toEqual([before]);
  });

  it("refuses a second solve while one is in flight", async () => {
    // Two overlapping runs would share one workbook and one snapshot: the second
    // would record the FIRST run's probe values as the user's, then restore
    // them, silently corrupting the sheet. Only reachable now that a solve can
    // be interrupted mid-search, so it is refused explicitly.
    load(model());
    const first = useSheetStore.getState().solverRun(bowl(), { runtime: pauseAlways });

    await expect(useSheetStore.getState().solverRun(bowl())).rejects.toThrow(
      /a solve is already running/,
    );

    expect((await first).feasible).toBe(true);
    // The guard is released, not leaked: the next run is accepted.
    await expect(useSheetStore.getState().solverRun(bowl())).resolves.toBeTruthy();
  });

  it("abandons the solve rather than overwriting an edit made while it was paused", async () => {
    // The hazard yielding introduces: the rollback snapshot is taken before the
    // search starts, so if something else writes a variable cell during a gap,
    // restoring that snapshot would destroy a NEWER edit. Detected and refused
    // instead — the other writer's value stands, and nothing of the solve is
    // applied.
    const sheet = load(model());
    let intruded = false;

    await expect(
      useSheetStore.getState().solverRun(bowl(), {
        runtime: {
          ...pauseAlways,
          // Runs after the store has quiesced and recorded the cells, before the
          // thread is released — i.e. exactly where a concurrent writer lands.
          beforeYield: () => {
            if (intruded) return;
            intruded = true;
            sheet.cells.set(A1, { value: 42 });
          },
        },
      }),
    ).rejects.toThrow(/abandoned — A1 was changed by something else/);

    expect(intruded).toBe(true);
    // NOT rolled back to 0: the intruder's value is the newer one.
    expect(cellAt(A1)?.value).toBe(42);
    expect(useSheetStore.getState().canUndo()).toBe(false);
    // And the failure released the in-flight guard.
    await expect(useSheetStore.getState().solverRun(bowl())).resolves.toBeTruthy();
  });

  it("abandons when any workbook cell changes, not only a solver variable", async () => {
    load(model());
    let intruded = false;

    await expect(
      useSheetStore.getState().solverRun(bowl(), {
        runtime: {
          ...pauseAlways,
          beforeYield: () => {
            if (intruded) return;
            intruded = true;
            // B1 is not a variable, objective, or constraint cell. A normal
            // store edit still changes the model revision and invalidates the
            // in-flight result.
            useSheetStore.getState().setCellValue(0, 1, "17");
          },
        },
      }),
    ).rejects.toThrow(/workbook changed while the solve was paused/);

    expect(intruded).toBe(true);
    expect(cellAt(cellKey(0, 1))?.value).toBe(17);
    expect(cellAt(A1)?.value).toBe(0);
    expect(cellAt(A2)?.value).toBe(0);
  });

  it("writes nothing when the run was cancelled, even if the point reached was feasible", async () => {
    // Cancel means the user withdrew the request. A cancelled run can still be
    // holding a feasible best-so-far point; applying it anyway would be the
    // dialog doing the thing it was just told to stop doing.
    load(model());
    const before = fingerprint();
    const signal = { aborted: false };
    let evaluations = 0;

    const result = await useSheetStore.getState().solverRun(bowl(), {
      signal,
      runtime: {
        ...pauseAlways,
        beforeYield: () => {
          evaluations += 1;
          if (evaluations === 40) signal.aborted = true;
        },
      },
    });

    expect(result.cancelled).toBe(true);
    expect(result.status).toBe("cancelled");
    expect(fingerprint()).toBe(before);
    expect(useSheetStore.getState().canUndo()).toBe(false);
  });

  it("bounds the longest block it holds the thread for, and reports the measurement", async () => {
    // The claim is about TIME, so it is measured rather than inferred from an
    // evaluation count: per-evaluation cost belongs to the user's workbook.
    // A generous ceiling here — this asserts the mechanism engages on a real
    // store, not a wall-clock number for this machine.
    load(model());
    const result = await useSheetStore.getState().solverRun(bowl());
    const report = result.cooperative;
    expect(report).not.toBeNull();
    expect(report?.policy.sliceMs).toBe(SOLVER_WORK_POLICY.sliceMs);
    expect(report?.policy.timeBudgetMs).toBe(SOLVER_WORK_POLICY.timeBudgetMs);
    expect(report?.longestBlockMs).toBeLessThan(1_000);
    expect(result.timeLimitReached).toBe(false);
    expect(result.cancelled).toBe(false);
  });
});
