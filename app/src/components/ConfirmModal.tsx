import { useEffect, useRef, useCallback } from "react";
import { AlertTriangle, X } from "../lib/icons";

interface ConfirmModalProps {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function shouldCancelOnEscape(open: boolean): boolean {
  return open;
}

export default function ConfirmModal({
  open,
  title = "Confirm",
  message,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Save focus on open, restore on close
  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      confirmRef.current?.focus();
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  // Escape to close + Tab focus trapping. Registered on the capture phase (below)
  // so this always observes Escape before App.tsx's bubble-phase global handler,
  // regardless of listener registration order — stopPropagation here then keeps
  // the event from ever reaching that bubble-phase handler on window.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (shouldCancelOnEscape(open)) onCancel();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    },
    [onCancel, open]
  );

  useEffect(() => {
    if (!open) return;
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, handleKeyDown]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60" onClick={onCancel}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-surface-2 border border-surface-4/50 rounded-xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-2">
          <div className={`p-2 rounded-lg ${destructive ? "bg-red-500/10" : "bg-accent/10"}`}>
            <AlertTriangle size={20} className={destructive ? "text-red-400" : "text-accent"} />
          </div>
          <h3 className="text-sm font-semibold text-white flex-1">{title}</h3>
          <button onClick={onCancel} className="p-1 rounded hover:bg-surface-3 text-zinc-500 hover:text-white transition-colors">
            <X size={16} />
          </button>
        </div>
        <p className="px-5 py-3 text-xs text-zinc-400 leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2 px-5 py-3 bg-surface-1/50 border-t border-surface-4/30">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-surface-3 border border-surface-4/50 transition-all"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            onClick={onConfirm}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              destructive
                ? "bg-red-500/80 text-white hover:bg-red-500 border border-red-400/30"
                : "bg-accent text-white hover:bg-accent/80 border border-accent/30"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Hook for easy usage — returns [modal JSX, showConfirm function]
import { useState } from "react";

interface ConfirmState {
  open: boolean;
  message: string;
  title: string;
  confirmLabel: string;
  destructive: boolean;
  resolve: ((v: boolean) => void) | null;
}

export function useConfirm() {
  const [state, setState] = useState<ConfirmState>({
    open: false,
    message: "",
    title: "Confirm",
    confirmLabel: "Delete",
    destructive: true,
    resolve: null,
  });

  const showConfirm = useCallback(
    (message: string, opts?: { title?: string; confirmLabel?: string; destructive?: boolean }): Promise<boolean> => {
      return new Promise((resolve) => {
        setState({
          open: true,
          message,
          title: opts?.title ?? "Confirm",
          confirmLabel: opts?.confirmLabel ?? "Delete",
          destructive: opts?.destructive ?? true,
          resolve,
        });
      });
    },
    [],
  );

  const onConfirm = useCallback(() => {
    state.resolve?.(true);
    setState((s) => ({ ...s, open: false, resolve: null }));
  }, [state.resolve]);

  const onCancel = useCallback(() => {
    state.resolve?.(false);
    setState((s) => ({ ...s, open: false, resolve: null }));
  }, [state.resolve]);

  const modal = (
    <ConfirmModal
      open={state.open}
      title={state.title}
      message={state.message}
      confirmLabel={state.confirmLabel}
      destructive={state.destructive}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );

  return { modal, showConfirm };
}
