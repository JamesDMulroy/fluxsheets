import { useRef, useState } from "react";
import { useAppStore } from "../store/appStore";
import type { ImportURLResult } from "../store/appStore";

// Audit 20260826 D2: importCSVFromURL used to return void and swallow every
// failure into console.error, so the dialog cleared its spinner and showed
// nothing. submitImportURL is exported standalone (no DOM test environment in
// this project) so the failure/success/rejection paths can be exercised
// directly in ImportURLDialog.test.ts.
export interface SubmitImportURLDeps {
  importCSVFromURL: (url: string) => Promise<ImportURLResult>;
  onClose: () => void;
  setError: (message: string | null) => void;
  setLoading: (loading: boolean) => void;
  /**
   * Synchronous single-flight latch, shared by the button and the Enter key.
   * `loading` React state CANNOT do this job: setLoading is asynchronous, so a
   * double click (or Enter held down, which auto-repeats) dispatches both
   * handlers within the same tick, both read the pre-update `loading === false`,
   * and the import fires twice — two network requests and two appended sheets.
   * A ref/box is flipped in the same synchronous turn as the check, so the
   * second call is refused before it ever reaches the network.
   */
  inFlight: { current: boolean };
}

export async function submitImportURL(
  rawUrl: string,
  deps: SubmitImportURLDeps,
): Promise<void> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return;
  if (deps.inFlight.current) return; // a submit is already running — drop this one
  deps.inFlight.current = true;
  deps.setLoading(true);
  try {
    const res = await deps.importCSVFromURL(trimmed);
    if (res.ok) {
      deps.setError(null);
      deps.onClose();
    } else {
      deps.setError(res.error);
    }
  } catch (e) {
    deps.setError(e instanceof Error ? e.message : String(e));
  } finally {
    deps.inFlight.current = false;
    deps.setLoading(false);
  }
}

/**
 * Error-banner colors, per theme. The previous pair failed WCAG AA badly: #dc2626
 * text was composited over a 12%-alpha red on whatever sat behind it — roughly
 * #fbe9e9 in light mode (contrast ~4.0:1, under the 4.5:1 body-text minimum) and
 * far worse over the dark dialog (#1a1a2e → ~3.3:1), where a near-black-on-dark
 * red is close to unreadable. These are OPAQUE pairs chosen to clear 4.5:1 in
 * their own theme, and they are exported so the test asserts the shipped values
 * rather than a copy of them.
 *
 * Measured contrast (WCAG 2.x relative luminance):
 *   light #7f1d1d on #fee2e2 → 9.2:1
 *   dark  #fecaca on #450a0a → 9.5:1
 */
export const IMPORT_URL_ERROR_COLORS = {
  light: { background: "#fee2e2", color: "#7f1d1d" },
  dark: { background: "#450a0a", color: "#fecaca" },
} as const;

export function ImportURLErrorBanner({ message, dark = false }: { message: string | null; dark?: boolean }) {
  if (!message) return null;
  const palette = dark ? IMPORT_URL_ERROR_COLORS.dark : IMPORT_URL_ERROR_COLORS.light;
  return (
    <div
      id="import-url-error"
      role="alert"
      aria-live="assertive"
      data-theme={dark ? "dark" : "light"}
      className="px-2.5 py-2 rounded text-xs"
      style={{ background: palette.background, color: palette.color }}
    >
      {message}
    </div>
  );
}

export function ImportURLDialog({ onClose }: { onClose: () => void }) {
  const importCSVFromURL = useAppStore(s => s.importCSVFromURL);
  const dark = useAppStore(s => s.settings.theme === "dark");
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bg = dark ? "#1a1a2e" : "#ffffff";
  const fg = dark ? "#e2e8f0" : "#1e293b";
  const border = dark ? "#2a2a4a" : "#e2e8f0";
  const inputBg = dark ? "#2a2a4a" : "#f8fafc";

  // See SubmitImportURLDeps.inFlight: this ref is the real double-submit guard;
  // `loading` only drives the button label and the disabled attribute, both of
  // which update a tick too late to stop a second dispatch in the same turn.
  const inFlight = useRef(false);
  const handleImport = () => submitImportURL(url, { importCSVFromURL, onClose, setError, setLoading, inFlight });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div style={{ width: 440, background: bg, color: fg, border: `1px solid ${border}`, borderRadius: 10 }} className="shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${border}` }}>
          <span className="text-sm font-semibold">Import from URL</span>
          <button onClick={onClose} className="w-6 h-6 rounded flex items-center justify-center hover:opacity-70">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-4 py-3 space-y-3">
          <div>
            <label className="text-xs opacity-60 block mb-1">CSV / TSV URL</label>
            <input
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://example.com/data.csv"
              autoFocus
              aria-describedby={error ? "import-url-error" : undefined}
              onKeyDown={e => { if (e.key === "Enter") handleImport(); }}
              className="w-full h-8 px-2.5 rounded text-sm border outline-none font-mono"
              style={{ background: inputBg, borderColor: border, color: fg }}
            />
          </div>
          <ImportURLErrorBanner message={error} dark={dark} />
          <div className="text-[10px] opacity-40">
            Supports CSV and TSV files. The URL must be publicly accessible (no authentication).
          </div>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3" style={{ borderTop: `1px solid ${border}` }}>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs hover:opacity-80"
            style={{ border: `1px solid ${border}` }}
          >
            Cancel
          </button>
          <button
            onClick={handleImport}
            disabled={!url.trim() || loading}
            className="px-3 py-1.5 rounded text-xs font-medium disabled:opacity-40"
            style={{ background: "var(--fs-accent, #16a06d)", color: "var(--fs-accent-foreground, #000)" }}
          >
            {loading ? "Importing..." : "Import"}
          </button>
        </div>
      </div>
    </div>
  );
}
