import { describe, it, expect, vi, beforeEach } from "vitest";

// The no-plugin guarantee lives in src/lib/httpCapability.test.ts.
// Call-site routing test for the SSRF-transport correction: sheetStore's default
// importResolver (backs IMPORTDATA/IMPORTHTML/IMPORTFEED/IMPORTCSV/IMPORTTEXT/
// WEBSERVICE) must fetch through lib/publicFetch → the SSRF-hardened
// `fetch_public_text` Rust command.
//
// The real guard now lives in src-tauri/src/webfetch.rs;
// lib/publicFetch.test.ts covers the policy.
//
// This file covers the resolver's own contract: which transport it calls, and
// that every failure fails closed to #ERROR! rather than leaking a partial body.

const fetchPublicTextMock = vi.fn();
vi.mock("../lib/publicFetch", () => ({
  fetchPublicText: (...args: unknown[]) => fetchPublicTextMock(...args),
  MAX_PUBLIC_FETCH_BYTES: 8 * 1024 * 1024,
  assertPublicUrlSyntax: vi.fn(),
}));
vi.mock("./persistence", () => ({
  loadSettings: vi.fn().mockResolvedValue(null),
  saveSettings: vi.fn(),
  loadRecentFiles: vi.fn().mockResolvedValue([]),
  saveRecentFiles: vi.fn(),
  addRecentFile: vi.fn(),
  loadWorkbookState: vi.fn().mockResolvedValue(null),
  clearWorkbookState: vi.fn(),
  loadRecoveryState: vi.fn().mockResolvedValue(null),
  clearRecoveryState: vi.fn(),
  saveWorkbookState: vi.fn(),
  saveRecoveryState: vi.fn(),
}));

// Importing sheetStore registers its real (production) importResolver via
// configureAsyncCellEngine as a module-level side effect — the same resolver
// IMPORTDATA/IMPORTHTML/IMPORTCSV/IMPORTTEXT/WEBSERVICE formulas call.
import "./sheetStore";
import { getImport } from "../lib/asyncCellEngine";
import { markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  fetchPublicTextMock.mockReset();
  // The resolver only runs for a workbook the user allowed external content for;
  // the gate itself is proved in lib/externalContentTrust.test.ts.
  __resetExternalContentTrust();
  markWorkbookTrusted();
});

describe("sheetStore default importResolver routes through the hardened transport", () => {
  it("fetches via fetchPublicText and returns the body text on success", async () => {
    fetchPublicTextMock.mockResolvedValue("a,b\n1,2");

    getImport("https://x.example/success.csv", "text");
    await flush();

    expect(fetchPublicTextMock).toHaveBeenCalledTimes(1);
    expect(fetchPublicTextMock).toHaveBeenCalledWith("https://x.example/success.csv");
    expect(getImport("https://x.example/success.csv", "text")).toBe("a,b\n1,2");
  });

  it("returns #ERROR! when the transport rejects a non-OK response", async () => {
    fetchPublicTextMock.mockRejectedValue(new Error("HTTP 404: Not Found"));

    getImport("https://x.example/missing.csv", "text");
    await flush();

    expect(fetchPublicTextMock).toHaveBeenCalledTimes(1);
    expect(getImport("https://x.example/missing.csv", "text")).toBe("#ERROR!");
  });

  it("caches #ERROR! when the transport rejects (network failure)", async () => {
    fetchPublicTextMock.mockRejectedValue(new Error("network down"));

    getImport("https://x.example/unreachable.csv", "text");
    await flush();

    expect(fetchPublicTextMock).toHaveBeenCalledTimes(1);
    expect(getImport("https://x.example/unreachable.csv", "text")).toBe("#ERROR!");
  });

  it("caches #ERROR! when the SSRF guard refuses the address", async () => {
    fetchPublicTextMock.mockRejectedValue(
      new Error("URL targets a private or otherwise non-public address"),
    );

    getImport("http://169.254.169.254/latest/meta-data", "text");
    await flush();

    expect(getImport("http://169.254.169.254/latest/meta-data", "text")).toBe("#ERROR!");
  });
});
