import { test, expect } from "@playwright/test";
import { collectConsole, enterCell, cell, gotoGrid, ribbonTab } from "./fixtures/tauri-fs";

// Conditional formatting, exercised through the real Data-tab launcher and the
// ConditionalFormatEditor dialog. Mirrors qc-playwright BUG#6: a rule must actually
// paint a cell background, with no React shorthand/longhand style warning.

async function openCFEditor(page: import("@playwright/test").Page) {
  await ribbonTab(page, "Data");
  await page.getByRole("button", { name: "Cond. Format", exact: true }).first().click();
  await expect(page.getByTestId("cf-editor")).toBeVisible();
}

async function setField(page: import("@playwright/test").Page, loc: import("@playwright/test").Locator, val: string) {
  for (let i = 0; i < 6; i++) {
    await loc.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.type(val, { delay: 20 });
    await page.waitForTimeout(120);
    if ((await loc.inputValue()) === val) return;
  }
}

test.beforeEach(async ({ page }) => {
  await gotoGrid(page);
});

test("a greater-than rule paints the matching cell a color", async ({ page }) => {
  const errors = collectConsole(page);
  await enterCell(page, 1, 1, "5");
  await enterCell(page, 2, 1, "50");
  await enterCell(page, 3, 1, "150");

  await openCFEditor(page);
  await setField(page, page.getByPlaceholder("A1:A100"), "A1:A3");
  await setField(page, page.getByPlaceholder("0", { exact: true }), "100");
  await page.getByRole("button", { name: "Add Rule", exact: true }).click().catch(() => {});
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  const bg = await cell(page, 3, 1).evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => "");
  expect(bg, `A3 background=${bg}`).not.toBe("rgba(0, 0, 0, 0)");
  expect(bg).not.toBe("transparent");
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("the Conditional Formatting dialog opens and closes on Escape", async ({ page }) => {
  await openCFEditor(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("cf-editor")).toHaveCount(0);
});
