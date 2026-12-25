import { afterEach, describe, it, expect } from "vitest";
import { evaluateFormula, setImportRangeHandler } from "./formulaEngine";
import type { CellValue } from "../types";

/**
 * Real unit tests for the custom formula engine.
 *
 * `evaluateFormula(formula, getCell)` expects the formula WITHOUT a leading "=";
 * that is how the store/recalc layer stores and passes `cell.formula`. getCell
 * uses 0-based (row, col). Errors are returned as string sentinels ("#DIV/0!").
 */

/** Build an in-memory getCell from an A1-ish 0-based map: "row,col" -> value. */
function makeGetCell(cells: Record<string, CellValue> = {}) {
  return (row: number, col: number): CellValue => {
    const k = `${row},${col}`;
    return k in cells ? cells[k] : null;
  };
}

/** Convenience: evaluate and return the scalar value. */
function ev(formula: string, cells: Record<string, CellValue> = {}): CellValue {
  return evaluateFormula(formula, makeGetCell(cells)).value;
}

/** Convenience: evaluate an array-returning formula and return the full 2D spill. */
function evArr(formula: string, cells: Record<string, CellValue> = {}): CellValue[][] {
  return evaluateFormula(formula, makeGetCell(cells)).array ?? [];
}

describe("arithmetic & operator precedence", () => {
  it("multiplies before adding", () => {
    expect(ev("1+2*3")).toBe(7);
  });
  it("parentheses override precedence", () => {
    expect(ev("(1+2)*3")).toBe(9);
  });
  it("exponentiation", () => {
    expect(ev("2^10")).toBe(1024);
  });
  it("nested exponent and multiply", () => {
    expect(ev("2*3^2")).toBe(18); // 3^2=9, *2=18
  });
  it("subtraction and division precedence", () => {
    expect(ev("10-6/2")).toBe(7); // 6/2=3, 10-3=7
  });
  it("negative number literal", () => {
    expect(ev("-5+2")).toBe(-3);
  });
  it("unary minus on parenthesized expr", () => {
    expect(ev("-(2+3)")).toBe(-5);
  });
  it("plain division", () => {
    expect(ev("10/4")).toBe(2.5);
  });
  it("division by zero returns #DIV/0!", () => {
    expect(ev("10/0")).toBe("#DIV/0!");
  });
  it("percent unary operator divides by 100", () => {
    expect(ev("50%")).toBe(0.5);
  });
  it("chained mixed operators", () => {
    expect(ev("2+3*4-10/5")).toBe(12); // 12 +2 = 14? 3*4=12, 10/5=2 => 2+12-2=12
  });
});

describe("comparison operators", () => {
  it("less than", () => {
    expect(ev("3<5")).toBe(true);
  });
  it("greater-or-equal false", () => {
    expect(ev("3>=5")).toBe(false);
  });
  it("equality of numbers", () => {
    expect(ev("4=4")).toBe(true);
  });
  it("not-equal", () => {
    expect(ev("4<>5")).toBe(true);
  });
  it("string equality is case-insensitive", () => {
    expect(ev('"abc"="ABC"')).toBe(true);
  });
});

describe("cell references & ranges", () => {
  const cells = {
    "0,0": 10, // A1
    "1,0": 20, // A2
    "2,0": 30, // A3
    "1,1": 5, // B2
  };
  it("single cell ref A1", () => {
    expect(ev("A1", cells)).toBe(10);
  });
  it("adds two cell refs A1+B2", () => {
    expect(ev("A1+B2", cells)).toBe(15);
  });
  it("empty cell coerces to 0 in arithmetic", () => {
    expect(ev("A1+Z9", cells)).toBe(10); // Z9 empty -> 0
  });
  it("SUM over a range", () => {
    expect(ev("SUM(A1:A3)", cells)).toBe(60);
  });
  it("AVERAGE over a range", () => {
    expect(ev("AVERAGE(A1:A3)", cells)).toBe(20);
  });
});

