import { describe, expect, it } from "vitest";
import { MAX_ENUMERATED_RANGE_CELLS, dependentsIndex, getDependencies, parseFormula, parseRangeDepKey, topologicalSort } from "../formulaEngine";

describe("range dependencies (K1 regression)", () => {
  it("lists every cell of a small range, so a change inside it recalculates the formula", () => {
    expect(getDependencies(parseFormula("SUM(A1:A3)"))).toEqual(["0,0", "1,0", "2,0"]);
    const graph = new Map([["0,1", new Set(getDependencies(parseFormula("SUM(A1:A3)")))]]);
    expect(topologicalSort(graph, new Set(["1,0"]))).toContain("0,1");
  });

  it("a large range is one interval dependency, matched by containment, never enumerated", () => {
    const deps = getDependencies(parseFormula("SUM(A1:XFD1048576)"));
    expect(deps).toHaveLength(1);
    expect(parseRangeDepKey(deps[0])).toEqual({ top: 0, left: 0, bottom: 1048575, right: 16383 });
    const graph = new Map<string, Set<string>>([
      ["5,20", new Set(getDependencies(parseFormula("SUM(A1:J1000)")))],
      ["0,1", new Set(["0,0"])],
      ["6,21", new Set(["5,20"])],
    ]);
    const order = topologicalSort(graph, new Set(["999,9"]))!;
    expect(order.indexOf("5,20")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("6,21")).toBeGreaterThan(order.indexOf("5,20"));
    expect(order).not.toContain("0,1");
    expect(topologicalSort(graph, new Set(["2000,0"]))).toEqual(["2000,0"]);
    expect(dependentsIndex(graph)("10,3")).toEqual(new Set(["5,20"]));
    expect(MAX_ENUMERATED_RANGE_CELLS).toBe(64);
  });

  it("a formula whose range contains itself is still reported circular", () => {
    const graph = new Map([["5,0", new Set(getDependencies(parseFormula("SUM(A1:A100)")))]]);
    expect(topologicalSort(graph, new Set(["5,0"]))).toBeNull();
  });
});
