import { describe, it, expect } from "vitest";
import { toCSV, isDateTimeFormat } from "./csvParser";
import { cellKey } from "./cellUtils";
import type { Cell, CellStyle } from "../types";

function one(cell: Cell, styles: CellStyle[] = []): string {
  return toCSV(new Map([[cellKey(0, 0), cell]]), 0, 0, styles);
}

describe("toCSV date and time export", () => {
  it("writes a date as shown", () => {
    expect(one({ value: 45293, styleIndex: 0 }, [{ numberFormat: "m/d/yyyy" }])).toBe("1/2/2024");
  });
  it("writes a date and time as shown", () => {
    expect(one({ value: 45293.5, styleIndex: 0 }, [{ numberFormat: "m/d/yyyy h:mm" }])).toBe("1/2/2024 12:00");
  });
  it("writes a time as shown", () => {
    expect(one({ value: 0.5, styleIndex: 0 }, [{ numberFormat: "h:mm" }])).toBe("12:00");
  });
  it("keeps the serial number with no style", () => {
    expect(one({ value: 45293 })).toBe("45293");
  });
  it("leaves non-date formats unchanged", () => {
    expect(one({ value: 1234.5, styleIndex: 0 }, [{ numberFormat: "#,##0.00" }])).toBe("1234.5");
  });
  it("writes a formula cell's computed value", () => {
    expect(one({ value: null, formula: "3+4", computedValue: 7 })).toBe("7");
  });
});

describe("isDateTimeFormat", () => {
  it("detects date and time tokens only outside quotes and brackets", () => {
    expect(isDateTimeFormat("m/d/yyyy")).toBe(true);
    expect(isDateTimeFormat("0.00")).toBe(false);
    expect(isDateTimeFormat('"day" 0')).toBe(false);
    expect(isDateTimeFormat("[Red]0")).toBe(false);
  });
});

describe("toCSV formula-like text", () => {
  it("marks text starting with = + - @ or a tab as plain text", () => {
    expect(one({ value: "=1+1" })).toBe("'=1+1");
    expect(one({ value: "+1" })).toBe("'+1");
    expect(one({ value: "-x" })).toBe("'-x");
    expect(one({ value: "@x" })).toBe("'@x");
    expect(one({ value: "\tx" })).toBe("'\tx");
  });
  it("quotes after marking", () => {
    expect(one({ value: '=HYPERLINK("a","b")' })).toBe(`"'=HYPERLINK(""a"",""b"")"`);
  });
  it("leaves numbers and ordinary text unchanged", () => {
    expect(one({ value: -5 })).toBe("-5");
    expect(one({ value: "a=b" })).toBe("a=b");
  });
});
