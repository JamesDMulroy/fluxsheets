import { describe, expect, it, vi } from "vitest";
import { contextMenuWidth, activateContextMenuItem } from "../../components/ContextMenu";
import { isWorkbookExtension, shouldClearVbaInspection } from "../../components/DataImportWizard";

describe("ContextMenu gate 20 regressions", () => {
  it("caps menu width to a narrow viewport", () => {
    expect(contextMenuWidth(120, 100)).toBe(100);
  });

  it("activates enabled actions through keyboard activation and ignores disabled ones", () => {
    const action = vi.fn();
    expect(activateContextMenuItem({ action: "copy", disabled: false } as never, "Enter", action)).toBe(true);
    expect(activateContextMenuItem({ action: "paste", disabled: true } as never, "Enter", action)).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith("copy");
  });

  it("does not classify legacy .xls as an XLSX workbook", () => {
    expect(isWorkbookExtension("xls")).toBe(false);
    expect(isWorkbookExtension("xlsx")).toBe(true);
    expect(isWorkbookExtension("xlsm")).toBe(true);
  });

  it("clears VBA inspection when source text or type changes", () => {
    expect(shouldClearVbaInspection("rawText")).toBe(true);
    expect(shouldClearVbaInspection("sourceType")).toBe(true);
    expect(shouldClearVbaInspection("sourceName")).toBe(false);
  });
});
