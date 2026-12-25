import { beforeEach, describe, expect, it, vi } from "vitest";
import { serializeToFxs } from "../lib/fileTypes";

const calls: Array<{ cmd: string; args: any }> = [];
let backupReject = false;
const path = "C:/Old/book.fxs";
const legacyJson = JSON.stringify(serializeToFxs([{ id: "s1", name: "Sheet 1", cells: new Map([["A1", { value: 253402300800000, styleIndex: 0 }]]), charts: [], conditionalFormats: [], namedRanges: [], columns: new Map(), rows: new Map() } as any], [{ numberFormat: "yyyy-mm-dd" }], 0));
const cleanJson = JSON.stringify(serializeToFxs([{ id: "s1", name: "Sheet 1", cells: new Map(), charts: [], conditionalFormats: [], namedRanges: [], columns: new Map(), rows: new Map() } as any], [], 0));

vi.mock("../lib/safeTauri", () => ({
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string, args: any) => {
    calls.push({ cmd, args });
    if (cmd === "fs_pick_open_file") return path;
    if (cmd === "read_text_spreadsheet_file") return args.path === path ? legacyJson : cleanJson;
    if (cmd === "backup_spreadsheet_file") {
      if (backupReject) throw new Error("backup failed");
      return true;
    }
    return null;
  }),
}));

import { useAppStore } from "./appStore";

(globalThis as any).document = {
  documentElement: {
    setAttribute: () => undefined,
    style: { setProperty: () => undefined, removeProperty: () => undefined },
  },
};

describe("legacy workbook backup", () => {
  beforeEach(() => {
    calls.length = 0;
    backupReject = false;
    useAppStore.setState({ filePath: null, legacyBackupPath: null, fileNotice: null });
  });

  it("backs up a migrated workbook once before its first save", async () => {
    await useAppStore.getState().openFile();
    await useAppStore.getState().saveFile();
    await useAppStore.getState().saveFile();
    const writes = calls.filter(c => c.cmd === "write_text_spreadsheet_file");
    expect(calls.map(c => c.cmd).filter(c => c === "fs_pick_open_file" || c === "read_text_spreadsheet_file" || c === "backup_spreadsheet_file" || c === "write_text_spreadsheet_file")).toEqual(["fs_pick_open_file", "read_text_spreadsheet_file", "backup_spreadsheet_file", "write_text_spreadsheet_file", "write_text_spreadsheet_file"]);
    expect(calls.find(c => c.cmd === "backup_spreadsheet_file")?.args.path).toBe(path);
    expect(writes.every(c => c.args.path === path)).toBe(true);
  });

  it("does not back up a clean workbook", async () => {
    const { invoke } = await import("../lib/safeTauri");
    (invoke as any).mockImplementationOnce(async (cmd: string, args: any) => { calls.push({ cmd, args }); return path; });
    (invoke as any).mockImplementationOnce(async (cmd: string, args: any) => { calls.push({ cmd, args }); return cleanJson; });
    await useAppStore.getState().openFile();
    await useAppStore.getState().saveFile();
    expect(calls.some(c => c.cmd === "backup_spreadsheet_file")).toBe(false);
  });

  it("does not write when the legacy backup fails", async () => {
    await useAppStore.getState().openFile();
    backupReject = true;
    const result = await useAppStore.getState().saveFile();
    expect(result).toEqual({ ok: false, error: "backup failed" });
    expect(calls.some(c => c.cmd === "write_text_spreadsheet_file")).toBe(false);
  });
});
