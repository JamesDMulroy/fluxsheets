import { describe, expect, it, vi } from "vitest";

let approved = false;
vi.mock("../../lib/safeTauri", async (orig) => ({
  ...(await orig<typeof import("../../lib/safeTauri")>()),
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "read_confined_spreadsheet_file") {
      if (!approved) throw new Error("linked workbook not opened");
      return JSON.stringify({ version: 1, sheets: [{ name: "Sheet1", cells: { "0,0": { value: 42 } } }] });
    }
    if (cmd === "fs_pick_open_file") { approved = true; return "C:/Books/other.fxs"; }
    return null;
  }),
}));

import { allowLinkedWorkbook, linkedWorkbookNotice, LINKED_WORKBOOK_ERROR } from "../sheetStore";
import { useAppStore } from "../appStore";
import { fileNoticeActionLabel } from "../../components/FileNoticeBar";
import { getImportRange } from "../../lib/asyncCellEngine";
import { markWorkbookTrusted } from "../../lib/externalContentTrust";

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("linked workbooks are strict", () => {
  it("not approved: the cell shows #LINK! and a notice offers Allow this workbook", async () => {
    useAppStore.setState({ filePath: "C:/Books/main.fxs", fileNotice: null });
    markWorkbookTrusted(); // IMPORTRANGE is gated for untrusted workbooks; this test is about approval
    getImportRange("other.fxs", "A1");
    await settle(); await settle();
    expect(getImportRange("other.fxs", "A1")).toBe(LINKED_WORKBOOK_ERROR);
    expect(useAppStore.getState().fileNotice).toEqual({ message: linkedWorkbookNotice("other.fxs"), action: "allow-workbook" });
    expect(fileNoticeActionLabel("allow-workbook")).toBe("Allow this workbook…");
  });

  it("once allowed, the link loads", async () => {
    expect(await allowLinkedWorkbook()).toBe(true);
    getImportRange("other.fxs", "A1");
    await settle(); await settle();
    expect(getImportRange("other.fxs", "A1")).not.toBe(LINKED_WORKBOOK_ERROR);
  });
});
