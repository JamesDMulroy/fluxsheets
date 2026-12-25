// FluxSheets Macro Engine — record, replay, and script macros

export interface MacroStep {
  id: string;
  action: string;
  params: Record<string, unknown>;
  timestamp: number;
}

export interface Macro {
  id: string;
  name: string;
  description: string;
  steps: MacroStep[];
  createdAt: number;
  updatedAt: number;
  /** Keyboard shortcut binding, e.g. "Ctrl+Shift+1" */
  shortcut?: string;
  /** Category for organization */
  category?: string;
}

/** Playback speed multiplier (1 = normal 50ms delay, 0 = instant) */
export type PlaybackSpeed = 0 | 0.25 | 0.5 | 1 | 2 | 5;

let stepCounter = 0;

export function createStep(action: string, params: Record<string, unknown>): MacroStep {
  return {
    id: `step_${Date.now()}_${stepCounter++}`,
    action,
    params,
    timestamp: Date.now(),
  };
}

export function createMacro(name: string, steps: MacroStep[], description = ""): Macro {
  return {
    id: `macro_${Date.now()}`,
    name,
    description,
    steps,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

const STORAGE_KEY = "fluxsheets_macros";

export function saveMacros(macros: Macro[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(macros));
  } catch {
    // ignore quota errors
  }
}

export function loadMacros(): Macro[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Macro[];
  } catch {
    return [];
  }
}

/** Serialize a macro to a human-readable script */
export function macroToScript(macro: Macro): string {
  return macro.steps.map(step => {
    const args = Object.entries(step.params)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(" ");
    return args ? `${step.action} ${args}` : step.action;
  }).join("\n");
}

/** Parse a simple script back to macro steps */
export function scriptToSteps(script: string): MacroStep[] {
  const lines = script.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  return lines.map(line => {
    const parts = line.match(/^(\S+)\s*(.*)?$/);
    if (!parts) return createStep("noop", {});
    const action = parts[1];
    const argsStr = parts[2] || "";
    const params: Record<string, unknown> = {};

    // Parse key=value pairs
    const kvRegex = /(\w+)=("(?:[^"\\]|\\.)*"|\S+)/g;
    let match: RegExpExecArray | null;
    while ((match = kvRegex.exec(argsStr)) !== null) {
      try {
        params[match[1]] = JSON.parse(match[2]);
      } catch {
        params[match[1]] = match[2];
      }
    }

    // If no key=value pairs, treat remaining as positional "value"
    if (Object.keys(params).length === 0 && argsStr) {
      try {
        params.value = JSON.parse(argsStr);
      } catch {
        params.value = argsStr;
      }
    }

    return createStep(action, params);
  });
}

/** Known recordable actions with human-readable descriptions */
export const ACTION_LABELS: Record<string, string> = {
  setCellValue: "Set Cell Value",
  setCellFormula: "Set Formula",
  applyStyle: "Apply Style",
  insertRows: "Insert Rows",
  deleteRows: "Delete Rows",
  insertCols: "Insert Columns",
  deleteCols: "Delete Columns",
  sortColumn: "Sort Column",
  clearFormat: "Clear Format",
  setFrozenRows: "Freeze Rows",
  setFrozenCols: "Freeze Columns",
  addChart: "Add Chart",
  copy: "Copy",
  cut: "Cut",
  paste: "Paste",
  deleteCells: "Delete Cells",
  resizeCol: "Resize Column",
  resizeRow: "Resize Row",
  addSheet: "Add Sheet",
  deleteSheet: "Delete Sheet",
  renameSheet: "Rename Sheet",
  setActive: "Navigate to Cell",
  mergeCells: "Merge Cells",
  unmergeCells: "Unmerge Cells",
  setCellComment: "Set Comment",
  removeCellComment: "Remove Comment",
  setCellHyperlink: "Set Hyperlink",
  removeCellHyperlink: "Remove Hyperlink",
  setCellImage: "Set Cell Image",
  removeCellImage: "Remove Cell Image",
  setSheetTabColor: "Set Tab Color",
  defineNamedRange: "Define Named Range",
  removeNamedRange: "Remove Named Range",
  pasteValuesOnly: "Paste Values",
  pasteFormatOnly: "Paste Format",
  pasteTransposed: "Paste Transposed",
  textToColumns: "Text to Columns",
  addConditionalFormat: "Add Conditional Format",
  addValidationRule: "Add Validation Rule",
};

/** Action icons (lucide icon names) for display */
export const ACTION_ICONS: Record<string, string> = {
  setCellValue: "type",
  setCellFormula: "function-square",
  applyStyle: "paintbrush",
  insertRows: "rows",
  deleteRows: "trash-2",
  insertCols: "columns",
  deleteCols: "trash-2",
  sortColumn: "arrow-up-down",
  clearFormat: "eraser",
  mergeCells: "square",
  unmergeCells: "grid",
  copy: "copy",
  cut: "scissors",
  paste: "clipboard",
  setActive: "navigation",
};

/** Export a single macro as a JSON string */
export function exportMacroJson(macro: Macro): string {
  return JSON.stringify(macro, null, 2);
}

/** Import a macro from a JSON string. Returns null if invalid. */
export function importMacroJson(json: string): Macro | null {
  try {
    const data = JSON.parse(json);
    if (!data || typeof data.name !== "string" || !Array.isArray(data.steps)) return null;
    // Assign new IDs to avoid collisions
    const macro: Macro = {
      id: `macro_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: data.name,
      description: data.description ?? "",
      steps: (data.steps as MacroStep[]).map((s, i) => ({
        id: `step_${Date.now()}_${i}`,
        action: s.action,
        params: s.params ?? {},
        timestamp: s.timestamp ?? Date.now(),
      })),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      shortcut: data.shortcut,
      category: data.category,
    };
    return macro;
  } catch {
    return null;
  }
}

/** Export the entire macro library as a JSON string */
export function exportLibraryJson(macroList: Macro[]): string {
  return JSON.stringify({ version: 1, macros: macroList }, null, 2);
}

/** Import a macro library from JSON. Returns imported macros or empty array. */
export function importLibraryJson(json: string): Macro[] {
  try {
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.macros)) return [];
    return data.macros
      .map((m: unknown) => importMacroJson(JSON.stringify(m)))
      .filter((m: Macro | null): m is Macro => m !== null);
  } catch {
    return [];
  }
}

/** Get the delay in ms between steps for a given playback speed */
export function getPlaybackDelay(speed: PlaybackSpeed): number {
  if (speed === 0) return 0;
  return Math.round(50 / speed);
}
