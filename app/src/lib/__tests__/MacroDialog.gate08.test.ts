import { describe, expect, it } from "vitest";
import { hasMacroNameCollision, validateMacroStepParams, validateImportedMacros, deferObjectUrlRevocation, runMacroSteps } from "../../components/MacroDialog";

describe("MacroDialog gate 08 fixes", () => {
  it("stops playback and marks a failed step", async () => {
    const seen: string[] = [];
    const result = await runMacroSteps([1, 2], async step => { if (step === 1) throw new Error("bad"); }, message => seen.push(message));
    expect(result).toBe("failed");
    expect(seen).toEqual(["Step 1 failed: bad"]);
  });
  it("rejects invalid action parameters at dispatch", () => {
    expect(validateMacroStepParams({ action: "setCellValue", params: { row: "1", col: 0, value: "x" } } as never)).toBe(false);
  });
  it("rejects renaming to an existing macro name", () => {
    expect(hasMacroNameCollision([{ id: "a", name: "One" }, { id: "b", name: "Two" }], "a", " two ")).toBe(true);
  });
  it("defers object URL revocation until after the click task", () => {
    const calls: Array<() => void> = [];
    let revoked = false;
    deferObjectUrlRevocation(() => { revoked = true; }, cb => calls.push(cb));
    expect(revoked).toBe(false);
    calls[0]();
    expect(revoked).toBe(true);
  });
  it("rejects malformed and colliding imported macros", () => {
    expect(validateImportedMacros([{ id: "a", name: "One" }, { id: "b", name: " one " }], [])).toBe(false);
    expect(validateImportedMacros([{ id: "a", name: "One" }], [{ id: "x", name: " one " }])).toBe(false);
  });
});