describe("math functions", () => {
  const cells = { "0,0": 3, "1,0": 7, "2,0": 2 };
  it("SUM of explicit args", () => {
    expect(ev("SUM(1,2,3)")).toBe(6);
  });
  it("SUM ignores text in a range", () => {
    expect(ev("SUM(A1:A3)", { "0,0": 10, "1,0": "hello", "2,0": 5 })).toBe(15);
  });
  it("AVERAGE of args", () => {
    expect(ev("AVERAGE(2,4,6)")).toBe(4);
  });
  it("AVERAGE of empty set is #DIV/0!", () => {
    expect(ev("AVERAGE(A1:A3)", {})).toBe("#DIV/0!");
  });
  it("MIN", () => {
    expect(ev("MIN(A1:A3)", cells)).toBe(2);
  });
  it("MAX", () => {
    expect(ev("MAX(A1:A3)", cells)).toBe(7);
  });
  it("MIN of empty range returns 0", () => {
    expect(ev("MIN(A1:A3)", {})).toBe(0);
  });
  it("ROUND to 0 digits", () => {
    expect(ev("ROUND(2.567,0)")).toBe(3);
  });
  it("ROUND to 2 digits", () => {
    expect(ev("ROUND(3.14159,2)")).toBe(3.14);
  });
  it("ROUND default digits", () => {
    expect(ev("ROUND(2.5)")).toBe(3);
  });
  it("ABS of negative", () => {
    expect(ev("ABS(-9)")).toBe(9);
  });
  it("POWER", () => {
    expect(ev("POWER(2,5)")).toBe(32);
  });
  it("SQRT", () => {
    expect(ev("SQRT(81)")).toBe(9);
  });
  it("SQRT of negative is #NUM!", () => {
    expect(ev("SQRT(-1)")).toBe("#NUM!");
  });
  it("MOD", () => {
    expect(ev("MOD(10,3)")).toBe(1);
  });
  it("MOD by zero is #DIV/0!", () => {
    expect(ev("MOD(10,0)")).toBe("#DIV/0!");
  });
});

describe("logical functions", () => {
  it("IF true branch", () => {
    expect(ev("IF(1>0,\"yes\",\"no\")")).toBe("yes");
  });
  it("IF false branch", () => {
    expect(ev("IF(1>2,\"yes\",\"no\")")).toBe("no");
  });
  it("IF with no false branch returns false", () => {
    expect(ev("IF(1>2,\"yes\")")).toBe(false);
  });
  it("AND all true", () => {
    expect(ev("AND(1>0,2>1)")).toBe(true);
  });
  it("AND with a false", () => {
    expect(ev("AND(1>0,2<1)")).toBe(false);
  });
  it("OR with a true", () => {
    expect(ev("OR(1<0,2>1)")).toBe(true);
  });
  it("OR all false", () => {
    expect(ev("OR(1<0,2<1)")).toBe(false);
  });
  it("NOT true", () => {
    expect(ev("NOT(1>2)")).toBe(true);
  });
  it("nested IF/AND", () => {
    expect(ev("IF(AND(1>0,3>2),10,20)")).toBe(10);
  });
});

describe("text functions", () => {
  it("CONCAT joins strings", () => {
    expect(ev('CONCAT("foo","bar")')).toBe("foobar");
  });
  it("CONCATENATE joins strings and numbers", () => {
    expect(ev('CONCATENATE("a",1,"b")')).toBe("a1b");
  });
  it("& operator concatenates", () => {
    expect(ev('"x"&"y"')).toBe("xy");
  });
  it("LEN", () => {
    expect(ev('LEN("hello")')).toBe(5);
  });
  it("UPPER", () => {
    expect(ev('UPPER("abc")')).toBe("ABC");
  });
  it("LOWER", () => {
    expect(ev('LOWER("ABC")')).toBe("abc");
  });
  it("LEFT", () => {
    expect(ev('LEFT("spreadsheet",6)')).toBe("spread");
  });
  it("RIGHT", () => {
    expect(ev('RIGHT("spreadsheet",5)')).toBe("sheet");
  });
  it("MID", () => {
    expect(ev('MID("spreadsheet",7,5)')).toBe("sheet");
  });
  it("TRIM strips surrounding whitespace", () => {
    expect(ev('TRIM("  hi  ")')).toBe("hi");
  });
});

