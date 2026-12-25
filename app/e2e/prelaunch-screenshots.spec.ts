import { test, expect } from "@playwright/test";
import * as path from "path";
import * as fs from "fs";
import { fileURLToPath } from "url";
import { gotoGrid, ribbonTab, enterCell, installTauriFs, cell, contextAction } from "./fixtures/tauri-fs";

// Prelaunch screenshot capture.
// Drives the REAL UI in headless Chromium (pure browser mode / seeded in-memory
// Tauri stub, exactly like the other e2e specs) and archives curated PNGs at
// 1440x900 under docs/screenshots/prelaunch/. No images are
// generated or edited artificially; every PNG is a live render of the app.
//
// Determinism: each capture is its own test (fresh browser context, clean
// localStorage), fixture data is hardcoded, and screenshots are taken with
// animations disabled. The suite is run twice and compared in the run log.
//
// Known gaps (NOT captured): native OS file pickers, Tauri-runtime-only
// windows, destructive paths.

const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/screenshots/prelaunch");

function shotPath(name: string): string {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  return path.join(OUT_DIR, `${name}.png`);
}

async function shot(page: import("@playwright/test").Page, name: string): Promise<void> {
  await page.screenshot({ path: shotPath(name), animations: "disabled", caret: "hide" });
  // Validate immediately: the PNG must exist and be non-trivial.
  const st = fs.statSync(shotPath(name));
  expect(st.size, `${name}.png is empty`).toBeGreaterThan(1000);
}

async function setTheme(page: import("@playwright/test").Page, theme: "dark" | "light") {
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
  await page.waitForTimeout(150);
}

/** Deterministic fake dataset (no real workbook data): a small regional-sales table. */
async function populateGrid(page: import("@playwright/test").Page) {
  const rows: Array<[number, number, string]> = [
    [1, 1, "Region"], [1, 2, "Q1"], [1, 3, "Q2"],
    [2, 1, "North"], [2, 2, "120"], [2, 3, "135"],
    [3, 1, "South"], [3, 2, "98"], [3, 3, "141"],
    [4, 1, "West"], [4, 2, "110"], [4, 3, "129"],
    [5, 1, "East"], [5, 2, "87"], [5, 3, "102"],
    [6, 1, "Total"], [6, 2, "=SUM(B2:B5)"], [6, 3, "=SUM(C2:C5)"],
  ];
  for (const [r, c, v] of rows) await enterCell(page, r, c, v);
}

