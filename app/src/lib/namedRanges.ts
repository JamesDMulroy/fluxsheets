/**
 * Named Ranges Engine for FluxSheets.
 *
 * Provides validation, CRUD, resolution, and serialization for named ranges.
 * The actual named range state lives in the Zustand sheetStore (per-sheet maps);
 * this module supplies the validation logic and a standalone manager that can
 * be used for import/export round-tripping without touching the store.
 */

import type { NamedRange } from "../types";
import type { Selection } from "../types";

// ── Name validation ────────────────────────────────────────────

/** Characters allowed after the first character (letter/underscore). */
const NAME_BODY_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/** Matches a cell reference like A1, $B$2, ZZ999 — must reject these as names. */
const CELL_REF_RE = /^\$?[A-Za-z]{1,3}\$?\d+$/;

const RESERVED = new Set([
  "TRUE", "FALSE", "NULL", "ERROR", "NA", "REF", "VALUE", "NAME", "NUM", "DIV",
]);

/**
 * Returns true when `name` is a valid named-range identifier.
 * Rules:
 * - Starts with a letter or underscore
 * - Body is letters, digits, underscores, or periods
 * - Cannot look like a cell reference (A1, ZZ99, etc.)
 * - Cannot be a reserved word (TRUE, FALSE, etc.)
 * - Max 255 characters
 */
export function isValidName(name: string): boolean {
  if (!name || name.length > 255) return false;
  if (!NAME_BODY_RE.test(name)) return false;
  if (CELL_REF_RE.test(name)) return false;
  if (RESERVED.has(name.toUpperCase())) return false;
  return true;
}

// ── Serializable representation ────────────────────────────────

export interface NamedRangeJSON {
  name: string;
  range: string; // A1 notation, e.g. "A1:B10"
  sheetId?: string;
  comment?: string;
}

// ── Standalone manager (for round-trip / headless usage) ───────

export class NamedRangesManager {
  private ranges: Map<string, NamedRange> = new Map();

  /** Add a named range.  Returns false if name is invalid or already exists. */
  add(name: string, range: Selection, sheetId?: string, comment?: string): boolean {
    if (!isValidName(name)) return false;
    const key = name.toUpperCase();
    if (this.ranges.has(key)) return false;
    this.ranges.set(key, { name, range, sheetId, comment });
    return true;
  }

  /** Remove a named range by name. Returns true if it existed. */
  remove(name: string): boolean {
    return this.ranges.delete(name.toUpperCase());
  }

  /** Get a named range by name. */
  get(name: string): NamedRange | undefined {
    return this.ranges.get(name.toUpperCase());
  }

  /** Return all named ranges. */
  getAll(): NamedRange[] {
    return Array.from(this.ranges.values());
  }

  /** Resolve a name to its cell-range Selection, or undefined. */
  resolve(name: string): Selection | undefined {
    return this.ranges.get(name.toUpperCase())?.range;
  }

  /** Convenience re-export of the module-level validator. */
  isValidName(name: string): boolean {
    return isValidName(name);
  }

  /** Serialize to a plain JSON-safe array. */
  toJSON(): NamedRangeJSON[] {
    return this.getAll().map(nr => ({
      name: nr.name,
      range: selectionToA1(nr.range),
      sheetId: nr.sheetId,
      comment: nr.comment,
    }));
  }

  /** Deserialize from a JSON array (replaces current state). */
  fromJSON(data: NamedRangeJSON[]): boolean {
    try {
      this.ranges.clear();
      for (const item of data) {
        const sel = a1ToSelection(item.range);
        if (!sel) continue;
        this.ranges.set(item.name.toUpperCase(), {
          name: item.name,
          range: sel,
          sheetId: item.sheetId,
          comment: item.comment,
        });
      }
      return true;
    } catch {
      return false;
    }
  }
}

// ── A1-notation helpers ────────────────────────────────────────

function colToLetter(col: number): string {
  let result = "";
  let c = col;
  while (c >= 0) {
    result = String.fromCharCode(65 + (c % 26)) + result;
    c = Math.floor(c / 26) - 1;
  }
  return result;
}

function letterToCol(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function selectionToA1(sel: Selection): string {
  const sr = Math.min(sel.start.row, sel.end.row);
  const sc = Math.min(sel.start.col, sel.end.col);
  const er = Math.max(sel.start.row, sel.end.row);
  const ec = Math.max(sel.start.col, sel.end.col);
  const startStr = `${colToLetter(sc)}${sr + 1}`;
  const endStr = `${colToLetter(ec)}${er + 1}`;
  return startStr === endStr ? startStr : `${startStr}:${endStr}`;
}

export function a1ToSelection(text: string): Selection | null {
  const single = text.match(/^([A-Za-z]{1,3})(\d+)$/);
  if (single) {
    const col = letterToCol(single[1].toUpperCase());
    const row = parseInt(single[2], 10) - 1;
    if (row < 0 || col < 0) return null;
    return { start: { row, col }, end: { row, col } };
  }
  const range = text.match(/^([A-Za-z]{1,3})(\d+):([A-Za-z]{1,3})(\d+)$/);
  if (range) {
    const c1 = letterToCol(range[1].toUpperCase());
    const r1 = parseInt(range[2], 10) - 1;
    const c2 = letterToCol(range[3].toUpperCase());
    const r2 = parseInt(range[4], 10) - 1;
    if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return null;
    return { start: { row: r1, col: c1 }, end: { row: r2, col: c2 } };
  }
  return null;
}
