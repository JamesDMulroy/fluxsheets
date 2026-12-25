import { it, expect } from "vitest";
import { clampAxisLabelFontSize, clampAxisLabelRotation } from "../../components/ChartPanel";
import { columnLabel, saveComment } from "../../components/CommentDialog";

it("clamps persisted axis font size to 8–18", () => {
  expect(clampAxisLabelFontSize(30)).toBe(18);
  expect(clampAxisLabelFontSize(4)).toBe(8);
});

it("clamps persisted axis rotation to −90–90", () => {
  expect(clampAxisLabelRotation(120)).toBe(90);
  expect(clampAxisLabelRotation(-120)).toBe(-90);
});

it("does not delete when saving a blank comment", () => {
  let saved = false;
  saveComment("  \n", () => { saved = true; });
  expect(saved).toBe(false);
});

it("converts column indexes past Z without losing preceding letters", () => {
  expect(columnLabel(26)).toBe("AA");
  expect(columnLabel(701)).toBe("ZZ");
  expect(columnLabel(702)).toBe("AAA");
});