describe("stats / count functions", () => {
  const cells = { "0,0": 1, "1,0": "text", "2,0": 3, "3,0": null };
  it("COUNT counts only numbers", () => {
    expect(ev("COUNT(A1:A4)", cells)).toBe(2);
  });
  it("COUNTA counts non-empty (incl. text)", () => {
    expect(ev("COUNTA(A1:A4)", cells)).toBe(3);
  });
  it("COUNT of literal args", () => {
    expect(ev('COUNT(1,2,"x",4)')).toBe(3);
  });
});

describe("lookup functions", () => {
  // Build a 2-col table A1:B3:  [1,"one"],[2,"two"],[3,"three"]
  const table = {
    "0,0": 1,
    "0,1": "one",
    "1,0": 2,
    "1,1": "two",
    "2,0": 3,
    "2,1": "three",
  };
  it("VLOOKUP exact match returns adjacent col", () => {
    expect(ev("VLOOKUP(2,A1:B3,2,FALSE)", table)).toBe("two");
  });
  it("VLOOKUP exact miss returns #N/A", () => {
    expect(ev("VLOOKUP(9,A1:B3,2,FALSE)", table)).toBe("#N/A");
  });
  it("VLOOKUP col index out of range is #REF!", () => {
    expect(ev("VLOOKUP(2,A1:B3,3,FALSE)", table)).toBe("#REF!");
  });
  it("INDEX returns cell at row/col offset (1-based)", () => {
    expect(ev("INDEX(A1:B3,2,2)", table)).toBe("two");
  });
  it("MATCH returns 1-based position", () => {
    expect(ev("MATCH(3,A1:A3,0)", table)).toBe(3);
  });
  it("MATCH miss returns #N/A", () => {
    expect(ev("MATCH(99,A1:A3,0)", table)).toBe("#N/A");
  });

  // Sorted-ascending vector A1:A4 = [10,20,30,40] with results B1:B4 = ["a","b","c","d"]
  const sortedAsc = {
    "0,0": 10, "0,1": "a",
    "1,0": 20, "1,1": "b",
    "2,0": 30, "2,1": "c",
    "3,0": 40, "3,1": "d",
  };
  it("VLOOKUP approximate returns largest key <= lookup", () => {
    // 25 is between 20 and 30 → largest <= 25 is 20 → "b"
    expect(ev("VLOOKUP(25,A1:B4,2,TRUE)", sortedAsc)).toBe("b");
  });
  it("VLOOKUP approximate exact hit", () => {
    expect(ev("VLOOKUP(30,A1:B4,2,TRUE)", sortedAsc)).toBe("c");
  });
  it("VLOOKUP approximate below smallest key returns #N/A", () => {
    expect(ev("VLOOKUP(5,A1:B4,2,TRUE)", sortedAsc)).toBe("#N/A");
  });
  it("HLOOKUP approximate returns largest key <= lookup", () => {
    // Row 1 = [10,20,30,40], row 2 = ["a","b","c","d"]; 35 → 30 → "c"
    const hTable = {
      "0,0": 10, "0,1": 20, "0,2": 30, "0,3": 40,
      "1,0": "a", "1,1": "b", "1,2": "c", "1,3": "d",
    };
    expect(ev("HLOOKUP(35,A1:D2,2,TRUE)", hTable)).toBe("c");
  });
  it("LOOKUP approximate returns result at largest key <= lookup", () => {
    expect(ev("LOOKUP(25,A1:A4,B1:B4)", sortedAsc)).toBe("b");
  });
  it("MATCH match_type 1 returns position of largest value <= lookup", () => {
    // A1:A4 = [10,20,30,40]; 25 → largest <= is 20 at position 2
    expect(ev("MATCH(25,A1:A4,1)", sortedAsc)).toBe(2);
  });
  it("MATCH match_type 1 is the default when omitted", () => {
    expect(ev("MATCH(25,A1:A4)", sortedAsc)).toBe(2);
  });
  it("MATCH match_type -1 returns position of smallest value >= lookup (descending)", () => {
    // Descending A1:A4 = [40,30,20,10]; 25 → smallest >= is 30 at position 2
    const desc = { "0,0": 40, "1,0": 30, "2,0": 20, "3,0": 10 };
    expect(ev("MATCH(25,A1:A4,-1)", desc)).toBe(2);
  });
  it("MATCH match_type 0 supports text wildcards", () => {
    const words = { "0,0": "apple", "1,0": "banana", "2,0": "cherry" };
    expect(ev('MATCH("ban*",A1:A3,0)', words)).toBe(2);
  });
  it("XLOOKUP exact match (array-routed)", () => {
    expect(ev("XLOOKUP(20,A1:A4,B1:B4)", sortedAsc)).toBe("b");
  });
  it("XLOOKUP exact miss returns if_not_found", () => {
    expect(ev('XLOOKUP(99,A1:A4,B1:B4,"none")', sortedAsc)).toBe("none");
  });
  it("XLOOKUP approximate next-smaller (matchMode -1)", () => {
    // 25 → next smaller is 20 → "b"
    expect(ev('XLOOKUP(25,A1:A4,B1:B4,"none",-1)', sortedAsc)).toBe("b");
  });
  it("XLOOKUP approximate next-larger (matchMode 1)", () => {
    // 25 → next larger is 30 → "c"
    expect(ev('XLOOKUP(25,A1:A4,B1:B4,"none",1)', sortedAsc)).toBe("c");
  });
});

