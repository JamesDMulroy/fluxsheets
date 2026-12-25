import { useState, useEffect, useRef } from "react";
import { X, MessageSquare } from "../lib/icons";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { colToLetter } from "../lib/cellUtils";

interface CommentDialogProps {
  row: number;
  col: number;
  existing: string;
  onSave: (comment: string) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function saveComment(text: string, onSave: (comment: string) => void) {
  if (text.trim()) onSave(text.trim());
}

export const columnLabel = colToLetter;

export function CommentDialog({ row, col, existing, onSave, onDelete, onClose }: CommentDialogProps) {
  const [text, setText] = useState(existing);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isDark = useAppStore((s) => s.settings.theme === "dark");

  useEffect(() => {
    textareaRef.current?.focus();
    textareaRef.current?.select();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      saveComment(text, onSave);
      onClose();
    }
  };

  const handleSave = () => {
    saveComment(text, onSave);
    onClose();
  };

  const colLetter = columnLabel(col);
  const cellRef = `${colLetter}${row + 1}`;
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label={`Cell Comment — ${cellRef}`}
        className={`w-96 rounded-xl shadow-2xl border ${
          isDark ? "bg-[var(--fs-bg-secondary)] border-[var(--fs-border)]" : "bg-white border-gray-200"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? "border-[var(--fs-border)]" : "border-gray-200"}`}>
          <div className="flex items-center gap-2">
            <MessageSquare size={14} className="text-[var(--fs-accent)]" />
            <span className="text-sm font-semibold">Cell Comment — {cellRef}</span>
          </div>
          <button onClick={onClose} aria-label="Close" className="hover:opacity-70">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a comment..."
            rows={4}
            className={`w-full px-3 py-2 rounded-lg text-sm border resize-none outline-none ${
              isDark
                ? "bg-[var(--fs-bg-primary)] border-[var(--fs-border)] text-[var(--fs-text-primary)] placeholder-[var(--fs-text-secondary)]"
                : "bg-gray-50 border-gray-300 text-gray-900 placeholder-gray-400"
            } focus:border-[var(--fs-accent)]`}
          />
          <div className={`mt-1 text-[10px] ${isDark ? "text-[var(--fs-text-secondary)]" : "text-gray-400"}`}>
            Ctrl+Enter to save, Escape to cancel
          </div>
        </div>

        {/* Footer */}
        <div className={`flex items-center justify-between px-4 py-3 border-t ${isDark ? "border-[var(--fs-border)]" : "border-gray-200"}`}>
          <div>
            {existing && (
              <button
                onClick={() => { onDelete(); onClose(); }}
                className="px-3 py-1.5 text-xs rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
              >
                Delete Comment
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors ${
                isDark ? "hover:bg-white/5 text-[var(--fs-text-secondary)]" : "hover:bg-gray-100 text-gray-500"
              }`}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-1.5 text-xs rounded-lg bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] hover:brightness-110 transition-all"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
