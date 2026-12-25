import { test, expect } from "@playwright/test";
import { collectConsole, enterCell, readCell, gotoGrid } from "./fixtures/tauri-fs";

// Find & Replace, driven through the real quick-access launcher and the live
// SheetGrid. Mirrors qc-playwright BUG#3: the grid must repaint immediately after
// Replace All (no stale cells), and Enter-to-find must navigate matches.

async function openFindReplace(page: import("@playwright/test").Page) {
  await page.getByTitle(/Find & Replace/).first().click();
  await expect(page.getByPlaceholder("Find...")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await gotoGrid(page);
});

test("Replace All rewrites every match and repaints the grid immediately", async ({ page }) => {
  const errors = collectConsole(page);
  await enterCell(page, 1, 1, "apple");
  await enterCell(page, 2, 1, "apple");
  await enterCell(page, 3, 1, "banana");

  await openFindReplace(page);
  await page.getByPlaceholder("Find...").click();
  await page.keyboard.type("apple", { delay: 20 });
  await page.getByPlaceholder("Replace with...").click();
  await page.keyboard.type("cherry", { delay: 20 });
  await page.getByTitle("Replace All").click();
  await page.waitForTimeout(400);

  expect(await readCell(page, 1, 1)).toBe("cherry");
  expect(await readCell(page, 2, 1)).toBe("cherry");
  expect(await readCell(page, 3, 1)).toBe("banana");
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("the match counter reflects how many cells matched", async ({ page }) => {
  await enterCell(page, 1, 1, "widget");
  await enterCell(page, 2, 1, "widget");
  await enterCell(page, 3, 1, "gadget");

  await openFindReplace(page);
  await page.getByPlaceholder("Find...").click();
  await page.keyboard.type("widget", { delay: 20 });
  await page.waitForTimeout(300);
  await expect(page.getByText(/of 2 matches/)).toBeVisible();
});

test("an unmatched query shows an honest 'No matches' state", async ({ page }) => {
  await enterCell(page, 1, 1, "alpha");
  await openFindReplace(page);
  await page.getByPlaceholder("Find...").click();
  await page.keyboard.type("zzzznope", { delay: 20 });
  await page.waitForTimeout(300);
  await expect(page.getByText("No matches")).toBeVisible();
});