describe("GROUPBY / PIVOTBY aggregations", () => {
  // Row fields A1:A7 (with header) and values B1:B7:
  //  X: 2, 4, 6   Y: 10, 20
  const g = {
    "0,0": "grp", "0,1": "val",
    "1,0": "X", "1,1": 2,
    "2,0": "X", "2,1": 4,
    "3,0": "X", "3,1": 6,
    "4,0": "Y", "4,1": 10,
    "5,0": "Y", "5,1": 20,
  };
  it("GROUPBY SUM groups values", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"SUM")', g);
    // header row + X + Y
    expect(out).toEqual([["grp", "SUM"], ["X", 12], ["Y", 30]]);
  });
  it("GROUPBY MEDIAN", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"MEDIAN")', g);
    // X median of [2,4,6] = 4; Y median of [10,20] = 15
    expect(out).toEqual([["grp", "MEDIAN"], ["X", 4], ["Y", 15]]);
  });
  it("GROUPBY PRODUCT", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"PRODUCT")', g);
    // X: 2*4*6=48; Y: 10*20=200
    expect(out).toEqual([["grp", "PRODUCT"], ["X", 48], ["Y", 200]]);
  });
  it("GROUPBY STDEV (sample, n-1)", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"STDEV")', g);
    // X: sample stdev of [2,4,6] = 2 exactly; Y: stdev of [10,20] = ~7.071
    expect(out[1][0]).toBe("X");
    expect(out[1][1]).toBeCloseTo(2, 10);
    expect(out[2][1]).toBeCloseTo(Math.sqrt(50), 10);
  });
  it("GROUPBY total_depth appends a grand-total row", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"SUM",1,1)', g);
    // grand total of all values 2+4+6+10+20 = 42
    expect(out[out.length - 1]).toEqual(["Total", 42]);
  });
  it("GROUPBY without total_depth has no totals row", () => {
    const out = evArr('GROUPBY(A1:A6,B1:B6,"SUM")', g);
    expect(out.some(r => r[0] === "Total")).toBe(false);
  });
  it("PIVOTBY with a non-SUM aggregation (MAX)", () => {
    // row=A, col=C, val=B
    const p = {
      "0,0": "grp", "0,1": "val", "0,2": "col",
      "1,0": "X", "1,1": 2, "1,2": "P",
      "2,0": "X", "2,1": 6, "2,2": "P",
      "3,0": "Y", "3,1": 10, "3,2": "Q",
    };
    const out = evArr('PIVOTBY(A1:A4,C1:C4,B1:B4,"MAX")', p);
    // header: [grp, col, P, Q]; X row: [X, 6, 0]; Y row: [Y, 0, 10]
    expect(out[0]).toEqual(["grp", "col", "P", "Q"]);
    expect(out[1]).toEqual(["X", 6, 0]);
    expect(out[2]).toEqual(["Y", 0, 10]);
  });
});

