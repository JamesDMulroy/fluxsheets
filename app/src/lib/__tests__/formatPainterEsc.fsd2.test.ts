import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { escapeActions } from "../../components/SheetGrid";

describe("FSD2 Escape cancels the Format Painter", () => {
  it("painter active cancels the painter", () => {
    expect(escapeActions({ formatPainterActive: true, isEditing: false })).toEqual(["cancelFormatPainter"]);
  });
  it("editing cancels the edit", () => {
    expect(escapeActions({ formatPainterActive: false, isEditing: true })).toEqual(["cancelEdit"]);
  });
  it("both does both", () => {
    const actions = escapeActions({ formatPainterActive: true, isEditing: true });
    expect(actions).toContain("cancelFormatPainter");
    expect(actions).toContain("cancelEdit");
    expect(actions).toHaveLength(2);
  });
  it("neither does nothing", () => {
    expect(escapeActions({ formatPainterActive: false, isEditing: false })).toEqual([]);
  });
  it("the Escape branch in SheetGrid.tsx uses the helper", () => {
    const src = readFileSync(resolve(__dirname, "../../components/SheetGrid.tsx"), "utf8");
    const line = src.split("\n").find(l => l.includes('e.key === "Escape"')) ?? "";
    expect(line).toContain("escapeActions(");
    expect(line).toContain("cancelFormatPainter");
  });
});
