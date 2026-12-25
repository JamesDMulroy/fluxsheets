import { describe, expect, it } from "vitest";
import { validateScenarioReferencesBeforeMutation } from "../../components/ScenarioManagerDialog";
import { isSelectionRectVisible, isActiveCellVisible } from "../../components/SelectionOverlay";

describe("G25 scenario and selection bounds", () => {
  it("preserves an existing scenario when a result reference is invalid", () => {
    const mutations: string[] = [];
    const result = validateScenarioReferencesBeforeMutation("not-a-cell", () => mutations.push("remove"));
    expect(result).toBe(false);
    expect(mutations).toEqual([]);
  });

  it("clips selection visibility against right and bottom viewport edges", () => {
    expect(isSelectionRectVisible(100, 100, 20, 20, 0, 0, 100, 100)).toBe(false);
    expect(isSelectionRectVisible(20, 20, 20, 20, 0, 0, 100, 100)).toBe(true);
  });

  it("checks active-cell visibility against right and bottom viewport edges", () => {
    expect(isActiveCellVisible(100, 100, 20, 20, 0, 0, 100, 100)).toBe(false);
    expect(isActiveCellVisible(20, 20, 20, 20, 0, 0, 100, 100)).toBe(true);
  });
});