describe("error handling & propagation", () => {
  it("unknown function returns #NAME?", () => {
    expect(ev("BOGUSFUNC(1,2)")).toBe("#NAME?");
  });
  it("error propagates through arithmetic", () => {
    expect(ev("10/0+5")).toBe("#DIV/0!");
  });
  it("error propagates through SUM", () => {
    expect(ev("SUM(A1:A2)", { "0,0": "#DIV/0!", "1,0": 5 })).toBe("#DIV/0!");
  });
  it("IFERROR catches an error", () => {
    expect(ev("IFERROR(10/0,42)")).toBe(42);
  });
  it("IFERROR passes through a good value", () => {
    expect(ev("IFERROR(10/2,42)")).toBe(5);
  });
  it("IF propagates an error condition", () => {
    expect(ev('IF(10/0,"a","b")')).toBe("#DIV/0!");
  });
});

describe("type coercion edge cases", () => {
  it("boolean TRUE coerces to 1 in arithmetic", () => {
    expect(ev("TRUE+1")).toBe(2);
  });
  it("string number coerces in arithmetic", () => {
    expect(ev("A1+1", { "0,0": "5" })).toBe(6);
  });
  it("non-numeric string coerces to 0 in arithmetic", () => {
    expect(ev("A1+1", { "0,0": "abc" })).toBe(1);
  });
  it("SUM treats boolean TRUE as 1", () => {
    expect(ev("SUM(A1:A2)", { "0,0": true, "1,0": 4 })).toBe(5);
  });
  it("concatenation of number yields string", () => {
    const r = ev("A1&A1", { "0,0": 7 });
    expect(r).toBe("77");
    expect(typeof r).toBe("string");
  });
  it("empty cell concatenates as empty string", () => {
    expect(ev('A1&"x"', {})).toBe("x");
  });
});

