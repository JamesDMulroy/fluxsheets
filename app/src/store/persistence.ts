import { load } from "../lib/appState";
import type { RecentFileEntry } from "../types";

const STORE_FILE = "fluxsheets-state.json";
const SETTINGS_KEY = "fluxsheets-settings";
const RECENT_KEY = "fluxsheets-recent";
const WORKBOOK_KEY = "fluxsheets-workbook";
const WORKBOOK_SAVED_AT_KEY = "fluxsheets-workbook-saved-at";
const RECOVERY_KEY = "fluxsheets-recovery";

const MAX_RECENT_FILES = 10;

let storeInstance: Awaited<ReturnType<typeof load>> | null = null;

async function getStore() {
  if (!storeInstance) {
    try {
      storeInstance = await load(STORE_FILE);
    } catch {
      // Tauri plugin-store not available (e.g. Vite-only dev mode)
      return null;
    }
  }
  return storeInstance;
}

// ── Sync reads (instant init from localStorage) ──────────────

export function loadSettings<T>(defaults: T): T {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function loadRecentFiles(): RecentFileEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // Migrate old string[] format to RecentFileEntry[]
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "string") {
      return (parsed as string[]).map(p => ({
        path: p,
        name: p.split(/[\\/]/).pop() ?? p,
        lastModified: 0,
      }));
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is RecentFileEntry =>
      entry !== null &&
      typeof entry === "object" &&
      typeof entry.path === "string" &&
      typeof entry.name === "string" &&
      typeof entry.lastModified === "number",
    );
  } catch {
    return [];
  }
}

// ── Workbook persistence (localStorage) ──────────────────────

export function saveWorkbookState(json: string): void {
  try {
    localStorage.setItem(WORKBOOK_KEY, json);
    localStorage.setItem(WORKBOOK_SAVED_AT_KEY, String(Date.now()));
  } catch { /* localStorage full or unavailable */ }
}

/** When the persisted workbook was last written (ms), or undefined if unknown. */
export function loadWorkbookSavedAt(): number | undefined {
  try {
    const n = Number(localStorage.getItem(WORKBOOK_SAVED_AT_KEY));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

export function loadWorkbookState(): string | null {
  try {
    return localStorage.getItem(WORKBOOK_KEY);
  } catch {
    return null;
  }
}

export function clearWorkbookState(): void {
  try {
    localStorage.removeItem(WORKBOOK_KEY);
    localStorage.removeItem(WORKBOOK_SAVED_AT_KEY);
  } catch { /* ignore */ }
}

// ── Auto-recovery (separate localStorage key) ────────────────

export interface RecoveryState {
  json: string;
  timestamp: number;
  fileName: string;
}

export function saveRecoveryState(json: string, fileName: string): void {
  try {
    const state: RecoveryState = { json, timestamp: Date.now(), fileName };
    localStorage.setItem(RECOVERY_KEY, JSON.stringify(state));
  } catch { /* localStorage full or unavailable */ }
}

export function loadRecoveryState(): RecoveryState | null {
  try {
    const raw = localStorage.getItem(RECOVERY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      typeof parsed.json !== "string" ||
      typeof parsed.timestamp !== "number" ||
      typeof parsed.fileName !== "string"
    ) return null;
    return parsed as unknown as RecoveryState;
  } catch {
    return null;
  }
}

export function clearRecoveryState(): void {
  try {
    localStorage.removeItem(RECOVERY_KEY);
  } catch { /* ignore */ }
}

// ── Dual-write (localStorage + plugin-store) ─────────────────

export function saveSettings<T>(settings: T): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch { /* localStorage full or unavailable */ }
  getStore().then(s => s?.set(SETTINGS_KEY, settings)).catch(() => {});
}

export function saveRecentFiles(files: RecentFileEntry[]): void {
  const capped = files.slice(0, MAX_RECENT_FILES);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(capped));
  } catch { /* ignore */ }
  getStore().then(s => s?.set(RECENT_KEY, capped)).catch(() => {});
}

export function addRecentFile(path: string, existing: RecentFileEntry[]): RecentFileEntry[] {
  const filtered = existing.filter(f => f.path !== path);
  const entry: RecentFileEntry = {
    path,
    name: path.split(/[\\/]/).pop() ?? path,
    lastModified: Date.now(),
  };
  return [entry, ...filtered].slice(0, MAX_RECENT_FILES);
}

// ── Hydration (restore after NSIS update wipes localStorage) ──

export async function hydrateFromPersistence() {
  try {
    const store = await getStore();
    if (!store) return; // Tauri not available
    let needsReInit = false;

    // Restore settings from plugin-store if localStorage was wiped
    if (!localStorage.getItem(SETTINGS_KEY)) {
      const settings = await store.get<Record<string, unknown>>(SETTINGS_KEY);
      if (settings) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        needsReInit = true;
      }
    }

    if (!localStorage.getItem(RECENT_KEY)) {
      const recent = await store.get<RecentFileEntry[]>(RECENT_KEY);
      if (recent) {
        localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
        needsReInit = true;
      }
    }

    // If we restored data, re-run store init to pick up recovered settings
    if (needsReInit) {
      const { useAppStore } = await import("./appStore");
      useAppStore.getState().init();
    }

    // Mirror current localStorage to plugin-store for future recovery
    const settingsRaw = localStorage.getItem(SETTINGS_KEY);
    if (settingsRaw) {
      try { await store.set(SETTINGS_KEY, JSON.parse(settingsRaw)); } catch {}
    }
    const recentRaw = localStorage.getItem(RECENT_KEY);
    if (recentRaw) {
      try { await store.set(RECENT_KEY, JSON.parse(recentRaw)); } catch {}
    }
  } catch { /* non-fatal */ }
}
