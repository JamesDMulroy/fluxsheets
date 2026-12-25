import { describe, expect, it } from "vitest";
import { getDependencies, parseFormula, topologicalSort } from "../formulaEngine";

// 5,000 formulas, each over a 10,000-cell range (10 columns x 1,000 rows), then one edit inside the data.
// Interval dependencies keep this well under a second on the build PC (enumerating every cell took minutes).
const ranges = (n: number) => Array.from({ length: n }, (_, i) => {
  const top = (i % 50) * 10;
  return { key: `${i},20`, formula: `SUM(A${top + 1}:J${top + 1000})`, top };
});

describe("range dependency cost", () => {
  it("5,000 formulas over 10,000-cell ranges: load + one edit recalculates exactly the covering formulas", () => {
    const list = ranges(5000);
    const t0 = performance.now();
    const graph = new Map(list.map((f) => [f.key, new Set(getDependencies(parseFormula(f.formula)))]));
    const order = topologicalSort(graph, new Set(["500,3"]));
    const elapsed = performance.now() - t0;
    const expected = list.filter((f) => 500 >= f.top && 500 <= f.top + 999).length;
    expect((order ?? []).length - 1).toBe(expected);
    expect(elapsed).toBeLessThan(3000);
  }, 60_000);
});
