import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/fileAccess", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/fileAccess")>()),
  pickOpenFile: vi.fn(),
  readTextFile: vi.fn(),
}));

import { pickOpenFile, readTextFile } from "../lib/fileAccess";
import { useAppStore } from "./appStore";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";

// DCSV1c: both CSV entry points (Import CSV, and Open on a .csv) give date cells their number format.
const CSV = "when,qty\n1/2/2024,42\n12:30,7\n";

function styleOf(key: string) {
  const s = useSheetStore.getState();
  const sheet = s.sheets.find(sh => sh.id === s.activeSheetId)!;
  const cell = sheet.cells.get(key);
  return cell?.styleIndex != null ? s.styles[cell.styleIndex]?.numberFormat : undefined;
}

beforeEach(() => {
  const sheet = createSheet(generateSheetId(), "Sheet 1");
  useSheetStore.setState({ sheets: [sheet], activeSheetId: sheet.id, styles: [{ bold: true }] });
  vi.mocked(pickOpenFile).mockResolvedValue("C:/data/people.csv");
  vi.mocked(readTextFile).mockResolvedValue(CSV);
});

describe("CSV dates keep their format", () => {
  it("Import CSV appends a sheet whose dates are formatted", async () => {
    await useAppStore.getState().importCSV();
    expect(useSheetStore.getState().sheets.length).toBe(2);
    expect(styleOf("1,0")).toBe("m/d/yyyy");
    expect(styleOf("2,0")).toBe("h:mm");
    expect(styleOf("1,1")).toBeUndefined();
    expect(useSheetStore.getState().styles[0]).toEqual({ bold: true });
  });

  it("Open on a .csv loads a sheet whose dates are formatted", async () => {
    await useAppStore.getState().openFile();
    expect(useSheetStore.getState().sheets.length).toBe(1);
    expect(styleOf("1,0")).toBe("m/d/yyyy");
    expect(styleOf("2,0")).toBe("h:mm");
    expect(styleOf("0,0")).toBeUndefined();
  });
});
