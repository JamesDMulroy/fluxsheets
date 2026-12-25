import { describe, it, expect } from "vitest";
import { parseSensitivityNumberList } from "../../components/SensitivityTableDialog";
import { validateFrozenPaneValue, validateAutoSaveInterval } from "../../components/Settings";

describe("G26 settings and sensitivity validation", () => {
  it("filters Infinity from sensitivity number lists", () => {
    expect(parseSensitivityNumberList("1, Infinity, 2")).toEqual([1, 2]);
  });

  it("rejects freeze pane values outside their row and column bounds", () => {
    expect(validateFrozenPaneValue(21, 20)).toBeNull();
    expect(validateFrozenPaneValue(11, 10)).toBeNull();
    expect(validateFrozenPaneValue(20, 20)).toBe(20);
    expect(validateFrozenPaneValue(10, 10)).toBe(10);
  });

  it("rejects auto-save intervals outside 5–300 seconds", () => {
    expect(validateAutoSaveInterval(4)).toBeNull();
    expect(validateAutoSaveInterval(301)).toBeNull();
    expect(validateAutoSaveInterval(5)).toBe(5);
    expect(validateAutoSaveInterval(300)).toBe(300);
  });
});
