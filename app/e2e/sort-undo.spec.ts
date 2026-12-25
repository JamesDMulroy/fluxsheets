import { test, expect } from "@playwright/test";
import { collectConsole, enterCell, readCell, cell, gotoGrid, contextAction } from "./fixtures/tauri-fs";

// Structural mutations (sort, delete row) must be single-step undoable — the exact
// regression captured in qc-playwright BUG#4 / BUG#5. Driven through the real
// context menu and the real Ctrl+Z history stack.

test.beforeEach(async ({ page }) => {
  await gotoGrid(page);
});

test("Sort A-Z reorders the selection and Ctrl+Z restores the original order", async ({ page }) => {
  const errors = collectConsole(page);
  await enterCell(page, 1, 1, "3");
  await enterCell(page, 2, 1, "1");
  await enterCell(page, 3, 1, "2");

  await cell(page, 1, 1).click();
  await cell(page, 3, 1).click({ modifiers: ["Shift"] });
  await page.waitForTimeout(120);
  await contextAction(page, 1, 1, "Sort A-Z");

  expect([await readCell(page, 1, 1), await readCell(page, 2, 1), await readCell(page, 3, 1)].join(",")).toBe("1,2,3");

  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  expect([await readCell(page, 1, 1), await readCell(page, 2, 1), await readCell(page, 3, 1)].join(",")).toBe("3,1,2");
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("Delete Row removes a row and Ctrl+Z brings it back", async ({ page }) => {
  await enterCell(page, 1, 1, "a");
  await enterCell(page, 2, 1, "b");
  await enterCell(page, 3, 1, "c");

  await contextAction(page, 2, 1, "Delete Row");
  expect([await readCell(page, 1, 1), await readCell(page, 2, 1), await readCell(page, 3, 1)].join(",")).toBe("a,c,");

  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  expect([await readCell(page, 1, 1), await readCell(page, 2, 1), await readCell(page, 3, 1)].join(",")).toBe("a,b,c");
});
