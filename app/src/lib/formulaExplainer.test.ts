import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { explainFormula } from "./formulaExplainer";

const VOLATILE_WARNING =
  "Contains volatile functions that may recalculate frequently.";

const warnsVolatile = (formula: string) =>
  explainFormula(formula).warnings.includes(VOLATILE_WARNING);

describe("explainFormula volatile-function warning", () => {
  it("warns for OFFSET", () => {
    expect(warnsVolatile("=OFFSET(A1,1,1)")).toBe(true);
  });

  it("warns for INDIRECT", () => {
    expect(warnsVolatile('=INDIRECT("A"&B1)')).toBe(true);
  });

  it("warns for a lowercase spelling", () => {
    expect(warnsVolatile("=offset(A1,1,1)")).toBe(true);
  });

  it("does not warn when neither function is present", () => {
    expect(warnsVolatile("=SUM(A1:A9)")).toBe(false);
  });

  // The point of the word boundaries: a name that merely CONTAINS the volatile
  // spelling is a different function or a defined name, and must not warn.
  it("does not warn for embedded words", () => {
    expect(warnsVolatile("=MYOFFSET(A1)")).toBe(false);
    expect(warnsVolatile("=OFFSETTED(A1)")).toBe(false);
    expect(warnsVolatile("=REINDIRECTION(A1)")).toBe(false);
    expect(warnsVolatile("=SUM(Table_INDIRECTED[Amount])")).toBe(false);
  });
});

describe("formulaExplainer source hygiene", () => {
  // The `\b` escapes in the volatile pattern were once literal U+0008 BACKSPACE
  // characters — a paste artifact that made the pattern match only a formula
  // containing a control character, i.e. never. Control characters are invisible
  // in review, so guard the source text itself rather than only the behaviour.
  const BACKSPACE = String.fromCharCode(8);

  it("uses real word-boundary escapes and carries no U+0008", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./formulaExplainer.ts", import.meta.url)),
      "utf8",
    );
    expect(source.includes(BACKSPACE)).toBe(false);
    expect(source).toContain("\\bOFFSET\\b");
    expect(source).toContain("\\bINDIRECT\\b");
  });
});
