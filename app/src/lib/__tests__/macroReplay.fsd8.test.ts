import { describe, expect, it, vi } from "vitest";
import { executeStep } from "../../components/MacroDialog";

function fakeStore() {
  return {
    multiSort: vi.fn(),
    applyOutsideBorders: vi.fn(),
    updateNamedRange: vi.fn(),
  };
}

describe("macro replay covers every recorded step (FSD8)", () => {
  it("replays multiSort with the recorded levels", () => {
    const s = fakeStore();
    const levels = [{ col: 2, ascending: true }, { col: 0, ascending: false }];
    const result = executeStep(s as never, { action: "multiSort", params: { levels } } as never);
    expect(s.multiSort).toHaveBeenCalledWith(levels);
    expect(result).toBeNull();
  });

  it("replays applyOutsideBorders with the recorded border", () => {
    const s = fakeStore();
    const border = { style: "thin", color: "#000000" };
    const result = executeStep(s as never, { action: "applyOutsideBorders", params: { border } } as never);
    expect(s.applyOutsideBorders).toHaveBeenCalledWith(border);
    expect(result).toBeNull();
  });

  it("replays updateNamedRange with name, range, comment and formula", () => {
    const s = fakeStore();
    const range = { startRow: 0, startCol: 0, endRow: 3, endCol: 1 };
    const result = executeStep(s as never, {
      action: "updateNamedRange",
      params: { name: "Sales", range, comment: "note", formula: "=A1" },
    } as never);
    expect(s.updateNamedRange).toHaveBeenCalledWith("Sales", range, "note", "=A1");
    expect(result).toBeNull();
  });

  it("stops with a message on an unknown step type", () => {
    const s = fakeStore();
    const result = executeStep(s as never, { action: "mysteryStep", params: {} } as never);
    expect(result).toBe("This macro contains a step FluxSheets cannot replay: mysteryStep");
  });
});
