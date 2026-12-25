import { describe, expect, it } from "vitest";
import { getSparklineExtrema, parseSparklinePayload } from "../../components/SheetGrid";
import { cancelSheetRename } from "../../components/SheetTabBar";

describe("gate 27 fixes", () => {
  it("iterates spark extrema without spreading a large array", () => {
    const values = Array.from({ length: 200_000 }, (_, i) => i - 100_000);
    expect(getSparklineExtrema(values)).toEqual([-100_000, 99_999]);
  });

  it("rejects malformed spark payloads and validates fields", () => {
    expect(parseSparklinePayload('{"values":"bad","type":"line","color":"red"}')).toBeNull();
    expect(parseSparklinePayload('{"values":[1,"bad",null],"type":"column","color":5}')).toEqual({ values: [1], type: "line", color: "#16a06d" });
    expect(parseSparklinePayload('{"values":[1,2],"type":"line","color":"red"}')).toEqual({ values: [1, 2], type: "line", color: "red" });
  });

  it("cancels rename without committing its draft", () => {
    expect(cancelSheetRename()).toBeNull();
  });
});
