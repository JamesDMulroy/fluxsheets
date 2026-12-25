import { test, expect } from "@playwright/test";
import { collectConsole, enterCell, readCell, gotoGrid } from "./fixtures/tauri-fs";

// Core formula engine, exercised through the real grid (formulaEngine.ts owned by
// another agent — these are read-only behavioral assertions, no engine edits).

test.beforeEach(async ({ page }) => {
  await gotoGrid(page);
});

test("=A1+A2 computes the sum", async ({ page }) => {
  await enterCell(page, 1, 1, "10");
  await enterCell(page, 2, 1, "20");
  await enterCell(page, 3, 1, "=A1+A2");
  expect(await readCell(page, 3, 1)).toBe("30");
});

test("SUM over a range aggregates every cell", async ({ page }) => {
  await enterCell(page, 1, 1, "1");
  await enterCell(page, 2, 1, "2");
  await enterCell(page, 3, 1, "3");
  await enterCell(page, 4, 1, "4");
  await enterCell(page, 5, 1, "=SUM(A1:A4)");
  expect(await readCell(page, 5, 1)).toBe("10");
});

test("arithmetic precedence is respected", async ({ page }) => {
  await enterCell(page, 1, 1, "=2+3*4");
  expect(await readCell(page, 1, 1)).toBe("14");
});

test("dependent cells recompute when an input changes", async ({ page }) => {
  await enterCell(page, 1, 1, "5");
  await enterCell(page, 2, 1, "=A1*2");
  expect(await readCell(page, 2, 1)).toBe("10");
  // Overwrite the input; the dependent must follow.
  await enterCell(page, 1, 1, "50");
  expect(await readCell(page, 2, 1)).toBe("100");
});

test("string concatenation with & joins operands", async ({ page }) => {
  await enterCell(page, 1, 1, "foo");
  await enterCell(page, 2, 1, "bar");
  await enterCell(page, 3, 1, '=A1&A2');
  expect(await readCell(page, 3, 1)).toBe("foobar");
});

test("division by zero surfaces #DIV/0! (honest error, not a crash)", async ({ page }) => {
  const errors = collectConsole(page);
  await enterCell(page, 1, 1, "=1/0");
  expect(await readCell(page, 1, 1)).toContain("#DIV/0!");
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("IF branches on a condition", async ({ page }) => {
  await enterCell(page, 1, 1, "7");
  await enterCell(page, 2, 1, '=IF(A1>5,"big","small")');
  expect(await readCell(page, 2, 1)).toBe("big");
});
