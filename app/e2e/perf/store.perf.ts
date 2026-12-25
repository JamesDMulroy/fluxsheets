/**
 * FluxSheets performance baseline — STORE / FORMULA-ENGINE tier.
 *
 * Exercises real product logic in Node (vitest), NOT the browser and NOT the
 * installed Tauri build: sheetStore.loadSheets (incl. initial full recalc),
 * recalcAll, incremental recalcDirty via setCellValue, setFindText search, and
 * saveToJson (.fxs serialization — the JS-side "save/export preparation" step;
 * disk IPC and native XLSX serialization are explicitly out of scope here).
 *
 * Datasets are generated at runtime; nothing bulky is committed. Sizes are
 * bounded and honest: SMALL (2k rows x 6 cols), MEDIUM (10k rows x 6 cols,
 * 60k cells / 20k live formulas), and a bounded LARGE tier at the low end of
 * the documented budget range (100k rows x 6 cols, 600k cells / 200k live
 * formulas). 500k/1M-row dense objects are deliberately NOT allocated here;
 * those budgets remain explicit gaps.
 *
 * This file is deliberately NOT matched by the default `vitest run` include
 * (`src/**​/*.test.ts`); it runs only via e2e/perf/vitest.perf.config.ts, so the
 * `npm run gate` loop is unaffected. Results are appended to the JSON file at
 * PERF_STORE_OUT (default e2e/perf/.artifacts/store-results.json).
 *
 * Timing thresholds are recorded, never asserted — the run fails only on real
 * harness errors (wrong computed values, missing results, I/O failure).
 */
import { describe, it, expect, afterAll } from "vitest";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { useSheetStore } from "../../src/store/sheetStore";
import { createSheet, generateSheetId, saveToJson } from "../../src/lib/fileTypes";
import { cellKey } from "../../src/lib/cellUtils";
import { clearFormulaCache } from "../../src/lib/formulaEngine";
import type { CellStyle, Sheet } from "../../src/types";

// Minimal localStorage shim (same rationale as src/store/demoWorkbook.integration.test.ts):
// vitest runs in the "node" environment and some store-adjacent modules read localStorage.
if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; },
    },
  });
}

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = process.env.PERF_STORE_OUT
  ? resolve(process.env.PERF_STORE_OUT)
  : resolve(HERE, ".artifacts/store-results.json");

interface TierDef { name: string; rows: number; cols: 6; iterations: number }
const TIERS: TierDef[] = [
  { name: "small-2k-rows", rows: 2_000, cols: 6, iterations: 5 },
  { name: "medium-10k-rows", rows: 10_000, cols: 6, iterations: 5 },
  // Bounded large tier: 100k rows is the LOW end of the documented budget range.
  // 500k/1M dense objects are intentionally NOT allocated in this harness.
  { name: "large-100k-rows", rows: 100_000, cols: 6, iterations: 3 },
];

interface SampleSet { unit: "ms"; iterations: number; samples: number[]; median: number; p95: number; min: number; max: number }
interface TierResult {
  tier: string;
  rows: number;
  cells: number;
  formulas: number;
  fxsBytes: number;
  benchmarks: Record<string, SampleSet>;
}

const allResults: TierResult[] = [];

function stats(samples: number[]): SampleSet {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
  return {
    unit: "ms",
    iterations: samples.length,
    samples: samples.map(n => Math.round(n * 100) / 100),
    median: Math.round(pick(0.5) * 100) / 100,
    p95: Math.round(pick(0.95) * 100) / 100,
    min: Math.round(sorted[0] * 100) / 100,
    max: Math.round(sorted[sorted.length - 1] * 100) / 100,
  };
}

/**
 * Build a deterministic generated sheet:
 *  - col A (0): row number; col B (1), C (2): pseudo-random-ish numbers
 *  - col D (3): formula `B{r}*C{r}`; col E (4): formula `D{r}*2`   -> 2 live formulas per row
 *  - col F (5): text `item-{r}`                                   -> find/search target corpus
 *  - H1 (0,7): formula `SUM(D1:D{R})`                             -> cross-range aggregate
 */
function buildGeneratedSheet(rows: number): Sheet {
  const sheet = createSheet(generateSheetId(), `Perf ${rows}`);
  for (let r = 0; r < rows; r++) {
    const a1row = r + 1;
    const b = (r * 7919) % 1000;
    const c = (r * 104729) % 97 + 1;
    sheet.cells.set(cellKey(r, 0), { value: r });
    sheet.cells.set(cellKey(r, 1), { value: b });
    sheet.cells.set(cellKey(r, 2), { value: c });
    sheet.cells.set(cellKey(r, 3), { value: null, formula: `B${a1row}*C${a1row}` });
    sheet.cells.set(cellKey(r, 4), { value: null, formula: `D${a1row}*2` });
    sheet.cells.set(cellKey(r, 5), { value: `item-${r}` });
  }
  sheet.cells.set(cellKey(0, 7), { value: null, formula: `SUM(D1:D${rows})` });
  return sheet;
}

