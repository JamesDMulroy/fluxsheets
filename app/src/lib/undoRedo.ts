import type { UndoCommand } from "../types";

const MAX_UNDO = 100;

const TYPE_LABELS: Record<string, string> = {
  "edit": "Edit",
  "multi-edit": "Edit range",
  "delete": "Delete",
  "format": "Format",
  "clear-format": "Clear format",
  "paste": "Paste",
  "paste-system": "Paste",
  "text-to-columns": "Text to columns",
  "remove-duplicates": "Remove duplicates",
  "formatPainter": "Format painter",
  "subtotals": "Subtotals",
};

function colToLetter(col: number): string {
  let s = "";
  let c = col;
  do { s = String.fromCharCode(65 + (c % 26)) + s; c = Math.floor(c / 26) - 1; } while (c >= 0);
  return s;
}

/** Derive a human label like "Edit A1" or "Format (3 cells)" from a command. */
function describeCommand(cmd: UndoCommand): string {
  const base = TYPE_LABELS[cmd.type] ?? cmd.type.replace(/[-_]/g, " ");
  const keys = [...cmd.after.keys()];
  if (cmd.meta && keys.length === 0) return base; // structural change (rows/cols/merges)
  if (keys.length === 0) return base;
  if (keys.length === 1) {
    const [r, c] = keys[0].split(",").map(Number);
    if (Number.isFinite(r) && Number.isFinite(c)) return `${base} ${colToLetter(c)}${r + 1}`;
    return base;
  }
  return `${base} (${keys.length} cells)`;
}

export class UndoManager {
  private undoStack: UndoCommand[] = [];
  private redoStack: UndoCommand[] = [];

  push(cmd: UndoCommand) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }

  undo(): UndoCommand | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    this.redoStack.push(cmd);
    return cmd;
  }

  redo(): UndoCommand | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    this.undoStack.push(cmd);
    return cmd;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }

  get undoCount(): number { return this.undoStack.length; }
  get redoCount(): number { return this.redoStack.length; }

  /** Returns a summary of undo/redo history for the history panel UI */
  getHistory(): { description: string; index: number }[] {
    const result: { description: string; index: number }[] = [];
    this.undoStack.forEach((cmd, i) => {
      result.push({ description: describeCommand(cmd), index: i });
    });
    return result.reverse();
  }
}
