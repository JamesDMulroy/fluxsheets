import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSheetStore } from "../sheetStore";
import { createSheet } from "../../lib/fileTypes";

describe("async writeback across sheets", () => {
  beforeEach(() => {
    const source = createSheet("gs03-source", "Source");
    const dependent = createSheet("gs03-dependent", "Dependent");
    useSheetStore.setState({ sheets: [source, dependent], activeSheetId: source.id });
  });

  it("recalculates the owning sheet and cross-sheet dependents after async resolution", async () => {
    const store = useSheetStore.getState();
    // Async external-content formulas are deliberately blocked until the workbook
    // has been trusted. Trust it so this test reaches the resolver/writeback path.
    store.enableExternalContent();
    store.setCellValue(0, 0, '=WEBSERVICE("https://example.invalid/")');
    const [source, dependent] = useSheetStore.getState().sheets;
    dependent.cells.set("0,0", { value: null, formula: "=Source!A1" });
    useSheetStore.setState({ sheets: [source, dependent], activeSheetId: dependent.id });

    // The lookup fails at its own pace (a busy machine can take well over 50 ms),
    // so wait for the cell to leave its loading state instead of a fixed delay.
    await vi.waitFor(
      () => expect(source.cells.get("0,0")?.computedValue).not.toBe("#GETTING_DATA"),
      { timeout: 10_000, interval: 25 },
    );

    expect(source.cells.get("0,0")?.computedValue).toBe("#ERROR!");
    expect(dependent.cells.get("0,0")?.computedValue).toBe("#ERROR!");
  }, 15_000);
});
