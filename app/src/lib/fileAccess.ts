/**
 * The only way the renderer reaches files on disk. Files are chosen in native dialogs run from
 * Rust (which remembers each chosen file); reads and writes are accepted only for those files.
 * A path from anywhere else (an earlier version's recent-file list, a formula, a REST call) is
 * refused with NOT_APPROVED_HINT in the message, and the caller offers "Open file…" again.
 */
import { invoke } from "./safeTauri";

export type FileFilter = { name: string; extensions: string[] };

/** Text the Rust commands put in a refusal for a file that was not picked in this app. */
export const NOT_APPROVED_HINT = "was not opened with Open file in this app";
/** Text the Rust IMPORTRANGE read returns for a linked workbook that was not opened or allowed. */
export const LINKED_NOT_APPROVED = "linked workbook not opened";

export function isNotApprovedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes(NOT_APPROVED_HINT);
}

/** Native open dialog; the chosen file is approved. null = cancelled. */
export function pickOpenFile(filters?: FileFilter[]): Promise<string | null> {
  return invoke<string | null>("fs_pick_open_file", { filters });
}

/** Native save dialog; the chosen path is approved. null = cancelled. */
export function pickSaveFile(defaultName?: string, filters?: FileFilter[]): Promise<string | null> {
  return invoke<string | null>("fs_pick_save_file", { defaultName, filters });
}

export function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_spreadsheet_file", { path });
}

export async function writeTextFile(path: string, contents: string): Promise<void> {
  await invoke("write_text_spreadsheet_file", { path, contents });
}

/** Keeps one untouched copy as <file>.bak beside an opened workbook. false = a .bak was already there. */
export function backupFile(path: string): Promise<boolean> {
  return invoke<boolean>("backup_spreadsheet_file", { path });
}

/** Text the Rust binary read returns when the file is over maxBytes (checked before reading). */
export const FILE_TOO_LARGE = "file too large";

export async function readBinaryFile(path: string, maxBytes?: number): Promise<Uint8Array> {
  return new Uint8Array(await invoke<number[]>("read_binary_spreadsheet_file", { path, maxBytes }));
}

export async function writeBinaryFile(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_binary_spreadsheet_file", { path, bytes: Array.from(bytes) });
}
