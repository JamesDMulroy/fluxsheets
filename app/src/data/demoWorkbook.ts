/**
 * Sample "=AI() demo" workbook — data module.
 *
 * Purpose: let a first-run / trial user see the =AI() cell function working WITHOUT
 * configuring an API key and WITHOUT any network egress. The sample sheet ships real
 * spreadsheet formulas (SUM / AVERAGE / growth) PLUS a few =AI() cells whose results are
 * served from a small, honest, PRE-COMPUTED map below.
 *
 * HONESTY: these are canned sample results, NOT a live model response. The sheet says so
 * in a visible banner cell and in a note on every =AI() cell. The demo path is taken for a
 * cell iff the demo sheet (id === DEMO_SHEET_ID) is the active sheet — see `resolveDemoAICell`.
 * It is keyed to the ACTUAL open sheet, not a mutable flag, so it cannot desync from what is
 * loaded, and it serves the canned result regardless of whether a provider is configured (so the
 * "not a live model" banner is never a lie and the demo never egresses). Real =AI() in any other
 * sheet/workbook is unaffected and runs live via the normal async path (getAI → aiResolver).
 */
import type { Cell, CellStyle, CellValue, RowDef, Sheet } from "../types";

/** Title shown in the app's title bar / recent shelf when the sample workbook is open. */
export const DEMO_WORKBOOK_NAME = "Sample Workbook — Demo";

/** Sheet id used for the demo — stable so tests can assert on it. */
export const DEMO_SHEET_ID = "demo-sample-workbook";

/** Visible honesty banner text (also asserted by tests/e2e). */
export const DEMO_BANNER_TEXT =
  "DEMO DATA — the =AI() cells below show pre-computed sample results, not a live model. " +
  "Add an AI provider key in Settings to run =AI() for real.";

/** Note attached to every =AI() cell so the canned nature is honest at the cell level too. */
export const DEMO_AI_CELL_NOTE =
  "Demo: pre-computed sample result (not a live model). Configure an AI provider in Settings to run =AI() live.";

/**
 * Pre-computed =AI() results: the exact prompt text (first argument of the =AI() call) → a
 * fixed, believable sample answer. Keyed by prompt only (the demo cells pass no context arg,
 * so context is ""). This is the single source of truth for what the demo cells resolve to.
 */
export const DEMO_AI_RESULTS: ReadonlyArray<{ prompt: string; context: string; result: string }> = [
  {
    prompt: "Summarize the six-month revenue trend in one sentence",
    context: "",
    result:
      "Revenue climbed steadily every month, from 12,000 in January to 21,500 in June — about 79% growth over the half-year.",
  },
  {
    prompt: "Classify this business as B2B or B2C in one word",
    context: "",
    result: "B2B",
  },
  {
    prompt: "Suggest one action to improve next quarter's profit",
    context: "",
    result:
      "Hold expense growth flat: costs rose ~20% while revenue rose ~79%, so keeping spend steady would widen margins next quarter.",
  },
];

/** Look up a canned demo result for an =AI() prompt+context. Returns undefined when there is none. */
export function getDemoAIResult(prompt: string, context: string): CellValue | undefined {
  const hit = DEMO_AI_RESULTS.find((r) => r.prompt === prompt && r.context === context);
  return hit ? hit.result : undefined;
}

/**
 * The honest gate for the demo =AI() path. Returns a canned result when the demo sheet is the
 * active sheet (`isDemoSheet`) and the prompt is a known demo prompt; otherwise `undefined`,
 * meaning "not my job — defer to the live async =AI() path". `isDemoSheet` is derived by the
 * caller from the ACTUAL loaded sheet id (=== DEMO_SHEET_ID), never a mutable flag, so it cannot
 * desync from what is open. Canned results are served regardless of provider configuration — the
 * demo is a zero-egress, honestly-labelled preview, so it must not fire live calls (which would
 * make the "not a live model" banner a lie). Live =AI() in real sheets is unaffected.
 *
 * Pure w.r.t. its inputs → fully unit-testable.
 */
export function resolveDemoAICell(
  prompt: string,
  context: string,
  isDemoSheet: boolean,
): CellValue | undefined {
  if (!isDemoSheet) return undefined; // not the demo sheet → live path
  return getDemoAIResult(prompt, context); // canned sample, or undefined if unknown prompt
}

// ── Sheet construction ──────────────────────────────────────────────────────

/** Shared styles for the demo sheet (index positions are referenced by cell.styleIndex). */
export const DEMO_STYLES: CellStyle[] = [
  /* 0 */ { bold: true, fontSize: 15 },                                   // title
  /* 1 */ { bold: true, italic: true, textColor: "#b45309", wrap: true }, // honesty banner (amber; wraps so the FULL disclosure is always readable)
  /* 2 */ { bold: true, textColor: "#0f766e" },                          // table header
  /* 3 */ { bold: true },                                                 // summary row labels/values
  /* 4 */ { bold: true, fontSize: 13, textColor: "#16a06d" },            // AI section header (jade)
  /* 5 */ { numberFormat: "0%", bold: true },                            // growth percentage
  /* 6 */ { wrap: true },                                                 // AI-insight result cells (wrap the full canned answer, no clipping)
];

