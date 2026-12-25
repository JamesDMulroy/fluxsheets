import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(
  resolve(__dirname, "../../components/ProtectSheetDialog.tsx"),
  "utf8",
);

describe("ProtectSheetDialog dead options removed (FSD5)", () => {
  it.each([
    "Select locked cells",
    "Select unlocked cells",
    "Format columns",
    "Format rows",
  ])("no checkbox labelled %s", label => {
    expect(src).not.toContain(label);
  });

  it.each([
    "allowSelectLocked",
    "allowSelectUnlocked",
    "allowFormatColumns",
    "allowFormatRows",
  ])("does not read or write %s", key => {
    expect(src).not.toContain(key);
  });

  it("still offers the enforced options", () => {
    for (const key of [
      "allowFormatCells",
      "allowInsertColumns",
      "allowInsertRows",
      "allowDeleteColumns",
      "allowDeleteRows",
      "allowSort",
      "allowFilter",
    ]) {
      expect(src).toContain(key);
    }
  });
});
