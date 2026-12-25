import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_AI_CONFIG,
  buildInlineFormulaPrompt,
  extractFormula,
  isAIConfigured,
} from "./aiFormula";
import { rememberAiKeySaved, saveAiConfig, type AiConfig } from "./aiConfig";

beforeEach(() => localStorage.clear());

describe("isAIConfigured (AI egress gate)", () => {
  it("is false by default", () => {
    expect(isAIConfigured(DEFAULT_AI_CONFIG)).toBe(false);
  });

  it("is true for local after settings are saved", () => {
    saveAiConfig(DEFAULT_AI_CONFIG);
    expect(isAIConfigured(DEFAULT_AI_CONFIG)).toBe(true);
  });

  it("is true when the selected provider has a remembered key", () => {
    const config: AiConfig = { ...DEFAULT_AI_CONFIG, provider: "openai" };
    rememberAiKeySaved(config, true);
    expect(isAIConfigured(config)).toBe(true);
  });

  it("is false when only another provider has a remembered key", () => {
    const config: AiConfig = { ...DEFAULT_AI_CONFIG, provider: "openai" };
    rememberAiKeySaved({ ...config, provider: "anthropic" }, true);
    expect(isAIConfigured(config)).toBe(false);
  });
});

describe("buildInlineFormulaPrompt", () => {
  it("includes the partial text, cell ref, and asks for formula-only output", () => {
    const p = buildInlineFormulaPrompt({ partial: "SUM(A", cellRef: "B10" });
    expect(p).toContain("B10");
    expect(p).toContain("SUM(A");
    expect(p.toLowerCase()).toContain("only the formula");
  });

  it("includes neighbor context when provided", () => {
    const p = buildInlineFormulaPrompt({ partial: "", cellRef: "C2", neighbors: ["A1=Region", "B1=Sales"] });
    expect(p).toContain("A1=Region");
    expect(p).toContain("B1=Sales");
  });

  it("omits the neighbor block when there are no neighbors", () => {
    const p = buildInlineFormulaPrompt({ partial: "AV", cellRef: "A1", neighbors: [] });
    expect(p).not.toContain("Nearby cells");
  });
});

describe("extractFormula", () => {
  it("returns null for empty input", () => expect(extractFormula("")).toBeNull());
  it("extracts a FORMULA: labeled line", () => expect(extractFormula("FORMULA: =SUM(A1:A10)\nEXPLANATION: sums")).toBe("=SUM(A1:A10)"));
  it("extracts a bare leading '=' line", () => expect(extractFormula("=AVERAGE(B1:B5)")).toBe("=AVERAGE(B1:B5)"));
  it("strips markdown backticks around the formula", () => expect(extractFormula("`=COUNT(A:A)`")).toBe("=COUNT(A:A)"));
  it("finds an embedded =FUNC(...) when no leading-= line exists", () => expect(extractFormula("Here you go: =VLOOKUP(A1,B:C,2,0) done")).toBe("=VLOOKUP(A1,B:C,2,0)"));
  it("returns null when nothing formula-shaped is present", () => expect(extractFormula("I cannot help with that.")).toBeNull());
});