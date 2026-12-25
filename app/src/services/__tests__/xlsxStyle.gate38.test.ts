import { describe, expect, it } from "vitest";
import { buildXlsxStyle, xlsxCellStyleToOurs } from "../xlsxStyle";
import { recoveryIsNewerThanWorkbook } from "../../store/appStore";

describe("G38 regressions", () => {
  it("round trips border ARGB using its six-digit RGB color", () => {
    const style = xlsxCellStyleToOurs({ border: { top: { style: "thin", color: { rgb: "FF12AB34" } } } });
    expect(style?.borderTop?.color).toBe("#12AB34");
    expect(buildXlsxStyle(style!).border?.top?.color?.rgb).toBe("12AB34");
  });

  it("shows recovery only when its timestamp is newer than the saved workbook", () => {
    expect(recoveryIsNewerThanWorkbook(20, 10)).toBe(true);
    expect(recoveryIsNewerThanWorkbook(10, 10)).toBe(false);
    expect(recoveryIsNewerThanWorkbook(10, undefined)).toBe(true);
  });
});
