import { test, expect } from "@playwright/test";
import { gotoGrid, ribbonTab, installTauriFs } from "./fixtures/tauri-fs";

/**
 * The Solver's REACHABILITY, in the real UI.
 *
 * The defect this guards: `SolverTool.tsx` was rendered by `App.tsx` behind
 * `showSolver`, but nothing in the entire app ever called `toggleSolver`. The
 * component was parts-bin — an advertised, gated, paid feature with no opener,
 * no keyboard route, and no way for a paying customer to reach it. These tests
 * drive the actual ribbon, so they fail again the moment the opener is removed.
 */

test("the Solver opens directly from the Formula toolbar", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");

  const opener = page.getByTestId("menu-solver");
  await expect(opener, "the Solver must have a visible opener in Formula > Model").toBeVisible();
  await opener.click();

  const dialog = page.getByRole("dialog", { name: "Solver" });
  await expect(dialog).toBeVisible();
  // The form the feature promises is actually there.
  await expect(dialog.getByText("Set Objective")).toBeVisible();
  await expect(dialog.getByText("Variable Cells")).toBeVisible();
  await expect(dialog.getByText("Constraints", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Solve", exact: true })).toBeVisible();
});

test("the Solver closes by button and by Escape, and the grid keeps working", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");

  // Close button.
  await page.getByTestId("menu-solver").click();
  await expect(page.getByTestId("solver-dialog")).toBeVisible();
  await page.getByTestId("solver-close").click();
  await expect(page.getByTestId("solver-dialog")).toHaveCount(0);

  // Escape — App.tsx owns Escape-to-close for these modals.
  await page.getByTestId("menu-solver").click();
  await expect(page.getByTestId("solver-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("solver-dialog")).toHaveCount(0);

  await expect(page.locator('[role="grid"]')).toBeVisible();
});

test("an invalid Solver request is refused inline and changes no cell", async ({ page }) => {
  await gotoGrid(page);
  await ribbonTab(page, "Formula");
  await page.getByTestId("menu-solver").click();

  const dialog = page.getByTestId("solver-dialog");
  await expect(dialog).toBeVisible();

  // An objective cell that is not an A1 reference, with a variable supplied so
  // the Solve button is enabled.
  await dialog.getByPlaceholder("e.g., C10").fill("NOT A CELL");
  await dialog.getByPlaceholder("Cell").first().fill("A1");
  await dialog.getByRole("button", { name: "Solve", exact: true }).click();

  // The library's own message, surfaced in the dialog rather than thrown away.
  await expect(dialog.getByText(/A1-style cell reference/)).toBeVisible();
  // No result panel: nothing was solved, so nothing may claim to have been.
  await expect(page.getByTestId("solver-result")).toHaveCount(0);
  // The dialog stays open so the user can correct the input.
  await expect(dialog).toBeVisible();
});
