// Autosave decision helpers (Workstream F). Pure + dependency-free so the policy is
// unit-testable; the actual disk write (saveFile) is driven by a timer in App.tsx and
// only happens in the Tauri runtime.

export interface AutosaveCheck {
  autoSave: boolean;
  isDirty: boolean;
  /** A known on-disk path to write to (autosave never pops a Save-As dialog). */
  hasFilePath: boolean;
}

/**
 * Autosave-to-file only when enabled, there are unsaved changes, and the workbook already
 * has a path. Unsaved (never-saved) workbooks are covered by the crash-recovery draft, not
 * by silently opening a save dialog.
 */
export function shouldAutosaveToFile(c: AutosaveCheck): boolean {
  return c.autoSave && c.isDirty && c.hasFilePath;
}

/** Clamp the configured interval to a sane range and convert to ms. */
export function autosaveIntervalMs(sec: number): number {
  const clamped = Math.max(5, Math.min(3600, Math.floor(sec) || 30));
  return clamped * 1000;
}
