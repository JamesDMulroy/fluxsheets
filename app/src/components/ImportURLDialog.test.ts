import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IMPORT_URL_ERROR_COLORS, ImportURLErrorBanner, submitImportURL } from "./ImportURLDialog";
import type { SubmitImportURLDeps } from "./ImportURLDialog";
import type { ImportURLResult } from "../store/appStore";

// Audit 20260826 D2: importCSVFromURL returned void and swallowed every failure
// into console.error, so the dialog cleared its spinner and showed nothing — the
// user could not tell a blocked cleartext URL, a 404 and a parse failure apart.
// The dialog must surface an accessible inline error and stay open on failure,
// closing only when the import actually succeeded.
//
// There is no DOM test environment in this project (vitest `environment: "node"`,
// no jsdom/testing-library), so the submit logic is exercised directly through the
// exported seam and the error region is asserted on its rendered markup.

function deps(overrides: { importCSVFromURL?: SubmitImportURLDeps["importCSVFromURL"] } = {}) {
  const setLoading = vi.fn<(loading: boolean) => void>();
  const result: SubmitImportURLDeps = {
    importCSVFromURL: vi.fn<(url: string) => Promise<ImportURLResult>>().mockResolvedValue({ ok: true, sheetName: "data" }),
    onClose: vi.fn<() => void>(),
    setError: vi.fn<(m: string | null) => void>(),
    setLoading,
    inFlight: { current: false },
    ...overrides,
  };
  return result;
}

/** WCAG 2.x relative luminance / contrast ratio for two opaque #rrggbb colors. */
function contrastRatio(hexA: string, hexB: string): number {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = channels.map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(hexA), luminance(hexB)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("ImportURLDialog submit", () => {
  it("imports, clears any previous error and closes the dialog on success", async () => {
    const d = deps();

    await submitImportURL("  https://example.com/data.csv  ", d);

    expect(d.importCSVFromURL).toHaveBeenCalledWith("https://example.com/data.csv");
    expect(d.setError).toHaveBeenCalledWith(null);
    expect(d.onClose).toHaveBeenCalledTimes(1);
    expect(vi.mocked(d.setLoading).mock.calls).toEqual([[true], [false]]);
  });

  it("keeps the dialog open and shows the failure message when the import fails", async () => {
    const d = deps({
      importCSVFromURL: vi.fn().mockResolvedValue({
        ok: false,
        error: 'Refusing cleartext HTTP to remote host "example.com" — use HTTPS instead',
      }),
    });

    await submitImportURL("http://example.com/data.csv", d);

    expect(d.onClose).not.toHaveBeenCalled();
    expect(d.setError).toHaveBeenLastCalledWith(
      'Refusing cleartext HTTP to remote host "example.com" — use HTTPS instead',
    );
    expect(d.setLoading).toHaveBeenLastCalledWith(false);
  });

  it("reports an unexpected rejection instead of leaving the spinner stuck", async () => {
    const d = deps({ importCSVFromURL: vi.fn().mockRejectedValue(new Error("boom")) });

    await submitImportURL("https://example.com/data.csv", d);

    expect(d.onClose).not.toHaveBeenCalled();
    expect(d.setError).toHaveBeenLastCalledWith("boom");
    expect(d.setLoading).toHaveBeenLastCalledWith(false);
  });

  // Audit 20260826 D4: the Import button and the Enter key both called the
  // submit handler, and the only guard was the `loading` React state. setLoading
  // is asynchronous, so a double click — or Enter auto-repeating while held —
  // dispatched both handlers in the same tick, both observed loading === false,
  // and the import ran TWICE: two requests to the remote host and two appended
  // sheets. The guard has to flip synchronously, in the same turn as the check.
  it("refuses a second submit dispatched in the same tick as the first", async () => {
    const d = deps();

    // No await between them: exactly what two clicks / a key repeat produce.
    const first = submitImportURL("https://example.com/data.csv", d);
    const second = submitImportURL("https://example.com/data.csv", d);
    await Promise.all([first, second]);

    expect(d.importCSVFromURL).toHaveBeenCalledTimes(1);
    expect(d.onClose).toHaveBeenCalledTimes(1);
  });

  it("releases the guard so a retry after a failure still works", async () => {
    const importCSVFromURL = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "HTTP 503: Service Unavailable" })
      .mockResolvedValueOnce({ ok: true, sheetName: "data" });
    const d = deps({ importCSVFromURL });

    await submitImportURL("https://example.com/data.csv", d);
    expect(d.inFlight.current).toBe(false);
    await submitImportURL("https://example.com/data.csv", d);

    expect(importCSVFromURL).toHaveBeenCalledTimes(2);
    expect(d.onClose).toHaveBeenCalledTimes(1);
  });

  it("releases the guard when the import rejects", async () => {
    const d = deps({ importCSVFromURL: vi.fn().mockRejectedValue(new Error("boom")) });

    await submitImportURL("https://example.com/data.csv", d);

    expect(d.inFlight.current).toBe(false);
  });

  it("does nothing for a blank URL", async () => {
    const d = deps();

    await submitImportURL("   ", d);

    expect(d.importCSVFromURL).not.toHaveBeenCalled();
    expect(d.onClose).not.toHaveBeenCalled();
    expect(d.setLoading).not.toHaveBeenCalled();
  });
});

