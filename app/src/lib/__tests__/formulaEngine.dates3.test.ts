import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("serial date month and workday functions", () => {
  it("calculates EDATE documented examples", () => {
    expect(evaluateFormula("EDATE(DATE(2011,1,15),1)", () => null).value).toBe(40589);
    expect(evaluateFormula("EDATE(DATE(2011,1,15),-1)", () => null).value).toBe(40527);
    expect(evaluateFormula("EDATE(DATE(2011,1,15),2)", () => null).value).toBe(40617);
  });

  it("calculates EOMONTH documented examples", () => {
    expect(evaluateFormula("EOMONTH(DATE(2011,1,1),1)", () => null).value).toBe(40602);
    expect(evaluateFormula("EOMONTH(DATE(2011,1,1),-3)", () => null).value).toBe(40482);
  });

  it("calculates NETWORKDAYS documented examples with holiday ranges", () => {
    expect(evaluateFormula("NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1))", () => null).value).toBe(110);
    expect(evaluateFormula("NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),A1)", () => 41235).value).toBe(109);
    expect(evaluateFormula("NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),A1:A3)", (r, c) => (c === 0 ? [41235, 41247, 41295][r] : null) ?? null).value).toBe(107);
  });

  it("calculates WORKDAY documented examples with holiday ranges", () => {
    expect(evaluateFormula("WORKDAY(DATE(2008,10,1),151)", () => null).value).toBe(39933);
    expect(evaluateFormula("WORKDAY(DATE(2008,10,1),151,A1:A3)", (r, c) => (c === 0 ? [39778, 39786, 39834][r] : null) ?? null).value).toBe(39938);
  });
});
