import { beforeEach, describe, expect, it, vi } from "vitest";

// Control the two Tauri seams the save path uses, so store outcomes are
// deterministic in a node (non-Tauri) test environment.
// Saves go through lib/fileAccess (Rust save picker + approved-file write).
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

// Node env has no DOM; the store's post-save settings update calls applyTheme()
// which touches document.documentElement. Stub the minimum surface so the real
// store code path executes end-to-end (store internals are NOT mocked).
vi.stubGlobal("document", {
  documentElement: {
    setAttribute: () => {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  },
});

// Regression for: REST/API bridge `save` returned `{ ok: true }` immediately
// without awaiting the store's saveFile(), and the store swallowed disk/dialog
// failures (console.error only). A caller of POST /api/save therefore received
// false success even when nothing was written. The bridge must answer through
// the ApiResponse error path ({ id, error }) on failure or cancellation.
describe("api bridge save", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ filePath: "D:\\tmp\\book.fxs", fileName: "book.fxs", isDirty: true });
  });

  it("returns ok:true only after the write actually completes", async () => {
    let writeDone = false;
    mockWrite.mockImplementation(async () => { writeDone = true; });
    const res = await handleRequest({ id: 1, method: "save", params: {} });
    expect(writeDone).toBe(true);
    expect(res.error).toBeUndefined();
    expect((res.result as { ok?: boolean }).ok).toBe(true);
    expect(useAppStore.getState().isDirty).toBe(false);
  });

  it("returns an explicit error when the disk write fails", async () => {
    mockWrite.mockRejectedValue(new Error("disk full"));
    const res = await handleRequest({ id: 2, method: "save", params: {} });
    expect(res.result).toBeUndefined();
    expect(typeof res.error).toBe("string");
    expect(res.error).toMatch(/disk full/);
    expect(useAppStore.getState().isDirty).toBe(true);
  });

  it("returns an explicit error when the save dialog is cancelled", async () => {
    useAppStore.setState({ filePath: null });
    mockDialog.mockResolvedValue(null);
    const res = await handleRequest({ id: 3, method: "save", params: {} });
    expect(res.result).toBeUndefined();
    expect(typeof res.error).toBe("string");
    expect(res.error).toMatch(/cancel/i);
  });

  it("store saveFile resolves (never rejects) so UI callers stay unhandled-rejection-free", async () => {
    mockWrite.mockRejectedValue(new Error("read-only filesystem"));
    await expect(useAppStore.getState().saveFile()).resolves.toMatchObject({ ok: false });
  });
});
