import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ minimize: async () => {} }),
}));
import { clearAll, getFilteredRowIndices } from "../slicerEngine";
import type { SlicerConfig, Sheet } from "../../types";

describe("Gate 36", () => {
  it("waits for the Tauri window API before returning the current window", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    vi.resetModules();
    const { getCurrentWindow } = await import("../safeTauri");
    const result = await getCurrentWindow();
    expect(result).not.toHaveProperty("__gate36Noop");
    vi.unstubAllGlobals();
  });

  it("clear all hides every row even when a cell equals the former sentinel", () => {
    const slicer = {
      id: "s", sourceColumn: 0, sourceSheetId: "sheet", label: "S",
      selectedValues: [], allValues: ["__fs_none__", "real"], x: 0, y: 0,
      width: 100, height: 100, multiSelect: true, sortOrder: "asc", accentColor: "#000",
    } as SlicerConfig;
    const sheet = { cells: new Map([["1:0", { value: "__fs_none__" }], ["2:0", { value: "real" }]]) } as unknown as Sheet;
    const cleared = { ...slicer, selectedValues: clearAll(slicer) };
    expect(getFilteredRowIndices([cleared], sheet, "sheet")).toEqual(new Set([1, 2]));
  });
});