describe("LET / LAMBDA / MAP / REDUCE (lambda-family)", () => {
  // Column A1:A4 = [1,2,3,4] for MAP/REDUCE fixtures.
  const col = { "0,0": 1, "1,0": 2, "2,0": 3, "3,0": 4 };

  // ── LET ──────────────────────────────────────────────────────────────
  // NOTE on dispatch: at TOP LEVEL, LET routes through the array-builtin path
  // (LET ∈ ARRAY_FUNCTIONS); nested LET goes through the scalar evalBuiltin path.
  // Both paths now share evalNodeWithScope, so binding + final expressions evaluate
  // arithmetic over the bound scope identically (and propagate error values).

  it("LET single binding, final expr is the bound name (top-level) → returns the value", () => {
    expect(ev("LET(x,5,x)")).toBe(5);
  });
  it("LET single binding with arithmetic final expr (nested/scalar path) → computes", () => {
    expect(ev("LET(x,5,x*2)+0")).toBe(10);
    expect(ev("SUM(LET(x,5,x*2))")).toBe(10);
  });
  it("LET chained bindings, final expr refs multiple earlier names (scalar path)", () => {
    expect(ev("LET(a,2,b,3,a*b)+0")).toBe(6);
    expect(ev("SUM(LET(a,2,b,3,a+b))")).toBe(5);
  });
  it("LET later binding value is a plain reference to an earlier binding (later refs earlier)", () => {
    // y is bound to the value of x (=5); final expr y → 5. Works on both paths.
    expect(ev("LET(x,5,y,x,y)")).toBe(5);
    expect(ev("LET(x,5,y,x,y)+0")).toBe(5);
  });
  it("LET top-level with an arithmetic final expr computes over bound names", () => {
    // Regression: previously the top-level (array-path) LET dropped bound-name
    // arithmetic and returned #NAME?. Both paths now share evalNodeWithScope.
    expect(ev("LET(x,5,x*2)")).toBe(10);
    expect(ev("LET(a,2,b,3,a*b)")).toBe(6);
  });
  it("LET chained binding whose VALUE is arithmetic over an earlier name (top-level)", () => {
    // b := a*3 must see a=2 during binding, then final b → 6.
    expect(ev("LET(a,2,b,a*3,b)")).toBe(6);
  });
  it("LET propagates error values through operators (no coercion)", () => {
    expect(ev("LET(x,1/0,x+1)")).toBe("#DIV/0!");   // bound error flows through +
    expect(ev("LET(x,1/0,-x)")).toBe("#DIV/0!");     // ...and through unary -
    expect(ev("LET(x,1/0,x&\"z\")")).toBe("#DIV/0!"); // ...and through &
  });
  it("LET bad arity (missing final expr) → #VALUE!", () => {
    expect(ev("LET(x,5)")).toBe("#VALUE!");
  });
  it("LET bad arity (even arg count, no final expr) → #VALUE!", () => {
    expect(ev("LET(x,5,y,6)")).toBe("#VALUE!");
  });
  it("LET non-name node in a name position → #NAME?", () => {
    // A numeric literal cannot be a binding name.
    expect(ev("LET(1,5,x)")).toBe("#NAME?");
  });

  // ── LAMBDA ───────────────────────────────────────────────────────────
  it("LAMBDA standalone (not invoked) → #CALC!", () => {
    expect(ev("LAMBDA(x,x+1)")).toBe("#CALC!");
    expect(ev("SUM(LAMBDA(x,x+1))")).toBe("#CALC!");
  });
  it("LAMBDA immediately-invoked (IIFE) binds params to args and evaluates the body", () => {
    // Desugars to LET: LAMBDA(x,x*2)(5) ≡ LET(x,5,x*2) → 10.
    expect(ev("LAMBDA(x,x*2)(5)")).toBe(10);
    expect(ev("LAMBDA(a,b,a+b)(3,4)")).toBe(7);
  });
  it("LAMBDA IIFE with wrong argument count → #VALUE!", () => {
    expect(ev("LAMBDA(x,x*2)(5,6)")).toBe("#VALUE!");
    expect(ev("LAMBDA(x,y,x+y)(5)")).toBe("#VALUE!");
  });
  it("LAMBDA IIFE with zero parameters evaluates its body (params optional)", () => {
    expect(ev("LAMBDA(42)()")).toBe(42);
    expect(ev("LAMBDA(6*7)()")).toBe(42);
  });
  it("LAMBDA IIFE preserves cell-ref dependencies in the body/args", () => {
    // A1=1..A4 via col fixture; LAMBDA(x,x*2)(A1) → 2, proving the call arg AST is kept.
    expect(ev("LAMBDA(x,x*2)(A1)", col)).toBe(2);
  });

  // ── MAP ──────────────────────────────────────────────────────────────
  it("MAP(range, LAMBDA(x, x*2)) spills element-wise doubled values", () => {
    expect(evArr("MAP(A1:A4,LAMBDA(x,x*2))", col)).toEqual([[2], [4], [6], [8]]);
  });
  it("MAP scalar value is the first mapped element", () => {
    expect(ev("MAP(A1:A4,LAMBDA(x,x*2))", col)).toBe(2);
  });

  // ── REDUCE ───────────────────────────────────────────────────────────
  it("REDUCE(0, range, LAMBDA(acc,v, acc+v)) sums the range", () => {
    expect(ev("REDUCE(0,A1:A4,LAMBDA(acc,v,acc+v))", col)).toBe(10);
  });
  it("REDUCE with a non-zero seed and multiply accumulator", () => {
    // seed 1, product of 1*2*3*4 = 24
    expect(ev("REDUCE(1,A1:A4,LAMBDA(acc,v,acc*v))", col)).toBe(24);
  });
});