function txt(value: string, styleIndex?: number): Cell {
  return { value, styleIndex };
}
function num(value: number, styleIndex?: number): Cell {
  return { value, styleIndex };
}
function fx(formula: string, styleIndex?: number, comment?: string): Cell {
  return { value: null, formula, styleIndex, comment };
}

const MONTHS = ["January", "February", "March", "April", "May", "June"];
const REVENUE = [12000, 13500, 15000, 17000, 19000, 21500];
const EXPENSES = [8000, 8200, 8600, 9000, 9300, 9600];

/**
 * Build the sample workbook Sheet model (real formulas + =AI() cells + honesty banner/notes).
 * Cell keys are 0-based "row,col". Returns the sheet plus the shared styles array to feed
 * `loadSheets(sheets, styles, 0)`.
 */
export function buildDemoWorkbook(): { sheet: Sheet; styles: CellStyle[] } {
  const cells = new Map<string, Cell>();

  // Title + honesty banner.
  cells.set("0,0", txt("FluxSheets — Sample Workbook", 0));
  cells.set("1,0", txt(DEMO_BANNER_TEXT, 1));

  // Table header at row index 3 (A4:D4).
  cells.set("3,0", txt("Month", 2));
  cells.set("3,1", txt("Revenue", 2));
  cells.set("3,2", txt("Expenses", 2));
  cells.set("3,3", txt("Profit", 2));

  // Data rows 4..9 (A5:D10). Profit is a real formula: Revenue − Expenses.
  for (let i = 0; i < MONTHS.length; i++) {
    const r = 4 + i;
    const a1 = r + 1; // 1-based row for A1 formula refs
    cells.set(`${r},0`, txt(MONTHS[i]));
    cells.set(`${r},1`, num(REVENUE[i]));
    cells.set(`${r},2`, num(EXPENSES[i]));
    cells.set(`${r},3`, fx(`B${a1}-C${a1}`));
  }

  // Summary rows (real aggregation formulas).
  cells.set("10,0", txt("Total", 3));
  cells.set("10,1", fx("SUM(B5:B10)", 3));
  cells.set("10,2", fx("SUM(C5:C10)", 3));
  cells.set("10,3", fx("SUM(D5:D10)", 3));

  cells.set("11,0", txt("Average", 3));
  cells.set("11,1", fx("AVERAGE(B5:B10)", 3));
  cells.set("11,2", fx("AVERAGE(C5:C10)", 3));
  cells.set("11,3", fx("AVERAGE(D5:D10)", 3));

  cells.set("12,0", txt("Growth (Jan→Jun)", 3));
  cells.set("12,1", fx("(B10-B5)/B5", 5));

  // AI insights — the =AI() cells. Each carries the honesty note.
  cells.set("14,0", txt("AI Insights (demo)", 4));

  cells.set("15,0", txt("Revenue trend"));
  cells.set("15,1", fx(`AI("${DEMO_AI_RESULTS[0].prompt}")`, 6, DEMO_AI_CELL_NOTE));

  cells.set("16,0", txt("Segment"));
  cells.set("16,1", fx(`AI("${DEMO_AI_RESULTS[1].prompt}")`, 6, DEMO_AI_CELL_NOTE));

  cells.set("17,0", txt("Next action"));
  cells.set("17,1", fx(`AI("${DEMO_AI_RESULTS[2].prompt}")`, 6, DEMO_AI_CELL_NOTE));

  // Widen a couple of columns so the demo reads well.
  const columns = new Map<number, { width: number }>([
    [0, { width: 150 }],
    [1, { width: 320 }],
    [2, { width: 110 }],
    [3, { width: 110 }],
  ]);

  // Taller rows so the wrapped honesty banner + canned AI answers are fully visible (never clipped).
  const rows = new Map<number, RowDef>([
    [1, { height: 44 }],  // honesty banner
    [15, { height: 48 }], // AI insight rows
    [16, { height: 48 }],
    [17, { height: 48 }],
  ]);

  const sheet: Sheet = {
    id: DEMO_SHEET_ID,
    name: "Demo",
    cells,
    columns,
    rows,
    frozenRows: 0,
    frozenCols: 0,
    charts: new Map(),
    // Merge the trust-critical cells across columns so nothing is clipped: the title, the full
    // honesty banner (A2:F2), and each canned AI answer (B:E) render their complete text.
    mergedCells: [
      { startRow: 0, startCol: 0, endRow: 0, endCol: 3 },
      { startRow: 1, startCol: 0, endRow: 1, endCol: 7 },
      { startRow: 15, startCol: 1, endRow: 15, endCol: 5 },
      { startRow: 16, startCol: 1, endRow: 16, endCol: 5 },
      { startRow: 17, startCol: 1, endRow: 17, endCol: 5 },
    ],
  };

  return { sheet, styles: DEMO_STYLES.map((s) => ({ ...s })) };
}
