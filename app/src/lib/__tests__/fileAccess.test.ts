import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ cmd: string; args: unknown }> = [];
vi.mock("../safeTauri", () => ({
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string, args: unknown) => {
    calls.push({ cmd, args });
    if (cmd === "fs_pick_open_file") return "C:/Data/book.csv";
    if (cmd === "fs_pick_save_file") return "C:/Data/out.csv";
    if (cmd === "read_text_spreadsheet_file") return "a,b\n1,2\n";
    return null;
  }),
}));

import { backupFile, isNotApprovedError } from "../fileAccess";
import { exportSheetToCsv, importCsvFromDialog } from "../io-csv";
import { createSheet } from "../fileTypes";
import { invoke } from "../safeTauri";

describe("file access goes through the Rust pickers and confined commands", () => {
  beforeEach(() => { calls.length = 0; });

  it("CSV import picks in Rust, then reads the picked file", async () => {
    const result = await importCsvFromDialog();
    expect(result?.fileName).toBe("book");
    expect(calls.map((c) => c.cmd)).toEqual(["fs_pick_open_file", "read_text_spreadsheet_file"]);
    expect(calls[1].args).toEqual({ path: "C:/Data/book.csv" });
  });

  it("CSV export picks the target in Rust, then writes it", async () => {
    const sheet = createSheet("s1", "Sheet1");
    sheet.cells.set("0,0", { value: "x" });
    expect(await exportSheetToCsv(sheet, "Book.fxs")).toBe("C:/Data/out.csv");
    expect(calls.map((c) => c.cmd)).toEqual(["fs_pick_save_file", "write_text_spreadsheet_file"]);
    expect(calls[0].args).toMatchObject({ defaultName: "Book.csv" });
  });

  it("recognises the Rust refusal for a file that was not picked", () => {
    expect(isNotApprovedError(new Error("This file was not opened with Open file in this app (C:/x.fxs). Use Open file to choose it again."))).toBe(true);
    expect(isNotApprovedError(new Error("No such file"))).toBe(false);
  });

  it.each([true, false])("backs up an opened workbook and returns %s", async (result) => {
    vi.mocked(invoke).mockImplementationOnce(async (cmd: string, args: unknown) => {
      calls.push({ cmd, args });
      return result;
    });

    await expect(backupFile("C:/x/a.fxs")).resolves.toBe(result);
    expect(calls).toEqual([{ cmd: "backup_spreadsheet_file", args: { path: "C:/x/a.fxs" } }]);
  });

  it("passes backup rejection through unchanged", async () => {
    const error = new Error("not opened");
    vi.mocked(invoke).mockRejectedValueOnce(error);

    await expect(backupFile("C:/x/a.fxs")).rejects.toBe(error);
  });

  it("no source imports the fs or dialog plugin", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
      const f = join(d, n);
      if (statSync(f).isDirectory()) return n === "__tests__" ? [] : walk(f);
      return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
    });
    const hits = walk(join(process.cwd(), "src")).filter((f) => /@tauri-apps\/plugin-(fs|dialog)/.test(readFileSync(f, "utf8")));
    expect(hits.map((f) => f.replace(/\\/g, "/").replace(/.*\/src\//, "src/"))).toEqual([]);
  });
});
