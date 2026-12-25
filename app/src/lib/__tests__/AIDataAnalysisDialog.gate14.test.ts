import { describe, it, expect } from "vitest";
import { getForecastOutputCells } from "../../components/AIDataAnalysisDialog";
import { canActivateFormula, createFormulaRequestGeneration } from "../../components/AIFormulaRow";

describe("Gate 14 AI fixes", () => {
  it("keeps forecast labels and values in adjacent columns for one-column selections", () => {
    expect(getForecastOutputCells(3, 2, [{ label: "Q1", value: 12 }])).toEqual([{ row: 4, labelCol: 2, valueCol: 3, label: "Q1", value: "12" }]);
  });

  it("waits for the debounced prompt before activation", () => {
    expect(canActivateFormula(false, false)).toBe(false);
    expect(canActivateFormula(true, false)).toBe(true);
  });

  it("invalidates an in-flight formula response after input change and unmount", () => {
    const request = createFormulaRequestGeneration();
    const oldRequest = request.begin();
    request.invalidate();
    expect(request.isCurrent(oldRequest)).toBe(false);
    const pending = request.begin();
    request.invalidate();
    expect(request.isCurrent(pending)).toBe(false);
  });
});
