import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

const cases: Array<[string, string]> = [
  ["PRICEDISC", '"2008-02-15","2008-03-01",0.0525,100'],
  ["YIELDDISC", '"2008-02-16","2008-03-01",99.795,100'],
  ["PRICEMAT", '"2008-02-15","2008-04-13","2007-11-11",0.061,0.061'],
  ["YIELDMAT", '"2008-03-15","2008-11-03","2007-11-08",0.0625,100.0123'],
];

describe("FluxSheets bond functions on serials", () => {
  for (const [name, text] of cases) {
    const dv = text.replace(/"(\d{4}-\d\d-\d\d)"/g, 'DATEVALUE("$1")');
    it(`${name} finite and equal to DATEVALUE call (unverified vs Excel)`, () => {
      const a = ev(`${name}(${text})`);
      const b = ev(`${name}(${dv})`);
      expect(typeof a).toBe("number");
      expect(Number.isFinite(a as number)).toBe(true);
      expect(a).toBe(b);
    });
    it(`${name} invalid date gives #VALUE!`, () => {
      expect(ev(`${name}(${text.replace(/"\d{4}-\d\d-\d\d"/, '"abc"')})`)).toBe("#VALUE!");
    });
  }
});
