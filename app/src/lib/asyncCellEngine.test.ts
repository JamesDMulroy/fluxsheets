import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  configureAsyncCellEngine,
  getImport,
  getImportRange,
  getAI,
  getJS,
  primeImportCache,
  extractFxsRange,
  IMPORT_RANGE_MAX_CELLS,
  __resetAsyncCellEngine,
} from "./asyncCellEngine";
import { markWorkbookTrusted, __resetExternalContentTrust } from "./externalContentTrust";

// These tests exercise the RESOLVER PLUMBING (cache miss → background resolve →
// writeback → cache hit), which only runs once the workbook is allowed to use
// external content. The gate itself — that an untrusted workbook reaches NONE of
// these resolvers — is proved separately in externalContentTrust.test.ts, so the
// setup here grants trust the way a trusted-source load path does.
function trustedWorkbook(): void {
  __resetAsyncCellEngine();
  __resetExternalContentTrust();
  markWorkbookTrusted();
}

/** Build a minimal .fxs workbook JSON for IMPORTRANGE fixtures. */
function makeFxs(sheets: { name: string; cells: Record<string, { v?: unknown; f?: string }> }[]): string {
  return JSON.stringify({
    version: 1,
    activeSheetIndex: 0,
    styles: [],
    sheets: sheets.map((s) => ({ id: s.name, name: s.name, cells: s.cells })),
  });
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// B3 regression: before this engine the cache primers had ZERO callers, so IMPORT*/=AI()/=JS()
// were permanently stuck at #GETTING_DATA / #COMPUTING. These assert the writeback actually runs:
// first eval misses (→ sentinel), a background resolve lands, recalc is triggered, next eval hits.
describe("asyncCellEngine writeback (B3)", () => {
  beforeEach(trustedWorkbook);

  it("IMPORT: misses then resolves and triggers recalc", async () => {
    const onResolved = vi.fn();
    const importResolver = vi.fn().mockResolvedValue("DATA");
    configureAsyncCellEngine({ importResolver, onResolved });

    expect(getImport("http://x/data", "text")).toBeNull(); // first eval -> #GETTING_DATA
    await flush();
    expect(onResolved).toHaveBeenCalled();                  // recalc re-triggered
    expect(getImport("http://x/data", "text")).toBe("DATA"); // now resolves
    expect(importResolver).toHaveBeenCalledTimes(1);
  });

  it("dedupes concurrent in-flight requests for the same key", async () => {
    const importResolver = vi.fn().mockResolvedValue("ONCE");
    configureAsyncCellEngine({ importResolver, onResolved: () => {} });
    getImport("http://x/d", "text");
    getImport("http://x/d", "text");
    getImport("http://x/d", "text");
    await flush();
    expect(importResolver).toHaveBeenCalledTimes(1);
  });

  it("AI: stays null until a resolver is configured (default-off egress)", async () => {
    configureAsyncCellEngine({ onResolved: () => {} }); // no aiResolver
    expect(getAI("hi", "ctx")).toBeNull();
    await flush();
    expect(getAI("hi", "ctx")).toBeNull(); // still unresolved — no egress
  });

  it("AI: resolves once a provider resolver is configured", async () => {
    configureAsyncCellEngine({ aiResolver: vi.fn().mockResolvedValue("42"), onResolved: () => {} });
    expect(getAI("q", "c")).toBeNull();
    await flush();
    expect(getAI("q", "c")).toBe("42");
  });

  it("JS: resolves through the injected evaluator", async () => {
    configureAsyncCellEngine({ jsResolver: vi.fn().mockResolvedValue(7), onResolved: () => {} });
    expect(getJS("return 3+4", [])).toBeNull();
    await flush();
    expect(getJS("return 3+4", [])).toBe(7);
  });

  it("caches #ERROR! when a resolver rejects", async () => {
    configureAsyncCellEngine({ importResolver: vi.fn().mockRejectedValue(new Error("net")), onResolved: () => {} });
    expect(getImport("http://bad", "text")).toBeNull();
    await flush();
    expect(getImport("http://bad", "text")).toBe("#ERROR!");
  });

  it("primeImportCache (REST back-compat) writes through and triggers recalc", () => {
    const onResolved = vi.fn();
    configureAsyncCellEngine({ onResolved });
    primeImportCache("http://primed", "PRIMED");
    expect(onResolved).toHaveBeenCalled();
    expect(getImport("http://primed", "text")).toBe("PRIMED");
  });
});

// ── IMPORTRANGE (SEC-02): confined-.fxs range import ─────────────────────────
describe("extractFxsRange (pure .fxs range extraction)", () => {
  const book = makeFxs([
    {
      name: "Sheet1",
      cells: {
        "0,0": { v: "A1v" }, "0,1": { v: 10 },
        "1,0": { v: "A2v" }, "1,1": { v: 20 },
        "2,1": { f: "=SUM(B1:B2)" }, // formula cell with no persisted literal → null
      },
    },
    { name: "Data 2", cells: { "0,0": { v: "second" } } },
  ]);

  it("returns the 2-D values for a rectangular range", () => {
    const r = extractFxsRange(book, "A1:B2");
    expect(r).toEqual({ ok: true, rows: [["A1v", 10], ["A2v", 20]] });
  });

  it("resolves a single-cell range", () => {
    expect(extractFxsRange(book, "B2")).toEqual({ ok: true, rows: [[20]] });
  });

  it("selects a named sheet, including quoted names with spaces", () => {
    expect(extractFxsRange(book, "'Data 2'!A1")).toEqual({ ok: true, rows: [["second"]] });
    expect(extractFxsRange(book, "Sheet1!A2")).toEqual({ ok: true, rows: [["A2v"]] });
  });

  it("defaults to the first sheet when no sheet is named", () => {
    expect(extractFxsRange(book, "A1")).toEqual({ ok: true, rows: [["A1v"]] });
  });

  it("returns null for a formula cell with no persisted literal value", () => {
    expect(extractFxsRange(book, "B3")).toEqual({ ok: true, rows: [[null]] });
  });

  it("bad/unparseable range → #REF!", () => {
    expect(extractFxsRange(book, "not-a-range")).toEqual({ ok: false, error: "#REF!" });
  });

  it("missing named sheet → #REF!", () => {
    expect(extractFxsRange(book, "Nope!A1")).toEqual({ ok: false, error: "#REF!" });
  });

  it("malformed / non-workbook JSON → #VALUE! (fails closed)", () => {
    expect(extractFxsRange("}{ not json", "A1")).toEqual({ ok: false, error: "#VALUE!" });
    expect(extractFxsRange("{\"sheets\":[]}", "A1")).toEqual({ ok: false, error: "#VALUE!" });
    expect(extractFxsRange("42", "A1")).toEqual({ ok: false, error: "#VALUE!" });
  });

  it("oversized range → #REF! (DoS guard)", () => {
    // A1:XFD100000 is far more than the cell cap.
    const r = extractFxsRange(book, "A1:XFD1048576");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("#REF!");
    // Sanity: the guard constant is a positive bound.
    expect(IMPORT_RANGE_MAX_CELLS).toBeGreaterThan(0);
  });

  it("sanitizes hostile non-scalar cell values to null (no object propagation)", () => {
    const hostile = JSON.stringify({
      version: 1, activeSheetIndex: 0, styles: [],
      sheets: [{ id: "s", name: "s", cells: { "0,0": { v: { evil: true } }, "0,1": { v: [1, 2, 3] } } }],
    });
    expect(extractFxsRange(hostile, "A1:B1")).toEqual({ ok: true, rows: [[null, null]] });
  });
});

describe("getImportRange async writeback (IMPORTRANGE)", () => {
  beforeEach(trustedWorkbook);

  it("misses (→ #GETTING_DATA) then resolves to a JSON-encoded 2-D array", async () => {
    const onResolved = vi.fn();
    const rows = [["x", 1], ["y", 2]];
    const importRangeResolver = vi.fn().mockResolvedValue(JSON.stringify(rows));
    configureAsyncCellEngine({ importRangeResolver, onResolved });

    expect(getImportRange("book.fxs", "A1:B2")).toBeNull(); // pending → engine shows #GETTING_DATA
    await flush();
    expect(onResolved).toHaveBeenCalled();
    expect(getImportRange("book.fxs", "A1:B2")).toBe(JSON.stringify(rows));
    expect(importRangeResolver).toHaveBeenCalledTimes(1);
  });

  it("dedupes concurrent reads for the same (source, range)", async () => {
    const importRangeResolver = vi.fn().mockResolvedValue("[[1]]");
    configureAsyncCellEngine({ importRangeResolver, onResolved: () => {} });
    getImportRange("b.fxs", "A1");
    getImportRange("b.fxs", "A1");
    getImportRange("b.fxs", "A1");
    await flush();
    expect(importRangeResolver).toHaveBeenCalledTimes(1);
  });

  it("caches an error sentinel when the confined read is rejected", async () => {
    // Simulates a path-outside-root / not-found rejection surfaced by the resolver.
    const importRangeResolver = vi.fn().mockResolvedValue("#REF!");
    configureAsyncCellEngine({ importRangeResolver, onResolved: () => {} });
    expect(getImportRange("../secret.fxs", "A1")).toBeNull();
    await flush();
    expect(getImportRange("../secret.fxs", "A1")).toBe("#REF!");
  });
});
