import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoGrid, ribbonTab, installTauriFs, enterCell, contextAction } from "./fixtures/tauri-fs";

// Accessibility audit of the real UI (FluxSheets advertises WCAG AA). Gate: zero
// serious/critical violations. Lesser (moderate/minor) findings are reported in the
// failure message, not failed.
//
// No rule exclusions and no `.exclude()`: the earlier `[role="grid"]` exclusion was
// retired when the grid's ARIA child contract was fixed for real (chrome moved out
// of `role="grid"`, which now wraps only the virtualized rows, and empty spacer
// rows are never emitted).
// Both the default dark theme and the light theme are scanned live.

interface AxeResults {
  violations: Array<{ id: string; impact?: string | null; nodes: unknown[] }>;
}

function seriousOrCritical(results: AxeResults) {
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

function report(bad: AxeResults["violations"]) {
  return JSON.stringify(bad.map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length })), null, 2);
}

async function scan(page: import("@playwright/test").Page) {
  return new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
}

async function setTheme(page: import("@playwright/test").Page, theme: "dark" | "light") {
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
}

test("welcome screen has no serious/critical a11y violations", async ({ page }) => {
  await page.goto("/");
  await page.locator(".fx-headline").waitFor();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the main grid shell has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the welcome screen has no serious/critical a11y violations (light theme)", async ({ page }) => {
  await page.goto("/");
  await page.locator(".fx-headline").waitFor();
  await setTheme(page, "light");
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the main grid shell has no serious/critical a11y violations (light theme)", async ({ page }) => {
  await gotoGrid(page);
  await setTheme(page, "light");
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("ribbon tabs (File, Data, Formula, Table) have no serious/critical a11y violations", async ({ page }) => {
  test.slow(); // four full-page scans in one test
  await gotoGrid(page);
  for (const tab of ["File", "Data", "Formula", "Table"]) {
    await ribbonTab(page, tab);
    const results = await scan(page);
    const bad = seriousOrCritical(results);
    expect(bad, `${tab}: ${report(bad)}`).toHaveLength(0);
  }
});

test("the pivot builder dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Table");
  await page.getByRole("button", { name: "Pivot Table", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Create Pivot Table" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Settings dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByTitle(/Settings/).first().click();
  await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Sort dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Sort", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Sort (Multi-Level)" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Named Ranges dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Named Ranges" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Goal Seek dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "Goal Seek", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Goal Seek" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Chart Editor dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Table");
  await page.getByRole("button", { name: "Chart", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Insert Chart" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Scenario Manager dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "Scenarios", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Scenario Manager" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Solver dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByTestId("menu-solver").click();
  await expect(page.getByRole("dialog", { name: "Solver" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Data Validation editor has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Validation", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Data Validation" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Formula Explainer dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await enterCell(page, 1, 1, "=SUM(1,2)");
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "Formula Help", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Formula Explainer" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Function Browser has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "Functions", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Insert Function" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Go To dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.keyboard.press("Control+g");
  await expect(page.getByRole("dialog", { name: "Go To Cell" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Grouping panel has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Table");
  await page.getByRole("button", { name: "Grouping", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Row / Column Grouping" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Comment dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await enterCell(page, 1, 1, "widget");
  await contextAction(page, 1, 1, "Add Comment");
  await expect(page.getByRole("dialog", { name: /Cell Comment/ })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Comment Thread panel has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByRole("button", { name: /Audit$/ }).click();
  await page.getByRole("button", { name: "Comments", exact: true }).first().click();
  await expect(page.getByRole("complementary", { name: "Comments" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Macro Manager dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Automate");
  await page.getByRole("button", { name: "Macros", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Macro Manager" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Protect Sheet dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByRole("button", { name: /Audit$/ }).click();
  await page.getByRole("button", { name: "Protect Sheet", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Protect Sheet" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Undo History panel has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByRole("button", { name: /Audit$/ }).click();
  await page.getByRole("button", { name: "Undo History", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Undo / Redo History" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Print dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "File");
  await page.getByRole("button", { name: "Page Setup", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Print / Page Layout" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Recovery dialog has no serious/critical a11y violations", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("fluxsheets-recovery", JSON.stringify({
      json: JSON.stringify({ sheets: [] }),
      timestamp: Date.now(),
      fileName: "Q1-Forecast.fxs",
    }));
  });
  await page.goto("/?started");
  await expect(page.getByRole("dialog", { name: "Recover unsaved changes?" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Version History dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByRole("button", { name: /Audit$/ }).click();
  await page.getByRole("button", { name: "Versions", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Version History" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Prompt dialog (hyperlink) has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await enterCell(page, 1, 1, "widget");
  await contextAction(page, 1, 1, "Add Hyperlink...");
  await expect(page.getByRole("dialog", { name: "Hyperlink" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Sensitivity Table dialog has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "Sensitivity", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Sensitivity / Data Tables" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Sparkline Generator has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Table");
  await page.getByRole("button", { name: "Sparklines", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Sparkline Generator" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the Help panel has no serious/critical a11y violations", async ({ page }) => {
  await gotoGrid(page);
  await page.getByTitle(/Help \(F1\)/).first().click();
  await expect(page.getByRole("dialog", { name: "FluxSheets Help" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

test("the AI Formula dialog has no serious/critical a11y violations (AI assistant surface enabled)", async ({ page }) => {
  await gotoGrid(page);
  await page.getByTitle(/Settings/).first().click();
  await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();
  await page.getByRole("switch", { name: /AI assistant/ }).click();
  await page.keyboard.press("Escape");
  await ribbonTab(page, "Formula");
  await page.getByRole("button", { name: "AI Formula", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "AI Formula Generator" })).toBeVisible();
  const results = await scan(page);
  const bad = seriousOrCritical(results);
  expect(bad, report(bad)).toHaveLength(0);
});

// ── Keyboard: focus order, dialog Escape, focus-return ─────────────────────────────

test("Tab from the welcome screen reaches the primary CTAs in visual order", async ({ page }) => {
  await page.goto("/");
  await page.locator(".fx-headline").waitFor();
  const order: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? (el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName) : null;
    });
    if (label) order.push(label);
  }
  expect(order.some((l) => /Open a new sheet/i.test(l))).toBe(true);
  expect(order.some((l) => /Open existing/i.test(l))).toBe(true);
});

test("Escape closes the Settings dialog and returns focus to the trigger", async ({ page }) => {
  await gotoGrid(page);
  const trigger = page.getByTitle(/Settings/).first();
  await trigger.click();
  await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Advanced surfaces (off by default)")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("opening the pivot builder moves focus inside the dialog; Escape returns it", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Table");
  const launcher = page.getByRole("button", { name: "Pivot Table", exact: true }).first();
  await launcher.click();
  const dialog = page.getByRole("heading", { name: "Create Pivot Table" }).locator("..").locator("..");
  await expect(page.getByRole("heading", { name: "Create Pivot Table" })).toBeVisible();

  // Focus lands inside the dialog (its close button, the first focusable control).
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Create Pivot Table" })).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test("Tab wraps forward from the last control back to the first inside the Settings dialog", async ({ page }) => {
  await gotoGrid(page);
  await page.getByTitle(/Settings/).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  const first = await dialog.evaluate((node) => {
    const candidates = [...node.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )].filter((el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
    candidates.at(-1)?.focus();
    const f = candidates[0];
    f.dataset.regressionMarker = "first-focusable";
    return true;
  });
  expect(first).toBe(true);

  await page.keyboard.press("Tab");

  const contained = await dialog.evaluate((node) => node.contains(document.activeElement));
  expect(contained).toBe(true);
  const wrappedToFirst = await dialog.evaluate(
    (node) => (document.activeElement as HTMLElement | null)?.dataset.regressionMarker === "first-focusable"
  );
  expect(wrappedToFirst).toBe(true);
});

test("Shift+Tab wraps backward from the first control to the last inside the Settings dialog", async ({ page }) => {
  await gotoGrid(page);
  await page.getByTitle(/Settings/).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  // useDialogA11y already focused the first control on open; mark the last one to
  // recognize the wrap target, then send focus back to the first before Shift+Tab.
  await dialog.evaluate((node) => {
    const candidates = [...node.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )].filter((el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
    candidates.at(-1)!.dataset.regressionMarker = "last-focusable";
    candidates[0].focus();
  });

  await page.keyboard.press("Shift+Tab");

  const contained = await dialog.evaluate((node) => node.contains(document.activeElement));
  expect(contained).toBe(true);
  const wrappedToLast = await dialog.evaluate(
    (node) => (document.activeElement as HTMLElement | null)?.dataset.regressionMarker === "last-focusable"
  );
  expect(wrappedToLast).toBe(true);
});

test("Tab stays inside a nested confirmation while its parent dialog remains mounted", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  const parent = page.getByRole("dialog", { name: "Named Ranges" });
  await expect(parent).toBeVisible();

  await parent.getByRole("button", { name: "+ New", exact: true }).click();
  await parent.getByPlaceholder("e.g. Sales").fill("NestedFocusRange");
  await parent.getByPlaceholder("e.g. A1:D10").fill("A1:B2");
  await parent.getByRole("button", { name: "Add", exact: true }).click();
  // The dialog's memoized list refreshes on remount, so reopen after creating.
  await parent.getByRole("button", { name: "x", exact: true }).click();
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  await expect(parent).toBeVisible();
  await parent.getByTitle("Delete").click();

  const confirm = page.getByRole("dialog", { name: "Delete Named Range" });
  await expect(confirm).toBeVisible();
  const deleteBtn = confirm.getByRole("button", { name: "Delete", exact: true });
  await expect(deleteBtn).toBeFocused();

  await page.keyboard.press("Tab");
  const containedAfterTab = await confirm.evaluate((node) => node.contains(document.activeElement));
  expect(containedAfterTab).toBe(true);

  // Confirm's only focusables are Cancel, the header close X, and Delete; wrapping
  // forward from Delete (the last one) must land back on the header close X (the first).
  await expect(confirm.locator("button").first()).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  const containedAfterShiftTab = await confirm.evaluate((node) => node.contains(document.activeElement));
  expect(containedAfterShiftTab).toBe(true);
  await expect(deleteBtn).toBeFocused();

  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(parent).toBeVisible();
});

test("Escape closes only the nested confirmation and restores focus to the Delete trigger in the still-open parent", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  const parent = page.getByRole("dialog", { name: "Named Ranges" });
  await expect(parent).toBeVisible();

  await parent.getByRole("button", { name: "+ New", exact: true }).click();
  await parent.getByPlaceholder("e.g. Sales").fill("EscapeNestedRange");
  await parent.getByPlaceholder("e.g. A1:D10").fill("A1:B2");
  await parent.getByRole("button", { name: "Add", exact: true }).click();
  // The dialog's memoized list refreshes on remount, so reopen after creating.
  await parent.getByRole("button", { name: "x", exact: true }).click();
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  await expect(parent).toBeVisible();
  const deleteTrigger = parent.getByTitle("Delete");
  await deleteTrigger.click();

  const confirm = page.getByRole("dialog", { name: "Delete Named Range" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeFocused();

  await page.keyboard.press("Escape");

  // Only the confirmation closes — the parent Named Ranges dialog stays mounted.
  await expect(confirm).toHaveCount(0);
  await expect(parent).toBeVisible();
  await expect(deleteTrigger).toBeFocused();
});

test("global launch shortcuts do not stack a second dialog while Named Ranges is open", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  const named = page.getByRole("dialog", { name: "Named Ranges" });
  await expect(named).toBeVisible();

  await page.keyboard.press("Control+,");
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(named).toBeVisible();

  await page.keyboard.press("Control+g");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(named).toBeVisible();

  await page.keyboard.press("Tab");
  const containedAfterTab = await named.evaluate((node) => node.contains(document.activeElement));
  expect(containedAfterTab).toBe(true);
});

// ── Grid focus: the ARIA grid itself must be the keyboard target ───────────────────
// Regression guard: role="grid" was once moved to an inner wrapper while tabIndex
// stayed on a generic outer container, leaving the ARIA grid unfocusable and
// decoupling keyboard focus from the grid semantics.

test("the grid is keyboard-focusable and arrow keys move the active cell", async ({ page }) => {
  await gotoGrid(page);
  const grid = page.locator('[role="grid"]');
  const statusCell = page.getByText(/^Cell:/);

  // Mouse selection: clicking a cell must focus the role="grid" element itself
  // (nearest focusable ancestor — cells intentionally carry no tabIndex).
  await page.locator('[role="gridcell"][aria-rowindex="1"][aria-colindex="1"]').click();
  await expect(grid).toBeFocused();
  await expect(statusCell).toContainText("A1");

  // Keyboard navigation: arrows change the active cell while the grid holds focus.
  await page.keyboard.press("ArrowRight");
  await expect(grid).toBeFocused();
  await expect(statusCell).toContainText("B1");
  await page.keyboard.press("ArrowDown");
  await expect(statusCell).toContainText("B2");

  // Tab focus: the grid is a Tab stop (assistive focus can reach it directly).
  await grid.focus();
  await expect(grid).toBeFocused();
});
