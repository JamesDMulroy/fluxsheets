import { describe, expect, it } from "vitest";
import { afterEach } from "vitest";
import { evaluateFormula, getDependencies, parseFormula, setUsedAreaProvider } from "../formulaEngine";

describe("huge formula ranges", () => {
  it("bounds dependency work for the full worksheet range", () => {
    const started = performance.now();
    const dependencies = getDependencies(parseFormula("SUM(A1:XFD1048576)"));
    expect(performance.now() - started).toBeLessThan(100);
    expect(dependencies.length).toBeLessThanOrEqual(2);
  });

  afterEach(() => setUsedAreaProvider(null));

  it("evaluates a full-sheet SUM against the used area, fast and right (finding 2132:1004)", () => {
    const cells: Record<string, number> = { "0,0": 2, "3,1": 5 };
    setUsedAreaProvider(() => ({ maxRow: 3, maxCol: 1 }));
    const t0 = performance.now();
    const r = evaluateFormula("SUM(A1:XFD1048576)", (row, col) => cells[`${row},${col}`] ?? null);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.value).toBe(7);
  });

  it("references beyond the grid are #REF!, and a huge range without sheet context fails closed", () => {
    expect(evaluateFormula("SUM(A1:ZZZ99999999)", () => null).value).toMatch(/^#(REF|ERROR)!$/);
    const t0 = performance.now();
    const r = evaluateFormula("SUM(A1:XFD1048576)", () => 1);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.value).toMatch(/^#(REF|ERROR)!$/);
  });

  it("a sparse 1,000,000-row column sums correctly without RangeError", () => {
    setUsedAreaProvider(() => ({ maxRow: 999_999, maxCol: 0 }));
    const r = evaluateFormula("SUM(A1:A1000000)", (row) => (row === 999_999 ? 4 : row === 0 ? 1 : null));
    expect(r.value).toBe(5);
  });
});
