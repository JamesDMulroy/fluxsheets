import { describe, expect, it } from "vitest";
import { parseOptionalLabelRange } from "../../components/ChartEditor";
import { comboScaleBounds, treemapFractions } from "../../components/ChartOverlay";

describe("ChartEditor gate 16 fixes", () => {
  it("rejects an invalid nonempty label range", () => {
    expect(parseOptionalLabelRange("not-a-range")).toEqual({ ok: false });
  });

  it("scales combo series across their actual minimum and maximum", () => {
    expect(comboScaleBounds([-10, 10])).toEqual({ min: -10, max: 10 });
  });

  it("skips zero-area treemap entries after the last positive value", () => {
    expect(treemapFractions([5, 0])).toEqual([1, 0]);
  });
});
