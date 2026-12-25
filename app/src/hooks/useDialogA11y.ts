import { useEffect, useRef } from "react";

let lastFocusOutsideDialog: HTMLElement | null = null;

if (typeof document !== "undefined") {
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest('[role="dialog"]')) return;
    lastFocusOutsideDialog = target;
  });
}

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Method syntax (not property arrows) so real DOM nodes, whose contains() takes a
// Node, still satisfy these shapes under strictFunctionTypes.
type RestoreTargetElement = {
  isConnected?: boolean;
  closest?(selector: string): unknown;
  contains?(other: unknown): boolean;
};

type RestoreTargetOptions = {
  body: unknown;
  documentElement: unknown;
  dialog: { contains?(other: unknown): boolean } | null;
};

export function chooseRestoreTarget<T extends RestoreTargetElement>(
  active: T | null,
  lastOutside: T | null,
  opts: RestoreTargetOptions
): T | null {
  const activeInDialog = active?.closest?.('[role="dialog"]');
  const unusableActiveElement =
    !active ||
    active === opts.body ||
    active === opts.documentElement ||
    (!!activeInDialog && (!opts.dialog || !opts.dialog.contains?.(active)));
  return unusableActiveElement && lastOutside?.isConnected ? lastOutside : active;
}

function getFocusable(node: HTMLElement): HTMLElement[] {
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.offsetParent !== null
  );
}

// Later-mounted modals (e.g. a ConfirmModal rendered as a sibling of a still-mounted
// parent dialog) land later in document order. Only the topmost visible dialog should
// trap Tab; every other mounted useDialogA11y instance must yield to it. A dialog owns
// the trap only when it is itself the last visible dialog in the document — a nested
// descendant dialog owns itself, not its ancestor.
function isTopmostDialog(node: HTMLElement): boolean {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(
    (el) => el.offsetParent !== null
  );
  const topmost = dialogs[dialogs.length - 1];
  return !topmost || topmost === node;
}

/**
 * Shared accessibility wiring for feature modals, mirroring ConfirmModal.tsx:
 * - moves focus into the dialog on open (first focusable control, else the dialog)
 * - traps Tab/Shift+Tab within the dialog's enabled, visible focusables
 * - restores focus to the previously focused element on close
 *
 * Escape-to-close is already provided globally by App.tsx's keydown handler for
 * these modals, so this hook intentionally does NOT register its own Escape
 * listener (a second window listener would double-toggle and reopen the dialog).
 *
 * Attach the returned ref to the dialog element and spread `dialogProps`
 * (role/aria-modal/tabIndex) onto it. Provide an accessible label via
 * aria-label or aria-labelledby on that element.
 */
export function useDialogA11y(open: boolean) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Save focus on open, move focus into the dialog; restore on close. Most callers
  // are conditionally MOUNTED (`{show && <Dialog />}`) rather than driven by an
  // `open` prop toggle, so `open` never transitions to false while mounted — the
  // restore must happen in the effect's unmount cleanup, not an `else` branch.
  useEffect(() => {
    if (!open) return;
    const node = dialogRef.current;
    const activeElement = document.activeElement as HTMLElement | null;
    previousFocusRef.current = chooseRestoreTarget(activeElement, lastFocusOutsideDialog, {
      body: document.body,
      documentElement: document.documentElement,
      dialog: node,
    });
    if (node) {
      const focusable = getFocusable(node)[0];
      (focusable ?? node).focus();
    }
    return () => {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const node = dialogRef.current;
      if (!node) return;
      if (!isTopmostDialog(node)) return;
      const focusable = getFocusable(node);
      if (focusable.length === 0) {
        e.preventDefault();
        node.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !node.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !node.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return {
    dialogRef,
    dialogProps: {
      role: "dialog" as const,
      "aria-modal": true,
      tabIndex: -1,
    },
  };
}
