import { describe, expect, it } from "vitest";
import { applyTemplate, getById } from "../templateGallery";

describe("template gallery gate 12", () => {
  it("uses one expandable range for expense summary formulas", () => {
    const template = getById("expense-tracker");
    expect(template?.cells.filter(cell => cell.row >= 9 && cell.formula).map(cell => cell.formula)).toEqual([
      "SUM(D2:D100)",
      "AVERAGE(D2:D100)",
      "COUNT(D2:D100)",
    ]);
  });

  it("totals survey responses across rows 2 through 5", () => {
    const template = getById("survey-results");
    expect(template?.cells.find(cell => cell.row === 6 && cell.col === 2)?.formula).toBe("SUM(C2:G5)");
  });

  it("passes cloned style entries when applying a template", () => {
    const template = getById("expense-tracker");
    let loadedStyles: unknown[] = [];
    applyTemplate((_, styles) => { loadedStyles = styles; }, "expense-tracker");
    expect(loadedStyles).toHaveLength(template?.styles.length ?? 0);
    expect(loadedStyles[0]).not.toBe(template?.styles[0]);
  });
});