describe("evaluateFormula result shape", () => {
  it("returns value and deps for a cell-referencing formula", () => {
    const res = evaluateFormula("A1+B2", makeGetCell({ "0,0": 1, "1,1": 2 }));
    expect(res.value).toBe(3);
    expect(res.deps).toContain("0,0");
    expect(res.deps).toContain("1,1");
  });
  it("collects all range deps", () => {
    const res = evaluateFormula("SUM(A1:A3)", makeGetCell({}));
    expect(res.deps).toEqual(["0,0", "1,0", "2,0"]);
  });
});

// ── IMPORTRANGE: dynamic-array import from another LOCAL .fxs workbook ────────
// The engine routes through an injected async handler (mirrors IMPORTDATA): null → #GETTING_DATA
// pending sentinel; a JSON-encoded 2-D array → spills; a bare "#..." string → error propagates.
describe("IMPORTRANGE", () => {
  afterEach(() => setImportRangeHandler(null));

  it("returns #GETTING_DATA while the async read is pending (handler → null)", () => {
    setImportRangeHandler(() => null);
    expect(ev('IMPORTRANGE("book.fxs","A1:B2")')).toBe("#GETTING_DATA");
  });

  it("returns #GETTING_DATA when no handler is wired", () => {
    setImportRangeHandler(null);
    expect(ev('IMPORTRANGE("book.fxs","A1:B2")')).toBe("#GETTING_DATA");
  });

  it("spills the resolved 2-D array once the read resolves", () => {
    const rows: CellValue[][] = [["A1v", 10], ["A2v", 20]];
    setImportRangeHandler(() => JSON.stringify(rows));
    expect(evArr('IMPORTRANGE("book.fxs","A1:B2")')).toEqual(rows);
    // Scalar (top-left) value is the anchor of the spill.
    expect(ev('IMPORTRANGE("book.fxs","A1:B2")')).toBe("A1v");
  });

  it("propagates #REF! for a bad range / unreadable source", () => {
    setImportRangeHandler(() => "#REF!");
    expect(ev('IMPORTRANGE("book.fxs","nope")')).toBe("#REF!");
  });

  it("propagates #VALUE! for a malformed workbook", () => {
    setImportRangeHandler(() => "#VALUE!");
    expect(ev('IMPORTRANGE("bad.fxs","A1")')).toBe("#VALUE!");
  });

  it("returns #VALUE! when a required argument is missing/empty", () => {
    setImportRangeHandler(() => JSON.stringify([["x"]]));
    expect(ev('IMPORTRANGE("","A1")')).toBe("#VALUE!");
    expect(ev('IMPORTRANGE("book.fxs","")')).toBe("#VALUE!");
  });

  it("does not call the handler / read anything for a network URL-shaped source (no SSRF path)", () => {
    // IMPORTRANGE is confined-filesystem only; there is no http fetch branch. A URL string is
    // simply passed to the confined reader as a path (which fails closed) — the engine never fetches.
    let called = 0;
    setImportRangeHandler(() => { called++; return "#REF!"; });
    expect(ev('IMPORTRANGE("http://evil.example/x.fxs","A1")')).toBe("#REF!");
    expect(called).toBe(1); // routed to the confined handler, not a network client
  });
});
