import { beforeEach, describe, expect, it, vi } from "vitest";

// Control the two seams the CSV export path uses, so store outcomes are
// deterministic in a node (non-Tauri) test environment. Saves go through
// lib/fileAccess (the Rust save picker and the approved-file write); both are mocked below.
vi.mock("../lib/fileAccess", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/fileAccess")>()),
  writeTextFile: vi.fn(),
  pickSaveFile: vi.fn(),
}));

import { writeTextFile, pickSaveFile as saveDialog } from "../lib/fileAccess";
import { handleRequest } from "./bridge";
import { useAppStore } from "../store/appStore";

const mockWrite = vi.mocked(writeTextFile);
const mockDialog = vi.mocked(saveDialog);

// Regression for: REST/API bridge `export_csv` returned `{ ok: true }` immediately
// without awaiting the store's exportCSV(), and the store swallowed dialog
// cancellation and write failures (console.error only). A caller of
// POST /api/export_csv therefore received false success even when nothing was
// written. The bridge must answer through the ApiResponse error path
// ({ id, error } → api.rs HTTP 500) on failure or cancellation.
describe("api bridge export_csv", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ fileName: "book.fxs" });
  });

  it("returns ok:true only after the CSV write actually completes", async () => {
    let writeDone = false;
    mockDialog.mockResolvedValue("D:\\tmp\\out.csv");
    mockWrite.mockImplementation(async () => { writeDone = true; });
    const res = await handleRequest({ id: 1, method: "export_csv", params: {} });
    expect(writeDone).toBe(true);
    expect(res.error).toBeUndefined();
    expect((res.result as { ok?: boolean }).ok).toBe(true);
  });

  it("returns an explicit error when the disk write fails", async () => {
    mockDialog.mockResolvedValue("D:\\tmp\\out.csv");
    mockWrite.mockRejectedValue(new Error("disk full"));
    const res = await handleRequest({ id: 2, method: "export_csv", params: {} });
    expect(res.result).toBeUndefined();
    expect(typeof res.error).toBe("string");
    expect(res.error).toMatch(/disk full/);
  });

  it("returns an explicit error when the save dialog is cancelled", async () => {
    mockDialog.mockResolvedValue(null);
    const res = await handleRequest({ id: 3, method: "export_csv", params: {} });
    expect(res.result).toBeUndefined();
    expect(typeof res.error).toBe("string");
    expect(res.error).toMatch(/cancel/i);
  });

  it("store exportCSV resolves (never rejects) so UI callers stay unhandled-rejection-free", async () => {
    mockDialog.mockResolvedValue("D:\\tmp\\out.csv");
    mockWrite.mockRejectedValue(new Error("read-only filesystem"));
    await expect(useAppStore.getState().exportCSV()).resolves.toMatchObject({ ok: false });
  });
});
