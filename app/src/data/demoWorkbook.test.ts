import { describe, it, expect, vi } from "vitest";
import {
  buildDemoWorkbook,
  DEMO_AI_RESULTS,
  DEMO_BANNER_TEXT,
  DEMO_AI_CELL_NOTE,
  DEMO_SHEET_ID,
  getDemoAIResult,
  resolveDemoAICell,
} from "./demoWorkbook";
import { evaluateFormula, setAICellHandler, clearFormulaCache } from "../lib/formulaEngine";
import { recalcSheet } from "../lib/formulaEngine";
import { configureAsyncCellEngine, getAI, __resetAsyncCellEngine } from "../lib/asyncCellEngine";
import { markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";
import type { CellValue } from "../types";

const flush = () => new Promise((r) => setTimeout(r, 0));

// Deterministic getCell for the built sheet (0-based "row,col" keys).
function makeGetter(cells: Map<string, { value: CellValue; formula?: string; computedValue?: CellValue }>) {
  return (row: number, col: number): CellValue => {
    const c = cells.get(`${row},${col}`);
    if (!c) return null;
    return c.formula ? (c.computedValue ?? null) : c.value;
  };
}

describe("demo workbook — sheet model", () => {
  it("builds a sheet with the honesty banner, the data table, and the =AI() cells", () => {
    const { sheet, styles } = buildDemoWorkbook();
    expect(sheet.id).toBe(DEMO_SHEET_ID);
    expect(styles.length).toBeGreaterThan(0);

    // Title + honesty banner (visible in the grid).
    expect(sheet.cells.get("0,0")?.value).toContain("Sample Workbook");
    expect(sheet.cells.get("1,0")?.value).toBe(DEMO_BANNER_TEXT);
    expect(String(sheet.cells.get("1,0")?.value)).toMatch(/pre-computed sample results/i);

    // Real aggregation formulas (stored without a leading '=').
    expect(sheet.cells.get("10,1")?.formula).toBe("SUM(B5:B10)");
    expect(sheet.cells.get("11,1")?.formula).toBe("AVERAGE(B5:B10)");
    expect(sheet.cells.get("12,1")?.formula).toBe("(B10-B5)/B5");
    expect(sheet.cells.get("4,3")?.formula).toBe("B5-C5"); // Profit = Revenue − Expenses

    // =AI() cells, one per demo result, each carrying the honesty note.
    for (let i = 0; i < DEMO_AI_RESULTS.length; i++) {
      const cell = sheet.cells.get(`${15 + i},1`);
      expect(cell?.formula).toBe(`AI("${DEMO_AI_RESULTS[i].prompt}")`);
      expect(cell?.comment).toBe(DEMO_AI_CELL_NOTE);
    }
  });

  it("real formulas compute to the expected numbers after recalc", () => {
    const { sheet, styles } = buildDemoWorkbook();
    clearFormulaCache();
    recalcSheet(sheet, styles);
    expect(sheet.cells.get("10,1")?.computedValue).toBe(98000); // total revenue
    expect(sheet.cells.get("10,2")?.computedValue).toBe(52700); // total expenses
    expect(sheet.cells.get("4,3")?.computedValue).toBe(4000); // Jan profit 12000-8000
    // Growth (21500-12000)/12000 ≈ 0.7917
    expect(Number(sheet.cells.get("12,1")?.computedValue)).toBeCloseTo(0.79166, 4);
  });
});

describe("demo =AI() resolution — honest gate", () => {
  it("every demo =AI() cell has a matching pre-computed result (no cell stuck forever)", () => {
    const { sheet } = buildDemoWorkbook();
    for (const [key, cell] of sheet.cells) {
      if (!cell.formula || !/^AI\(/.test(cell.formula)) continue;
      const prompt = cell.formula.replace(/^AI\("/, "").replace(/"\)$/, "");
      expect(getDemoAIResult(prompt, ""), `no canned result for ${key}: ${cell.formula}`).toBeTypeOf("string");
    }
  });

  it("serves canned results iff the demo SHEET is active — regardless of provider config", () => {
    const { prompt, result } = DEMO_AI_RESULTS[0];

    // Not the demo sheet → defer to the live path (never canned).
    expect(resolveDemoAICell(prompt, "", false)).toBeUndefined();

    // Demo sheet active → canned result. `resolveDemoAICell` takes NO provider-config argument:
    // the demo is a zero-egress preview, so it must serve the canned value whether or not a
    // provider is configured (otherwise the "not a live model" banner would be a lie). This is
    // the fix for the v2 review's demo-state finding — gate on the loaded sheet id, never config.
    expect(resolveDemoAICell(prompt, "", true)).toBe(result);

    // Demo sheet active but an unknown prompt → defer to the live path.
    expect(resolveDemoAICell("some prompt with no canned answer", "", true)).toBeUndefined();
  });

  it("demo SHEET never egresses even with a provider configured; a NON-demo sheet resolves live", async () => {
    // Mirror sheetStore's real handler shape exactly, with an injectable 'isDemoSheet' flag
    // (the real handler derives it from useSheetStore.activeSheet().id === DEMO_SHEET_ID):
    //   demo sheet → canned (no egress) → else unconfigured null (no egress) → else live getAI.
    const wire = (isDemoSheet: boolean, configured: boolean) =>
      setAICellHandler((p, ctx) => {
        const demo = resolveDemoAICell(p, ctx, isDemoSheet);
        if (demo !== undefined) return demo;
        if (!configured) return null; // unconfigured, non-demo → pend, never egress
        return getAI(p, ctx);          // configured, non-demo → live async path (aiResolver)
      });

    const getCell = makeGetter(new Map());
    const aiFormula = `AI("${DEMO_AI_RESULTS[0].prompt}")`;

    // Demo sheet + a provider CONFIGURED → still the canned result, and the live resolver is
    // NEVER called (zero egress). This is the trust-property proof: the banner cannot be a lie.
    // The demo sheet's canned path must hold REGARDLESS of the external-content
    // gate, so trust is granted here: it proves zero egress on its own merits,
    // not merely because the gate happened to block the call.
    __resetAsyncCellEngine();
    __resetExternalContentTrust();
    markWorkbookTrusted();
    const demoResolver = vi.fn().mockResolvedValue("LIVE MODEL ANSWER");
    configureAsyncCellEngine({ aiResolver: demoResolver, onResolved: () => {} });
    wire(true, true);
    clearFormulaCache();
    expect(evaluateFormula(aiFormula, getCell).value).toBe(DEMO_AI_RESULTS[0].result);
    await flush();
    expect(demoResolver).not.toHaveBeenCalled(); // demo sheet fired ZERO network calls

    // NON-demo sheet + configured → the live async path takes over: it pends (#GETTING_DATA)
    // on first eval, then the injected resolver writes back and the cell resolves to the model's
    // answer. This proves a live =AI() backend actually exists — the cell is NOT permanently
    // stuck (the failure mode the old assertion couldn't detect).
    __resetAsyncCellEngine();
    __resetExternalContentTrust();
    markWorkbookTrusted(); // a workbook the user has allowed external content for
    const liveResolver = vi.fn().mockResolvedValue("LIVE MODEL ANSWER");
    configureAsyncCellEngine({ aiResolver: liveResolver, onResolved: () => {} });
    wire(false, true);
    clearFormulaCache();
    expect(evaluateFormula(aiFormula, getCell).value).toBe("#GETTING_DATA"); // pending on first eval
    await flush();
    clearFormulaCache();
    expect(evaluateFormula(aiFormula, getCell).value).toBe("LIVE MODEL ANSWER"); // eventual resolution
    expect(liveResolver).toHaveBeenCalledTimes(1);

    // NON-demo sheet + UNCONFIGURED → pends with null and never egresses.
    __resetAsyncCellEngine();
    __resetExternalContentTrust();
    markWorkbookTrusted(); // trusted, but still unconfigured → default-off egress
    const offResolver = vi.fn().mockResolvedValue("SHOULD NOT BE CALLED");
    configureAsyncCellEngine({ aiResolver: offResolver, onResolved: () => {} });
    wire(false, false);
    clearFormulaCache();
    expect(evaluateFormula(aiFormula, getCell).value).toBe("#GETTING_DATA");
    await flush();
    expect(offResolver).not.toHaveBeenCalled(); // default-off egress

    setAICellHandler(null);
    __resetAsyncCellEngine();
    __resetExternalContentTrust();
  });
});
