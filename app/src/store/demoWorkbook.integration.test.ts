/**
 * INTEGRATION test for the =AI() demo gate through the REAL store wiring.
 *
 * The unit tests in ../data/demoWorkbook.test.ts inject `isDemoSheet` directly, so they never
 * exercise how the live handler DERIVES it. Importing `useSheetStore` here wires the real
 * setAICellHandler (which gates on getCurrentRecalcSheetId()), so these tests drive the actual
 * loadSheets → recalcSheet → AI() → handler path.
 *
 * They are the regression guard for the bug an independent runtime review caught: loadSheets
 * recalcs all sheets BEFORE it commits activeSheetId, so gating on activeSheet() was stale —
 * the demo's canned cells rendered as #GETTING_DATA on load, and a real file opened after the
 * demo could receive a canned demo answer. Gating on the sheet being recalculated fixes both.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { useSheetStore } from "./sheetStore";
import { buildDemoWorkbook, DEMO_AI_RESULTS } from "../data/demoWorkbook";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { configureAsyncCellEngine, __resetAsyncCellEngine } from "../lib/asyncCellEngine";
import { rememberAiKeySaved, saveAiConfig } from "../lib/aiConfig";

// Minimal in-memory localStorage shim (vitest runs in the "node" env; jsdom is not installed).
// loadAIConfig() reads localStorage on the live =AI() path; with an empty store it resolves to
// the default (unconfigured) config, i.e. default-off egress — exactly what these tests need.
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
      get length() { return store.size; },
    },
  });
}

beforeEach(() => {
  // Ensure NO AI provider is configured (default-off egress): real =AI() cells must pend.
  localStorage.clear();
});

describe("=AI() demo gate — real store integration (loadSheets timing)", () => {
  it("renders the demo's canned answers on load (not #GETTING_DATA)", () => {
    const { sheet, styles } = buildDemoWorkbook();
    useSheetStore.getState().loadSheets([sheet], styles, 0);

    // The demo =AI() cell (row 15, col 1) must show its pre-computed canned answer immediately,
    // even though activeSheetId is only committed AFTER the initial recalc inside loadSheets.
    expect(sheet.cells.get("15,1")?.computedValue).toBe(DEMO_AI_RESULTS[0].result);
    expect(sheet.cells.get("16,1")?.computedValue).toBe(DEMO_AI_RESULTS[1].result);
    expect(sheet.cells.get("17,1")?.computedValue).toBe(DEMO_AI_RESULTS[2].result);
  });

  it("a REAL file opened AFTER the demo never receives a canned demo answer", () => {
    // 1) Open the demo (sets the demo sheet as the loaded/active workbook).
    const demo = buildDemoWorkbook();
    useSheetStore.getState().loadSheets([demo.sheet], demo.styles, 0);
    expect(demo.sheet.cells.get("15,1")?.computedValue).toBe(DEMO_AI_RESULTS[0].result);

    // 2) Now open a REAL workbook whose cell happens to hold an =AI() call with the SAME prompt
    //    text as a demo cell. With no provider configured it must pend on the live path — it must
    //    NOT inherit the canned demo answer (Finding A). This is the exact stale-active-sheet
    //    window: loadSheets recalcs this real sheet while activeSheetId still points at the demo.
    const real = createSheet(generateSheetId(), "Real");
    real.cells.set("0,0", { value: null, formula: `AI("${DEMO_AI_RESULTS[0].prompt}")` });
    useSheetStore.getState().loadSheets([real], [], 0);

    expect(real.cells.get("0,0")?.computedValue).not.toBe(DEMO_AI_RESULTS[0].result);
    expect(real.cells.get("0,0")?.computedValue).toBe("#GETTING_DATA"); // pending, zero egress
  });

  it("switching from a real file back to the demo restores canned answers", () => {
    // real first
    const real = createSheet(generateSheetId(), "Real");
    real.cells.set("0,0", { value: null, formula: `AI("${DEMO_AI_RESULTS[0].prompt}")` });
    useSheetStore.getState().loadSheets([real], [], 0);
    expect(real.cells.get("0,0")?.computedValue).toBe("#GETTING_DATA");

    // then the demo again — canned answers must come back
    const demo = buildDemoWorkbook();
    useSheetStore.getState().loadSheets([demo.sheet], demo.styles, 0);
    expect(demo.sheet.cells.get("15,1")?.computedValue).toBe(DEMO_AI_RESULTS[0].result);
  });

  it("editing an =AI() cell on the demo sheet never egresses, even with a provider configured", async () => {
    // A provider IS configured — the live path WOULD fire if the demo gate missed the edit path.
    // (This is the exact regression the v4 review caught: setCellValue evaluates the freshly-typed
    // =AI() cell with a BARE evaluateFormula — no recalc context — BEFORE its recalcDirty, so a
    // recalc-context-only gate leaked a live call under the "not a live model" banner on edit.)
    saveAiConfig({ provider: "openai", model: "gpt-4o-mini", port: 11434, endpoint: "" });
    rememberAiKeySaved({ provider: "openai", model: "gpt-4o-mini", port: 11434, endpoint: "" } as never, true);

    // Spy resolver: it must NEVER be called for the demo — any call = a real egress attempt.
    __resetAsyncCellEngine();
    const egressSpy = vi.fn().mockResolvedValue("LIVE MODEL ANSWER");
    configureAsyncCellEngine({ aiResolver: egressSpy, onResolved: () => {} });

    const { sheet, styles } = buildDemoWorkbook();
    useSheetStore.getState().loadSheets([sheet], styles, 0);

    // Commit an =AI() cell EDIT on the demo sheet (the bare-eval path).
    useSheetStore.getState().setCellValue(15, 1, `=AI("${DEMO_AI_RESULTS[0].prompt}")`);
    await new Promise((r) => setTimeout(r, 0)); // let any (wrongly) scheduled async job run

    expect(egressSpy).not.toHaveBeenCalled(); // ZERO egress on the demo edit path
    expect(sheet.cells.get("15,1")?.computedValue).toBe(DEMO_AI_RESULTS[0].result); // canned, banner truthful

    __resetAsyncCellEngine();
  });
});
