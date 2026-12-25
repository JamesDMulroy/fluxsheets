import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { getCFStyle, getIconSet } from "../conditionalFormat";

function sheetWithIconSetRule(): any {
  const cells = new Map<string, any>();
  for (let r = 0; r < 3; r++) {
    cells.set(`${r},0`, { value: (r + 1) * 10, computedValue: (r + 1) * 10 });
  }
  return {
    cells,
    conditionalFormats: [
      {
        id: "i1",
        range: { start: { row: 0, col: 0 }, end: { row: 2, col: 0 } },
        type: "iconSet",
        priority: 0,
        enabled: true,
        iconSet: { icons: ["a", "b", "c"], thresholds: [33, 67] },
      },
    ],
  };
}

describe("FSD4 icon set removal", () => {
  it("a stored iconSet rule gives no style and does not throw", () => {
    const sheet = sheetWithIconSetRule();
    for (let r = 0; r < 3; r++) {
      expect(() => getCFStyle(sheet, r, 0)).not.toThrow();
      expect(getCFStyle(sheet, r, 0)).toBeNull();
    }
  });

  it("a stored iconSet rule draws no icon", () => {
    const sheet = sheetWithIconSetRule();
    for (let r = 0; r < 3; r++) {
      expect(() => getIconSet(sheet, r, 0)).not.toThrow();
      expect(getIconSet(sheet, r, 0)).toBeNull();
    }
  });

  it("the editor no longer offers Icon Set", () => {
    const src = readFileSync(
      resolve(__dirname, "../../components/ConditionalFormatEditor.tsx"),
      "utf8",
    );
    expect(src).not.toContain("Icon Set");
    expect(src).not.toContain('type: "iconSet"');
  });
});
