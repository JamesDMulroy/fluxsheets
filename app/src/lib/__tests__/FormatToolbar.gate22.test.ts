import { describe, expect, it, vi } from "vitest";
import { clearFormatting } from "../../components/FormatToolbar";
import { parseA1Ref, shouldInterceptAutocompleteTab } from "../../components/FormulaBar";

describe("G22 formatting and formula bar regressions", () => {
  it("marks the workbook dirty after clearing formatting", () => {
    const clearFormat = vi.fn();
    const setDirty = vi.fn();
    clearFormatting(clearFormat, setDirty);
    expect(clearFormat).toHaveBeenCalledOnce();
    expect(setDirty).toHaveBeenCalledWith(true);
  });

  it("rejects A1 references beyond supported workbook dimensions", () => {
    expect(parseA1Ref("ZZ1000000")).toEqual({ row: 999_999, col: 701 });
    expect(parseA1Ref("AAA1")).toBeNull();
    expect(parseA1Ref("A1000001")).toBeNull();
  });

  it("does not intercept Tab when the selected AI row has no activation action", () => {
    expect(shouldInterceptAutocompleteTab(0, 0, undefined, false)).toBe(false);
    expect(shouldInterceptAutocompleteTab(0, 0, () => {}, false)).toBe(true);
    expect(shouldInterceptAutocompleteTab(0, 1, undefined, true)).toBe(true);
  });
});
