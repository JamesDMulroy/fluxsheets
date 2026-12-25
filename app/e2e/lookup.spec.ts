import { test, expect } from "@playwright/test";
import { enterCell, readCell, gotoGrid } from "./fixtures/tauri-fs";

// Lookup-family correctness (VLOOKUP / HLOOKUP / XLOOKUP / INDEX-MATCH). These were a
// flagged parity item ("MATCH/VLOOKUP/HLOOKUP/LOOKUP Excel semantics").

test.beforeEach(async ({ page }) => {
  await gotoGrid(page);
  // Seed a small lookup table in C1:D3  (key -> value)
  await enterCell(page, 1, 3, "apple");
  await enterCell(page, 1, 4, "5");
  await enterCell(page, 2, 3, "pear");
  await enterCell(page, 2, 4, "9");
  await enterCell(page, 3, 3, "plum");
  await enterCell(page, 3, 4, "12");
});

test("VLOOKUP exact match returns the paired value", async ({ page }) => {
  await enterCell(page, 1, 1, '=VLOOKUP("pear",C1:D3,2,FALSE)');
  expect(await readCell(page, 1, 1)).toBe("9");
});

test("VLOOKUP of a missing key returns #N/A", async ({ page }) => {
  await enterCell(page, 1, 1, '=VLOOKUP("kiwi",C1:D3,2,FALSE)');
  expect(await readCell(page, 1, 1)).toContain("#N/A");
});

test("XLOOKUP returns the matched value", async ({ page }) => {
  await enterCell(page, 1, 1, '=XLOOKUP("plum",C1:C3,D1:D3)');
  expect(await readCell(page, 1, 1)).toBe("12");
});

test("HLOOKUP looks up across a horizontal band", async ({ page }) => {
  // Header row 5: A5..C5 keys; value row 6.
  await enterCell(page, 5, 1, "q1");
  await enterCell(page, 5, 2, "q2");
  await enterCell(page, 5, 3, "q3");
  await enterCell(page, 6, 1, "100");
  await enterCell(page, 6, 2, "200");
  await enterCell(page, 6, 3, "300");
  await enterCell(page, 8, 1, '=HLOOKUP("q2",A5:C6,2,FALSE)');
  expect(await readCell(page, 8, 1)).toBe("200");
});

test("INDEX + MATCH composes into a lookup", async ({ page }) => {
  await enterCell(page, 1, 1, '=INDEX(D1:D3,MATCH("apple",C1:C3,0))');
  expect(await readCell(page, 1, 1)).toBe("5");
});
