import { test, expect } from "@playwright/test";
import { collectConsole } from "./fixtures/tauri-fs";

// =AI() demo template. Pure browser mode (no Tauri, no AI provider configured) — exactly the
// trial / first-run situation the sample workbook is built for. Opening it from the File menu
// must load the demo, resolve the =AI() cells to their PRE-COMPUTED sample results (no network),
// and show the honesty banner so canned output is never presented as a live model response.

test("File → Sample opens the demo workbook with cached =AI() results and an honest label", async ({ page }) => {
  const errors = collectConsole(page);

  // ?started skips the welcome hero and lands straight on the real toolbar + grid.
  await page.goto("/?started");
  await expect(page.locator('[role="grid"]')).toBeVisible();

  // Open the File command tab, then the additive "Sample" menu item.
  await page.getByRole("button", { name: "File", exact: true }).click();
  const sample = page.getByTestId("menu-open-sample");
  await expect(sample).toBeVisible();
  await sample.click();

  // The grid now shows the demo: title + honesty banner (canned results are labelled as such).
  await expect(page.getByText(/Sample Workbook/i).first()).toBeVisible();
  await expect(page.getByText(/pre-computed sample results/i)).toBeVisible();

  // The =AI() cells resolve to their cached sample answers — NOT stuck on #GETTING_DATA.
  await expect(page.getByText(/79% growth/i)).toBeVisible();
  // The grid is virtualized: only rows inside the viewport are in the DOM. The last AI-insight
  // row sits just below the initial viewport, so scroll down with the mouse wheel — exactly
  // what a user does — before asserting its cached result.
  await page.locator('[role="grid"]').hover();
  await page.mouse.wheel(0, 400);
  await expect(page.getByText(/would widen margins next quarter/i)).toBeVisible();
  await expect(page.locator('[role="gridcell"]', { hasText: "#GETTING_DATA" })).toHaveCount(0);

  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});