test.describe("prelaunch screenshot capture", () => {
  // The project device ("Desktop Chrome") overrides the config's 1440x900 with its
  // own 1280x720 — pin the launch-review resolution here, scoped to this spec only.
  test.use({ viewport: { width: 1440, height: 900 } });

  // NOTE: the Welcome hero renders light regardless of `data-theme` (verified:
  // default-theme and forced-light captures are byte-identical), so there is one
  // welcome capture. The grid app chrome honors both themes (see 04/05).
  test("01 welcome / first run", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".fx-headline")).toBeVisible();
    await expect(page.locator(".fx-recent-empty")).toContainText(/No recent sheets yet/i);
    await page.waitForTimeout(300);
    await shot(page, "01-welcome");
  });

  test("03 empty grid", async ({ page }) => {
    await gotoGrid(page);
    await shot(page, "03-grid-empty");
  });

  test("04 populated grid with formulas", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await expect(page.getByRole("gridcell", { name: "415" })).toBeVisible(); // =SUM(B2:B5)
    await shot(page, "04-grid-populated");
  });

  test("05 populated grid (light theme)", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await setTheme(page, "light");
    await shot(page, "05-grid-populated-light");
  });

  // NOTE: "Data" is the Toolbar's default active tab, so the Data ribbon is already
  // visible in 04/05 — a separate data-ribbon capture would be a byte-identical dup.
  for (const [name, tab] of [
    ["06-ribbon-file", "File"],
    ["08-ribbon-formula", "Formula"],
    ["09-ribbon-table", "Table"],
    ["11-ribbon-view", "View"],
  ] as const) {
    test(`${name}`, async ({ page }) => {
      await gotoGrid(page);
      await populateGrid(page);
      await ribbonTab(page, tab);
      await shot(page, name);
    });
  }

  // The Audit tab carries an "Inspection mode live" badge, so its accessible
  // name is not exactly "Audit" — match it with a regex instead of ribbonTab().
  test("10-ribbon-audit", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByRole("button", { name: /Audit/ }).first().click();
    await page.waitForTimeout(200);
    await shot(page, "10-ribbon-audit");
  });

  test("12 find & replace with matches", async ({ page }) => {
    await gotoGrid(page);
    await enterCell(page, 1, 1, "widget");
    await enterCell(page, 2, 1, "widget");
    await enterCell(page, 3, 1, "gadget");
    await page.getByTitle(/Find & Replace/).first().click();
    await expect(page.getByPlaceholder("Find...")).toBeVisible();
    await page.getByPlaceholder("Find...").click();
    await page.keyboard.type("widget", { delay: 20 });
    await page.waitForTimeout(300);
    await expect(page.getByText(/of 2 matches/)).toBeVisible();
    await shot(page, "12-find-replace-matches");
  });

  test("13 find & replace no-matches state", async ({ page }) => {
    await gotoGrid(page);
    await enterCell(page, 1, 1, "alpha");
    await page.getByTitle(/Find & Replace/).first().click();
    await page.getByPlaceholder("Find...").click();
    await page.keyboard.type("zzzznope", { delay: 20 });
    await page.waitForTimeout(300);
    await expect(page.getByText("No matches")).toBeVisible();
    await shot(page, "13-find-replace-no-matches");
  });

  test("14 conditional formatting editor", async ({ page }) => {
    await gotoGrid(page);
    await enterCell(page, 1, 1, "5");
    await enterCell(page, 2, 1, "50");
    await enterCell(page, 3, 1, "150");
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Cond. Format", exact: true }).first().click();
    await expect(page.getByTestId("cf-editor")).toBeVisible();
    await shot(page, "14-conditional-format-editor");
  });

  test("15 conditional formatting result painted on grid", async ({ page }) => {
    await gotoGrid(page);
    await enterCell(page, 1, 1, "5");
    await enterCell(page, 2, 1, "50");
    await enterCell(page, 3, 1, "150");
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Cond. Format", exact: true }).first().click();
    await expect(page.getByTestId("cf-editor")).toBeVisible();
    const range = page.getByPlaceholder("A1:A100");
    await range.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("A1:A3", { delay: 20 });
    const threshold = page.getByPlaceholder("0", { exact: true });
    await threshold.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("100", { delay: 20 });
    await page.getByRole("button", { name: "Add Rule", exact: true }).click().catch(() => {});
    await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await shot(page, "15-conditional-format-result");
  });

  test("17 pivot builder", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Table");
    await page.getByRole("button", { name: "Pivot Table", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Create Pivot Table" })).toBeVisible();
    await shot(page, "17-pivot-builder");
  });

  test("18 settings dialog", async ({ page }) => {
    await gotoGrid(page);
    await page.getByTitle(/Settings/).first().click();
    await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();
    await shot(page, "18-settings-dialog");
  });

  test("20 import-from-URL dialog", async ({ page }) => {
    await gotoGrid(page);
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "URL", exact: true }).first().click();
    await page.waitForTimeout(300);
    await shot(page, "20-import-url-dialog");
  });

  test("21 data import wizard", async ({ page }) => {
    await gotoGrid(page);
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Power Query", exact: true }).first().click();
    await page.waitForTimeout(300);
    await shot(page, "21-data-import-wizard");
  });

  test("22 demo workbook with honesty banner", async ({ page }) => {
    await page.goto("/?started");
    await expect(page.locator('[role="grid"]')).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByTestId("menu-open-sample").click();
    await expect(page.getByText(/Sample Workbook/i).first()).toBeVisible();
    await expect(page.getByText(/pre-computed sample results/i)).toBeVisible();
    await shot(page, "22-demo-workbook");
  });

  test("23 sort dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Sort", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Sort (Multi-Level)" })).toBeVisible();
    await shot(page, "23-sort-dialog");
  });

  test("24 named ranges dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Named Ranges" })).toBeVisible();
    await shot(page, "24-named-ranges-dialog");
  });

  test("25 goal seek dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "Goal Seek", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Goal Seek" })).toBeVisible();
    await shot(page, "25-goal-seek-dialog");
  });

  test("26 chart editor", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await cell(page, 1, 1).click();
    await cell(page, 6, 3).click({ modifiers: ["Shift"] });
    await ribbonTab(page, "Table");
    await page.getByRole("button", { name: "Chart", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Insert Chart" })).toBeVisible();
    await shot(page, "26-chart-editor");
  });

  test("27 scenario manager", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "Scenarios", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Scenario Manager" })).toBeVisible();
    await shot(page, "27-scenario-manager");
  });

  test("28 data validation editor", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Data");
    await page.getByRole("button", { name: "Validation", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Data Validation" })).toBeVisible();
    await shot(page, "28-data-validation-editor");
  });

  test("29 formula explainer dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await cell(page, 6, 2).click();
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "Formula Help", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Formula Explainer" })).toBeVisible();
    await expect(page.getByText(/SUM/).first()).toBeVisible();
    await shot(page, "29-formula-explainer");
  });

  test("30 function browser", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "Functions", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Insert Function" })).toBeVisible();
    await shot(page, "30-function-browser");
  });

  test("31 go to dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.keyboard.press("Control+g");
    await expect(page.getByRole("dialog", { name: "Go To Cell" })).toBeVisible();
    await shot(page, "31-go-to-dialog");
  });

  test("32 grouping panel", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Table");
    await page.getByRole("button", { name: "Grouping", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Row / Column Grouping" })).toBeVisible();
    await shot(page, "32-grouping-panel");
  });

  test("33 comment dialog (new comment)", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await contextAction(page, 1, 1, "Add Comment");
    await expect(page.getByRole("dialog", { name: /Cell Comment/ })).toBeVisible();
    await page.getByPlaceholder("Type a comment...").fill("Verify Q1 figures with regional lead");
    await shot(page, "33-comment-dialog");
  });

  test("34 comment thread panel", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByRole("button", { name: /Audit$/ }).click();
    await page.getByRole("button", { name: "Comments", exact: true }).first().click();
    await expect(page.getByRole("complementary", { name: "Comments" })).toBeVisible();
    await page.getByPlaceholder(/Start a thread/).fill("Confirm East region total before publishing");
    await shot(page, "34-comment-thread-panel");
  });

  test("35 macro manager", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Automate");
    await page.getByRole("button", { name: "Macros", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Macro Manager" })).toBeVisible();
    await shot(page, "35-macro-manager");
  });

  test("36 protect sheet dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByRole("button", { name: /Audit$/ }).click();
    await page.getByRole("button", { name: "Protect Sheet", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Protect Sheet" })).toBeVisible();
    await shot(page, "36-protect-sheet-dialog");
  });

  test("37 undo history panel", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByRole("button", { name: /Audit$/ }).click();
    await page.getByRole("button", { name: "Undo History", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Undo / Redo History" })).toBeVisible();
    await expect(page.getByText("No history yet.", { exact: false })).toHaveCount(0);
    await shot(page, "37-undo-history-panel");
  });

  test("38 print / page setup dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "File");
    await page.getByRole("button", { name: "Page Setup", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Print / Page Layout" })).toBeVisible();
    await shot(page, "38-print-dialog");
  });

  // 39: RecoveryDialog. Reached by seeding "fluxsheets-recovery" localStorage the same
  // way sheetStore's real autosave path (saveRecoveryState, sheetStore.ts) does, so the
  // app's own boot-time check (appStore.ts init()) shows the dialog — no dev-only flag.
  test("39 recovery dialog (unsaved draft found)", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("fluxsheets-recovery", JSON.stringify({
        json: JSON.stringify({ sheets: [] }),
        timestamp: Date.now(),
        fileName: "Q1-Forecast.fxs",
      }));
    });
    await page.goto("/?started");
    await expect(page.getByRole("dialog", { name: "Recover unsaved changes?" })).toBeVisible();
    await expect(page.getByText("Q1-Forecast.fxs")).toBeVisible();
    await shot(page, "39-recovery-dialog");
  });

  // 40: VersionHistoryDialog, reached via the real Audit > Versions button (Toolbar.tsx).
  test("40 version history dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByRole("button", { name: /Audit$/ }).click();
    await page.getByRole("button", { name: "Versions", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Version History" })).toBeVisible();
    await shot(page, "40-version-history-dialog");
  });

  // 41: PromptDialog (App.tsx), reached via the real "Hyperlink" cell context-menu action.
  test("41 prompt dialog (hyperlink)", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await contextAction(page, 1, 1, "Add Hyperlink...");
    await expect(page.getByRole("dialog", { name: "Hyperlink" })).toBeVisible();
    await shot(page, "41-prompt-dialog-hyperlink");
  });

  // 42: SensitivityTableDialog, reached via the real Formula > Sensitivity button.
  test("42 sensitivity table dialog", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "Sensitivity", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Sensitivity / Data Tables" })).toBeVisible();
    await shot(page, "42-sensitivity-table-dialog");
  });

  // 43: SparklineGenerator, reached via the real Table > Sparklines button.
  test("43 sparkline generator", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await ribbonTab(page, "Table");
    await page.getByRole("button", { name: "Sparklines", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Sparkline Generator" })).toBeVisible();
    await shot(page, "43-sparkline-generator");
  });

  // 44: CellStylePresets had no trigger and was removed in 0.3.0 (kept on tag parts-bin-0.2).

  // 45: SolverTool — no toolbar/menu/keyboard trigger exists in the app for this
  // surface (Gate.tsx explicitly documents it as having "no toolbar launcher");
  // NOT captured, honest gap only.

  // 46: Help, reached via the real Help (F1) toolbar button.
  test("46 help panel", async ({ page }) => {
    await gotoGrid(page);
    await page.getByTitle(/Help \(F1\)/).first().click();
    await expect(page.getByRole("dialog", { name: "FluxSheets Help" })).toBeVisible();
    await shot(page, "46-help-panel");
  });

  // 47: AIFormulaDialog, reached via Settings > "AI assistant" surface toggle
  // (off by default), then Formula > AI Formula.
  test("47 AI formula dialog (AI assistant surface enabled)", async ({ page }) => {
    await gotoGrid(page);
    await populateGrid(page);
    await page.getByTitle(/Settings/).first().click();
    await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();
    await page.getByRole("switch", { name: /AI assistant/ }).click();
    await page.keyboard.press("Escape");
    await ribbonTab(page, "Formula");
    await page.getByRole("button", { name: "AI Formula", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "AI Formula Generator" })).toBeVisible();
    await shot(page, "47-ai-formula-dialog");
  });
});
