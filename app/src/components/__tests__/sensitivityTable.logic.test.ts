import { describe, expect, it } from "vitest";
import { generateRange, withTemporaryInputs } from "../SensitivityTableDialog";

describe("sensitivity table logic", () => {
  it("sensitivity 1D leaves empty input cell empty", () => {
    const cells = new Map<string, { value?: unknown; computedValue?: unknown }>();
    withTemporaryInputs(cells, [["0,0", { value: 7 }]], () => {
      expect(cells.get("0,0")?.value).toBe(7);
    });
    expect(cells.has("0,0")).toBe(false);
  });

  it("restores input when recalc throws", () => {
    const original = { value: "", computedValue: 12 };
    const cells = new Map([["0,0", original]]);
    expect(() => withTemporaryInputs(cells, [["0,0", { value: 7 }]], () => {
      throw new Error("recalc failed");
    })).toThrow("recalc failed");
    expect(cells.get("0,0")).toBe(original);
    expect(cells.get("0,0")).toEqual({ value: "", computedValue: 12 });
  });

  it("generateRange rejects Infinity step and caps points", () => {
    expect(generateRange(0, 1, Infinity)).toEqual([]);
    expect(generateRange(0, 10001, 1)).toEqual([]);
  });
});