function benchTier(tier: TierDef): TierResult {
  const s = useSheetStore.getState();
  const samples: Record<string, number[]> = {
    generate_sheet_cells: [],
    load_sheets_with_initial_full_recalc: [],
    recalc_all: [],
    incremental_edit_recalc: [],
    find_text_scan: [],
    save_to_json_fxs_serialize: [],
  };
  let expectedD0 = -1;
  let lastJsonBytes = 0;

  for (let i = 0; i < tier.iterations; i++) {
    // 1. fixture generation (harness cost — recorded for honesty, not a product metric)
    let t0 = performance.now();
    const sheet = buildGeneratedSheet(tier.rows);
    samples.generate_sheet_cells.push(performance.now() - t0);
    const styles: CellStyle[] = [];
    expectedD0 = ((0 * 7919) % 1000) * (((0 * 104729) % 97) + 1);

    // 2. loadSheets — real store load path incl. initial full recalc
    clearFormulaCache();
    t0 = performance.now();
    s.loadSheets([sheet], styles, 0);
    samples.load_sheets_with_initial_full_recalc.push(performance.now() - t0);

    // correctness guard: harness must be driving real recalc, or the numbers are worthless
    const loaded = useSheetStore.getState().activeSheet();
    const d0 = loaded.cells.get(cellKey(0, 3));
    if (d0?.computedValue !== expectedD0) {
      throw new Error(`harness error: D1 computed ${String(d0?.computedValue)}, expected ${expectedD0}`);
    }

    // 3. recalcAll — full engine recalc of the loaded sheet
    t0 = performance.now();
    useSheetStore.getState().recalcAll();
    samples.recalc_all.push(performance.now() - t0);

    // 4. incremental edit — setCellValue on B of a middle row; recalcDirty path
    const midRow = Math.floor(tier.rows / 2);
    t0 = performance.now();
    useSheetStore.getState().setCellValue(midRow, 1, "42");
    samples.incremental_edit_recalc.push(performance.now() - t0);
    const dMid = useSheetStore.getState().activeSheet().cells.get(cellKey(midRow, 3));
    if (dMid?.computedValue !== 42 * (((midRow * 104729) % 97) + 1)) {
      throw new Error(`harness error: incremental recalc wrong at row ${midRow}`);
    }

    // 5. find — setFindText scans every cell of the active sheet
    t0 = performance.now();
    useSheetStore.getState().setFindText(`item-${tier.rows - 7}`);
    samples.find_text_scan.push(performance.now() - t0);
    if (useSheetStore.getState().findResults.length !== 1) {
      throw new Error("harness error: find returned wrong result count");
    }

    // 6. save/export preparation — .fxs JSON serialization (JS side only)
    const st = useSheetStore.getState();
    t0 = performance.now();
    const json = saveToJson(st.sheets, st.styles, 0);
    samples.save_to_json_fxs_serialize.push(performance.now() - t0);
    lastJsonBytes = json.length;
    if (lastJsonBytes < 1000) throw new Error("harness error: serialized .fxs is implausibly small");
  }

  const benchmarks: Record<string, SampleSet> = {};
  for (const [k, v] of Object.entries(samples)) benchmarks[k] = stats(v);
  return {
    tier: tier.name,
    rows: tier.rows,
    cells: tier.rows * tier.cols + 1,
    formulas: tier.rows * 2 + 1,
    fxsBytes: lastJsonBytes,
    benchmarks,
  };
}

describe("perf baseline — store/formula-engine tier (node, safeTauri no-op)", () => {
  for (const tier of TIERS) {
    it(`measures ${tier.name} (${tier.rows * tier.cols} cells)`, () => {
      const result = benchTier(tier);
      allResults.push(result);
      // sanity assertions only — timing values are recorded, not gated
      expect(result.benchmarks.recalc_all.samples.length).toBe(tier.iterations);
      expect(result.benchmarks.recalc_all.median).toBeGreaterThanOrEqual(0);
    }, 300_000);
  }

  afterAll(() => {
    mkdirSync(dirname(OUT_PATH), { recursive: true });
    const payload = {
      tier: "store-formula-engine",
      runtime: `node ${process.version} / vitest`,
      buildMode: "source (vitest transform, safeTauri no-op)",
      generatedAt: new Date().toISOString(),
      results: allResults,
    };
    let existing: unknown[] = [];
    if (existsSync(OUT_PATH)) {
      try { existing = JSON.parse(readFileSync(OUT_PATH, "utf8")).runs ?? []; } catch { existing = []; }
    }
    existing.push(payload);
    writeFileSync(OUT_PATH, JSON.stringify({ runs: existing }, null, 2));
    // eslint-disable-next-line no-console
    console.log(`[perf] store results appended to ${OUT_PATH}`);
  });
});
