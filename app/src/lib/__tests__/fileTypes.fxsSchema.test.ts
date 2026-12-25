import { describe, expect, it } from "vitest";
import { loadFromJson } from "../fileTypes";

describe(".fxs schema validation", () => {
  it("deserialize rejects sheets: {} with a clear error", () => {
    expect(() => loadFromJson(JSON.stringify({ sheets: {}, styles: [], activeSheetIndex: 0 })))
      .toThrow("Invalid .fxs file: sheets must be an array");
  });

  it("out-of-range activeSheetIndex is clamped", () => {
    const loaded = loadFromJson(JSON.stringify({
      sheets: [{ id: "s1", name: "Sheet 1", cells: {} }],
      styles: [],
      activeSheetIndex: 9,
    }));
    expect(loaded.activeSheetIndex).toBe(0);
  });
});