describe("ImportURLDialog error region", () => {
  it("renders nothing when there is no error", () => {
    expect(renderToStaticMarkup(createElement(ImportURLErrorBanner, { message: null }))).toBe("");
  });

  it("announces the failure to assistive technology", () => {
    const html = renderToStaticMarkup(
      createElement(ImportURLErrorBanner, { message: "HTTP 404: Not Found" }),
    );
    expect(html).toContain('id="import-url-error"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain("HTTP 404: Not Found");
  });

  // Audit 20260826 D4: the banner painted #dc2626 text on a 12%-alpha red, i.e.
  // on whatever sat behind it. In light mode that composited to roughly 4.0:1
  // (under the 4.5:1 AA minimum for body text) and over the dark dialog
  // background it fell to roughly 3.3:1 — a near-black red on dark navy, for the
  // one piece of text that explains why the import failed.
  it("meets WCAG AA contrast in both themes", () => {
    for (const [theme, palette] of Object.entries(IMPORT_URL_ERROR_COLORS)) {
      // Opaque pairs only: an alpha background would make the real contrast
      // depend on whatever is painted underneath, which is how this regressed.
      expect(palette.background, theme).toMatch(/^#[0-9a-f]{6}$/);
      expect(palette.color, theme).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatio(palette.color, palette.background), theme).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("renders the themed colors it actually ships, per theme", () => {
    const light = renderToStaticMarkup(
      createElement(ImportURLErrorBanner, { message: "HTTP 404: Not Found", dark: false }),
    );
    expect(light).toContain('data-theme="light"');
    expect(light).toContain("background:#fee2e2");
    expect(light).toContain("color:#7f1d1d");
    expect(light).not.toContain("rgba(");

    const dark = renderToStaticMarkup(
      createElement(ImportURLErrorBanner, { message: "HTTP 404: Not Found", dark: true }),
    );
    expect(dark).toContain('data-theme="dark"');
    expect(dark).toContain("background:#450a0a");
    expect(dark).toContain("color:#fecaca");
    expect(dark).not.toContain("rgba(");
  });

  it("keeps the shipped constants and the rendered markup in sync", () => {
    const html = renderToStaticMarkup(
      createElement(ImportURLErrorBanner, { message: "x", dark: true }),
    );
    expect(html).toContain(`background:${IMPORT_URL_ERROR_COLORS.dark.background}`);
    expect(html).toContain(`color:${IMPORT_URL_ERROR_COLORS.dark.color}`);
  });
});
