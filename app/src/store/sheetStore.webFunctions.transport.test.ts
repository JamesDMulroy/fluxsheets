import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
// The no-plugin guarantee lives in src/lib/httpCapability.test.ts.
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock("../lib/safeTauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/safeTauri")>()),
  isTauri: () => true,
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("./persistence", () => ({
  loadSettings: vi.fn().mockResolvedValue(null),
  saveSettings: vi.fn(),
  loadRecentFiles: vi.fn().mockResolvedValue([]),
  saveRecentFiles: vi.fn(),
  addRecentFile: vi.fn(),
  loadWorkbookState: vi.fn().mockResolvedValue(null),
  clearWorkbookState: vi.fn(),
  clearRecoveryState: vi.fn(),
  saveWorkbookState: vi.fn(),
  saveRecoveryState: vi.fn(),
}));

import "./sheetStore";
import { useSheetStore } from "./sheetStore";
import { __resetExternalContentTrust, markWorkbookTrusted } from "../lib/externalContentTrust";

const webFunctions = [
  ["IMPORTDATA", (url: string) => `IMPORTDATA("${url}")`],
  ["IMPORTHTML", (url: string) => `IMPORTHTML("${url}","table",1)`],
  ["IMPORTCSV", (url: string) => `IMPORTCSV("${url}")`],
  ["IMPORTTEXT", (url: string) => `IMPORTTEXT("${url}")`],
  ["WEBSERVICE", (url: string) => `WEBSERVICE("${url}")`],
] as const;

beforeEach(() => {
  invokeMock.mockReset().mockResolvedValue("a,b\n1,2");
  __resetExternalContentTrust();
  markWorkbookTrusted();
  useSheetStore.getState().setCellValue(0, 0, "");
});

describe("web formula transport", () => {
  it.each(webFunctions)("%s uses the guarded Rust transport", async (_name, formulaFor) => {
    const url = `https://example.com/data-${_name.toLowerCase()}`;
    useSheetStore.getState().setCellValue(0, 0, `=${formulaFor(url)}`);
    await vi.waitFor(() => expect(invokeMock).toHaveBeenCalled());

    expect(invokeMock).toHaveBeenCalledWith("fetch_public_text", { url });
  });

  it("returns #NAME? for unimplemented IMPORTFEED without making a request", async () => {
    useSheetStore.getState().setCellValue(0, 0, '=IMPORTFEED("https://example.com/feed")');
    await vi.waitFor(() => expect(useSheetStore.getState().activeSheet().cells.get("0,0")?.computedValue).toBe("#NAME?"));

    expect(invokeMock).not.toHaveBeenCalled();
  });
});
