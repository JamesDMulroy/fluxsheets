import { describe, expect, it, vi } from "vitest";
import { reportTitleBarError } from "../../components/TitleBar";
import { getSpreadsheetColumnLabel } from "../../components/Toolbar";

describe("TitleBar gate 30", () => {
  it("reports native handler failures through visible error handling", () => {
    const error = vi.fn();
    reportTitleBarError(error, new Error("native failure"));
    expect(error).toHaveBeenCalledWith("Window control failed: native failure");
  });

  it("derives full spreadsheet column labels beyond Z", () => {
    expect(getSpreadsheetColumnLabel(25)).toBe("Z");
    expect(getSpreadsheetColumnLabel(26)).toBe("AA");
    expect(getSpreadsheetColumnLabel(701)).toBe("ZZ");
    expect(getSpreadsheetColumnLabel(702)).toBe("AAA");
  });
});
