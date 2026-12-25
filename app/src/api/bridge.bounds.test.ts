import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ setCellValue: vi.fn(), setDirty: vi.fn() }));
vi.mock("../store/sheetStore", () => ({
  useSheetStore: { getState: () => ({ activeSheet: () => ({ cells: new Map() }), setCellValue: mocks.setCellValue }) },
}));
vi.mock("../store/appStore", () => ({
  useAppStore: { getState: () => ({ setDirty: mocks.setDirty }) },
}));

import { handleRequest } from "./bridge";

describe("bridge coordinate bounds", () => {
  beforeEach(() => { mocks.setCellValue.mockClear(); mocks.setDirty.mockClear(); });

  it("bridge get_range rejects area > 1M and NaN coords", async () => {
    const tooLarge = await handleRequest({ id: "large", method: "get_range", params: { startRow: 0, startCol: 0, endRow: 1000, endCol: 999 } } as any);
    const nanCoord = await handleRequest({ id: "nan", method: "get_range", params: { startRow: Number.NaN, startCol: 0, endRow: 0, endCol: 0 } } as any);
    expect(tooLarge.error).toBeDefined();
    expect(nanCoord.error).toBeDefined();
  });

  it("bridge set_cells rejects row -1 and row 'x' without mutating", async () => {
    for (const row of [-1, "x"]) {
      const response = await handleRequest({ id: "invalid", method: "set_cells", params: { cells: [{ row, col: 0, value: "bad" }] } } as any);
      expect(response.error).toBeDefined();
    }
    expect(mocks.setCellValue).not.toHaveBeenCalled();
  });
});
