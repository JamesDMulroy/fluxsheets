import { test, expect } from "@playwright/test";
import { collectConsole, enterCell, readCell, gotoGrid, ribbonTab } from "./fixtures/tauri-fs";

// Named ranges: define one through the real Data-tab dialog, then consume it in a
// formula. A named range that the engine cannot resolve back is worthless, so the
// round-trip (define -> reference -> compute) is the assertion.

test("a defined named range resolves inside a formula", async ({ page }) => {
  const errors = collectConsole(page);
  await gotoGrid(page);
  await enterCell(page, 1, 1, "1");
  await enterCell(page, 2, 1, "2");
  await enterCell(page, 3, 1, "3");

  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Named Ranges", exact: true }).first().click();
  // The dialog's search box is unique to the open modal (the ribbon also carries a
  // "Named Ranges" label, so key off the placeholder instead).
  await expect(page.getByPlaceholder("Search named ranges...")).toBeVisible();

  await page.getByRole("button", { name: "+ New", exact: true }).click();
  await page.getByPlaceholder("e.g. Sales").fill("Totals");
  await page.getByPlaceholder("e.g. A1:D10").fill("A1:A3");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // The add form returns to list mode once the range is committed to the store.
  await expect(page.getByPlaceholder("e.g. Sales")).toHaveCount(0);

  // Close the dialog and consume the range in a formula — the round-trip
  // (define -> reference -> compute) is the real assertion.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  await enterCell(page, 1, 3, "=SUM(Totals)");
  expect(await readCell(page, 1, 3)).toBe("6");
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});
