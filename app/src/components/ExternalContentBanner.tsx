import { useSyncExternalStore } from "react";
import {
  CAPABILITY_LABELS,
  getExternalContentTrustSnapshot,
  subscribeExternalContentTrust,
  type ExternalContentTrustSnapshot,
} from "../lib/externalContentTrust";
import { useSheetStore } from "../store/sheetStore";

// The consent surface for the external-content gate (lib/externalContentTrust.ts).
//
// Deliberately NOT window.confirm: a native confirm gives the user a bare
// "OK/Cancel" with no way to inspect the file first, blocks the whole app, is
// unstyleable, unreadable to a screen reader in context, and untestable. This
// banner states exactly which capabilities the OPEN FILE asked for, stays out
// of the way until it is dismissed or acted on, and leaves the workbook fully
// usable (values and ordinary formulas already work) while blocked.
//
// It is a warning, not a prompt: doing nothing is the safe outcome, so there is
// no "remember this choice". Trust is per-workbook and per-session by design.

export function useExternalContentTrust(): ExternalContentTrustSnapshot {
  return useSyncExternalStore(
    subscribeExternalContentTrust,
    getExternalContentTrustSnapshot,
    getExternalContentTrustSnapshot, // server snapshot: same fail-closed state
  );
}

export function ExternalContentBanner() {
  const { trusted, blocked } = useExternalContentTrust();
  const enableExternalContent = useSheetStore(s => s.enableExternalContent);

  // Only speak up when THIS workbook actually tried to do something gated.
  if (trusted || blocked.length === 0) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      data-testid="external-content-banner"
      className="px-3 py-2 text-xs flex items-start gap-3"
      style={{
        background: "var(--fs-warning-bg, #fef3c7)",
        color: "var(--fs-warning-fg, #713f12)",
        borderBottom: "1px solid var(--fs-warning-border, #d97706)",
      }}
    >
      <div className="flex-1">
        <strong>External content blocked.</strong>{" "}
        This workbook came from outside FluxSheets and contains formulas that would:
        <ul className="list-disc ml-5 mt-1">
          {blocked.map(cap => <li key={cap}>{CAPABILITY_LABELS[cap]}</li>)}
        </ul>
        <div className="mt-1">
          Nothing has run. Once enabled, these formulas can send values from this workbook to the
          sites they name. Only enable this if you trust whoever sent you the file — enabling
          applies to this workbook for this session only and is never remembered.
        </div>
      </div>
      <button
        type="button"
        onClick={enableExternalContent}
        data-testid="enable-external-content"
        className="px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap"
        style={{
          background: "var(--fs-warning-fg, #713f12)",
          color: "var(--fs-warning-bg, #fef3c7)",
        }}
      >
        Enable external content
      </button>
    </div>
  );
}
