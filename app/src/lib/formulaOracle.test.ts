import { describe, it, expect } from "vitest";
import { HyperFormula } from "hyperformula";
import { evaluateFormula } from "./formulaEngine";
import type { CellValue } from "../types";

/**
 * Formula-correctness oracle (Workstream D3).
 *
 * Cross-checks FluxSheets' from-scratch engine against HyperFormula on a battery of
 * self-contained formulas (literal args). HyperFormula is a TEST-ONLY devDependency — it is
 * GPLv3 and is NEVER bundled into the product. This is an independent reference, not a
 * dependency: it catches silent miscalculations the in-house unit tests can't (they assert
 * hand-computed expectations; the oracle asserts agreement with a mature engine).
 *
 * A case that legitimately differs (function FluxSheets implements differently-but-validly,
 * or doesn't implement) is moved to KNOWN_DIVERGENCES with a reason — never silently skipped.
 */

const hf = HyperFormula.buildEmpty({ licenseKey: "gpl-v3" });
const sheetId = hf.addSheet("o");
const sheetIdx = hf.getSheetId(sheetId)!;

function hfEval(formula: string): unknown {
  hf.setCellContents({ sheet: sheetIdx, row: 0, col: 0 }, [[`=${formula}`]]);
  return hf.getCellValue({ sheet: sheetIdx, row: 0, col: 0 });
}

function fsEval(formula: string): CellValue {
  return evaluateFormula(formula, () => null).value;
}

function isErr(v: unknown): boolean {
  if (typeof v === "string") return v.startsWith("#");
  if (v && typeof v === "object") return "type" in (v as object) || "value" in (v as object);
  return false;
}

function norm(v: unknown): number | string | boolean | "ERR" {
  if (isErr(v)) return "ERR";
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const t = v.trim().toUpperCase();
    if (t === "TRUE") return true;
    if (t === "FALSE") return false;
    const n = Number(v);
    return v !== "" && !isNaN(n) ? n : v;
  }
  return String(v);
}

// Formulas expected to AGREE between the two engines.
const BATTERY: string[] = [
  // math
  "SUM(1,2,3,4)", "PRODUCT(2,3,4)", "ROUND(3.14159,2)", "ROUNDUP(2.1,0)", "ROUNDDOWN(2.9,0)",
  "ABS(-7)", "POWER(2,10)", "SQRT(144)", "MOD(17,5)", "INT(7.8)", "CEILING(4.2,1)", "FLOOR(4.8,1)",
  "GCD(24,36)", "LCM(4,6)", "SUMPRODUCT(2,3)", "QUOTIENT(17,5)", "TRUNC(3.99)", "SIGN(-3)",
  // trig/log
  "DEGREES(PI())", "LOG(1000,10)", "LN(EXP(1))", "LOG10(100)",
  // stats
  "AVERAGE(2,4,6,8)", "MEDIAN(1,2,3,4,5)", "MAX(3,7,2)", "MIN(3,7,2)", "COUNT(1,2,3)",
  "STDEV(2,4,4,4,5,5,7,9)", "VAR(2,4,4,4,5,5,7,9)",
  // logic — use comparison expressions for booleans (HyperFormula errors on bare TRUE/FALSE
  // keywords in a formula string; FluxSheets and other spreadsheet apps accept them, but (1=1)/(1=2) is the
  // syntax both reference engines parse identically, keeping the comparison fair).
  "IF(5>3,10,20)", "AND((1=1),(1=1),(1=2))", "OR((1=2),(1=2),(1=1))", "NOT((1=2))",
  "IFERROR(1/0,99)", "IFS((1=2),1,(1=1),2)", "SWITCH(2,1,\"a\",2,\"b\",\"z\")",
  // text
  "CONCATENATE(\"a\",\"b\",\"c\")", "LEFT(\"hello\",3)", "RIGHT(\"hello\",2)", "MID(\"hello\",2,3)",
  "LEN(\"hello\")", "UPPER(\"abc\")", "LOWER(\"ABC\")", "TRIM(\"  hi  \")", "REPT(\"ab\",3)",
  "SUBSTITUTE(\"a-b-c\",\"-\",\"+\")", "FIND(\"l\",\"hello\")", "EXACT(\"a\",\"a\")",
  // lookup with array literals
  "VLOOKUP(2,{1,\"x\";2,\"y\";3,\"z\"},2,FALSE)",
  // financial
  "PMT(0.05/12,60,-10000)", "FV(0.05/12,60,-100,0)", "PV(0.05/12,60,-100)", "NPV(0.1,100,200,300)",
  // date (serial numbers — both use the 1900 system)
  "YEAR(DATE(2024,6,15))", "MONTH(DATE(2024,6,15))", "DAY(DATE(2024,6,15))",
  // conditional aggregation via array constants — see KNOWN_DIVERGENCES.
  "SUMIF({1,2,3,4},\">2\")", "COUNTIF({1,2,3,4},\">2\")",
];

// Cases where divergence is expected/acceptable — documented, not silently skipped.
const KNOWN_DIVERGENCES: Record<string, string> = {
  // The XLSX format requires SUMIF/COUNTIF's range to be a real reference, not an array constant —
  // FluxSheets errors (format-faithful), HyperFormula is lenient and computes a value. The
  // real range-based SUMIF/COUNTIF path is covered by formulaEngine.test.ts.
  "SUMIF({1,2,3,4},\">2\")": "array-constant range — invalid per the XLSX format; FluxSheets errors (correct), HF lenient",
  "COUNTIF({1,2,3,4},\">2\")": "array-constant range — invalid per the XLSX format; FluxSheets errors (correct), HF lenient",
};

describe("formula oracle — FluxSheets vs HyperFormula parity (D3)", () => {
  const mismatches: { formula: string; fs: unknown; hf: unknown }[] = [];

  for (const formula of BATTERY) {
    it(`parity: ${formula}`, () => {
      if (formula in KNOWN_DIVERGENCES) return;
      const fs = norm(fsEval(formula));
      const ref = norm(hfEval(formula));
      const ok = typeof fs === "number" && typeof ref === "number"
        ? Math.abs(fs - ref) < 1e-6 || (ref !== 0 && Math.abs((fs - ref) / ref) < 1e-9)
        : fs === ref;
      if (!ok) mismatches.push({ formula, fs, hf: ref });
      expect(ok, `${formula} → FluxSheets=${JSON.stringify(fs)} vs HyperFormula=${JSON.stringify(ref)}`).toBe(true);
    });
  }
});
