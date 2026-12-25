/**
 * Accessibility Engine — Screen reader support, keyboard navigation, and
 * high-contrast mode for spreadsheet interaction.
 *
 * Provides ARIA live region announcements for cell focus/edits, full
 * keyboard-only navigation with region jumping, high-contrast theme
 * generation, focus-trap management for dialogs, reduced-motion support,
 * cell reading order configuration, and accessibility audit reporting.
 * Designed per WCAG 2.2 AA and WAI-ARIA 1.2 grid pattern.
 */

// ── Types ──

/** Severity of an accessibility issue */
export type A11ySeverity = 'error' | 'warning' | 'info';

/** Category of accessibility issue */
export type A11yCategory =
  | 'contrast'
  | 'missing-label'
  | 'missing-alt'
  | 'keyboard-trap'
  | 'focus-order'
  | 'reading-order'
  | 'color-only'
  | 'text-size'
  | 'animation'
  | 'structure';

/** A detected accessibility issue */
export interface A11yIssue {
  id: string;
  category: A11yCategory;
  severity: A11ySeverity;
  /** Cell key or element identifier where issue was found */
  location: string;
  /** Human-readable description */
  message: string;
  /** WCAG success criterion reference */
  wcagRef: string;
  /** Suggested fix */
  suggestion: string;
  /** Whether the issue has been dismissed */
  dismissed: boolean;
}

/** Navigation direction for keyboard movement */
export type NavDirection = 'up' | 'down' | 'left' | 'right';

/** Navigation jump target */
export type NavJumpTarget =
  | 'cell-start'      // Ctrl+Home — A1
  | 'cell-end'        // Ctrl+End — last used cell
  | 'row-start'       // Home — column A of current row
  | 'row-end'         // End — last used column of current row
  | 'data-region'     // Ctrl+Arrow — jump to edge of data region
  | 'next-sheet'      // Ctrl+PageDown
  | 'prev-sheet'      // Ctrl+PageUp
  | 'next-blank'      // jump to next blank cell in direction
  | 'prev-blank';     // jump to previous blank cell in direction

/** A cell position */
export interface CellPosition {
  row: number;
  col: number;
}

/** Region boundary for keyboard navigation */
export interface DataRegion {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

/** Focus mode — determines how Tab key behaves */
export type FocusMode = 'cell-navigation' | 'toolbar-navigation' | 'dialog-trap';

/** Screen reader announcement urgency */
export type AnnouncePriority = 'polite' | 'assertive';

/** Queued announcement for screen reader */
export interface Announcement {
  id: string;
  text: string;
  priority: AnnouncePriority;
  timestamp: number;
}

/** High-contrast theme configuration */
export interface HighContrastTheme {
  name: string;
  /** Cell text color */
  textColor: string;
  /** Cell background */
  bgColor: string;
  /** Selected cell border */
  selectionBorderColor: string;
  /** Selected cell background */
  selectionBgColor: string;
  /** Grid lines */
  gridLineColor: string;
  /** Header background */
  headerBgColor: string;
  /** Header text */
  headerTextColor: string;
  /** Focus indicator color */
  focusColor: string;
  /** Frozen pane separator */
  freezeLineColor: string;
  /** Link color */
  linkColor: string;
  /** Error text color */
  errorColor: string;
  /** Comment indicator color */
  commentColor: string;
}

/** Keyboard shortcut binding */
export interface KeyBinding {
  id: string;
  /** Key combination string (e.g., "Ctrl+Home", "Alt+F1") */
  keys: string;
  /** Action identifier */
  action: string;
  /** Human-readable description */
  description: string;
  /** Whether this binding is active */
  enabled: boolean;
  /** Context in which this binding applies */
  context: FocusMode | 'global';
}

/** Reading order configuration */
export type ReadingOrder = 'row-first' | 'column-first';

/** Accessibility preferences */
export interface A11yPreferences {
  /** Enable screen reader announcements */
  announceEnabled: boolean;
  /** Announce cell coordinates on focus */
  announceCellPosition: boolean;
  /** Announce cell content on focus */
  announceCellContent: boolean;
  /** Announce cell formulas on focus */
  announceCellFormula: boolean;
  /** Announce data validation constraints */
  announceValidation: boolean;
  /** Announce conditional formatting */
  announceFormatting: boolean;
  /** Enable high-contrast mode */
  highContrastEnabled: boolean;
  /** Active high-contrast theme name */
  highContrastTheme: string;
  /** Enable reduced-motion mode */
  reducedMotion: boolean;
  /** Enable large cursor */
  largeCursor: boolean;
  /** Cursor size multiplier */
  cursorScale: number;
  /** Minimum font size for cells */
  minFontSize: number;
  /** Reading order */
  readingOrder: ReadingOrder;
  /** Focus mode */
  focusMode: FocusMode;
  /** Enable auditory feedback for errors */
  soundFeedback: boolean;
  /** Tab key navigation direction (true = move to next cell, false = cycle UI elements) */
  tabNavigatesCells: boolean;
  /** Enter key direction after editing */
  enterDirection: NavDirection;
}

/** Audit report for a sheet's accessibility */
export interface A11yAuditReport {
  sheetId: string;
  timestamp: number;
  issues: A11yIssue[];
  score: number;
  summary: {
    errors: number;
    warnings: number;
    infos: number;
    passed: number;
    totalChecks: number;
  };
}

// ── State ──

const announcements: Announcement[] = [];
const announcementHistory: Announcement[] = [];
const issues = new Map<string, A11yIssue>();
const keyBindings = new Map<string, KeyBinding>();
const highContrastThemes = new Map<string, HighContrastTheme>();
const focusStack: FocusMode[] = [];

let idCounter = 0;
let currentFocusMode: FocusMode = 'cell-navigation';
let currentPosition: CellPosition = { row: 0, col: 0 };
let maxAnnouncementHistory = 200;

let preferences: A11yPreferences = {
  announceEnabled: true,
  announceCellPosition: true,
  announceCellContent: true,
  announceCellFormula: false,
  announceValidation: true,
  announceFormatting: false,
  highContrastEnabled: false,
  highContrastTheme: 'high-contrast-dark',
  reducedMotion: false,
  largeCursor: false,
  cursorScale: 1.0,
  minFontSize: 11,
  readingOrder: 'row-first',
  focusMode: 'cell-navigation',
  soundFeedback: false,
  tabNavigatesCells: true,
  enterDirection: 'down',
};

// ── ID Generation ──

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${++idCounter}`;
}

// ── Built-in Themes ──

function initBuiltInThemes(): void {
  if (highContrastThemes.size > 0) return;

  highContrastThemes.set('high-contrast-dark', {
    name: 'High Contrast Dark',
    textColor: '#ffffff',
    bgColor: '#000000',
    selectionBorderColor: '#ffff00',
    selectionBgColor: '#003366',
    gridLineColor: '#666666',
    headerBgColor: '#1a1a1a',
    headerTextColor: '#ffffff',
    focusColor: '#ff6600',
    freezeLineColor: '#ff0000',
    linkColor: '#66ccff',
    errorColor: '#ff4444',
    commentColor: '#ffcc00',
  });

  highContrastThemes.set('high-contrast-light', {
    name: 'High Contrast Light',
    textColor: '#000000',
    bgColor: '#ffffff',
    selectionBorderColor: '#0000ff',
    selectionBgColor: '#ccddff',
    gridLineColor: '#333333',
    headerBgColor: '#e0e0e0',
    headerTextColor: '#000000',
    focusColor: '#cc0000',
    freezeLineColor: '#cc0000',
    linkColor: '#0000cc',
    errorColor: '#cc0000',
    commentColor: '#996600',
  });

  highContrastThemes.set('yellow-on-black', {
    name: 'Yellow on Black',
    textColor: '#ffff00',
    bgColor: '#000000',
    selectionBorderColor: '#00ff00',
    selectionBgColor: '#333300',
    gridLineColor: '#555500',
    headerBgColor: '#1a1a00',
    headerTextColor: '#ffff00',
    focusColor: '#00ff00',
    freezeLineColor: '#ff0000',
    linkColor: '#00ffff',
    errorColor: '#ff6600',
    commentColor: '#ff00ff',
  });
}

// ── Built-in Key Bindings ──

function initDefaultBindings(): void {
  if (keyBindings.size > 0) return;

  const defaults: Array<[string, string, string, FocusMode | 'global']> = [
    ['Ctrl+Home', 'nav-cell-start', 'Move to cell A1', 'cell-navigation'],
    ['Ctrl+End', 'nav-cell-end', 'Move to last used cell', 'cell-navigation'],
    ['Home', 'nav-row-start', 'Move to start of row', 'cell-navigation'],
    ['End', 'nav-row-end', 'Move to end of row', 'cell-navigation'],
    ['Ctrl+ArrowUp', 'nav-data-up', 'Jump to top of data region', 'cell-navigation'],
    ['Ctrl+ArrowDown', 'nav-data-down', 'Jump to bottom of data region', 'cell-navigation'],
    ['Ctrl+ArrowLeft', 'nav-data-left', 'Jump to left of data region', 'cell-navigation'],
    ['Ctrl+ArrowRight', 'nav-data-right', 'Jump to right of data region', 'cell-navigation'],
    ['Ctrl+PageDown', 'nav-next-sheet', 'Move to next sheet', 'global'],
    ['Ctrl+PageUp', 'nav-prev-sheet', 'Move to previous sheet', 'global'],
    ['F2', 'edit-cell', 'Edit current cell', 'cell-navigation'],
    ['Escape', 'cancel-edit', 'Cancel editing / close dialog', 'global'],
    ['Alt+F1', 'announce-cell', 'Read current cell aloud', 'cell-navigation'],
    ['Alt+F2', 'announce-position', 'Read current position aloud', 'cell-navigation'],
    ['Ctrl+Shift+A', 'toggle-accessibility', 'Toggle accessibility panel', 'global'],
    ['Ctrl+Shift+H', 'toggle-high-contrast', 'Toggle high contrast mode', 'global'],
    ['Alt+Enter', 'newline-in-cell', 'Insert newline in cell', 'cell-navigation'],
    ['Ctrl+Space', 'select-column', 'Select entire column', 'cell-navigation'],
    ['Shift+Space', 'select-row', 'Select entire row', 'cell-navigation'],
    ['Ctrl+Shift+End', 'select-to-end', 'Extend selection to last used cell', 'cell-navigation'],
  ];

  for (const [keys, action, description, context] of defaults) {
    const binding: KeyBinding = {
      id: genId('kb'),
      keys,
      action,
      description,
      enabled: true,
      context,
    };
    keyBindings.set(binding.id, binding);
  }
}

// ── Preferences ──

/** Get current accessibility preferences */
export function getPreferences(): A11yPreferences {
  return { ...preferences };
}

/** Update accessibility preferences */
export function setPreferences(updates: Partial<A11yPreferences>): A11yPreferences {
  preferences = { ...preferences, ...updates };
  return { ...preferences };
}

/** Reset preferences to defaults */
export function resetPreferences(): A11yPreferences {
  preferences = {
    announceEnabled: true,
    announceCellPosition: true,
    announceCellContent: true,
    announceCellFormula: false,
    announceValidation: true,
    announceFormatting: false,
    highContrastEnabled: false,
    highContrastTheme: 'high-contrast-dark',
    reducedMotion: false,
    largeCursor: false,
    cursorScale: 1.0,
    minFontSize: 11,
    readingOrder: 'row-first',
    focusMode: 'cell-navigation',
    soundFeedback: false,
    tabNavigatesCells: true,
    enterDirection: 'down',
  };
  return { ...preferences };
}

// ── Announcements (Screen Reader) ──

/** Queue an announcement for screen readers */
export function announce(text: string, priority: AnnouncePriority = 'polite'): Announcement {
  const ann: Announcement = {
    id: genId('ann'),
    text,
    priority,
    timestamp: Date.now(),
  };
  announcements.push(ann);
  announcementHistory.push(ann);

  // Trim history
  if (announcementHistory.length > maxAnnouncementHistory) {
    announcementHistory.splice(0, announcementHistory.length - maxAnnouncementHistory);
  }

  return ann;
}

/** Consume all pending announcements (called by UI to update ARIA live region) */
export function consumeAnnouncements(): Announcement[] {
  const pending = [...announcements];
  announcements.length = 0;
  return pending;
}

/** Get recent announcement history */
export function getAnnouncementHistory(limit = 50): Announcement[] {
  return announcementHistory.slice(-limit);
}

/** Set max announcement history size */
export function setMaxAnnouncementHistory(max: number): void {
  maxAnnouncementHistory = max;
}

/** Build an announcement string for a cell focus event */
export function buildCellAnnouncement(
  row: number,
  _col: number,
  colLabel: string,
  value: string | null,
  formula: string | null,
  validation: string | null,
  formatting: string | null,
): string {
  const parts: string[] = [];

  if (preferences.announceCellPosition) {
    parts.push(`${colLabel}${row + 1}`);
  }

  if (preferences.announceCellContent) {
    if (value !== null && value !== '') {
      parts.push(value);
    } else {
      parts.push('empty');
    }
  }

  if (preferences.announceCellFormula && formula) {
    parts.push(`formula: ${formula}`);
  }

  if (preferences.announceValidation && validation) {
    parts.push(`validation: ${validation}`);
  }

  if (preferences.announceFormatting && formatting) {
    parts.push(`format: ${formatting}`);
  }

  return parts.join(', ');
}

/** Announce a cell focus change */
export function announceCellFocus(
  row: number,
  col: number,
  colLabel: string,
  value: string | null,
  formula?: string | null,
  validation?: string | null,
  formatting?: string | null,
): Announcement | null {
  if (!preferences.announceEnabled) return null;

  const text = buildCellAnnouncement(
    row, col, colLabel,
    value, formula ?? null, validation ?? null, formatting ?? null,
  );
  return announce(text, 'polite');
}

/** Announce an action or status change */
export function announceAction(text: string): Announcement | null {
  if (!preferences.announceEnabled) return null;
  return announce(text, 'assertive');
}

// ── Navigation ──

/** Get the current focus position */
export function getCurrentPosition(): CellPosition {
  return { ...currentPosition };
}

/** Set the current focus position */
export function setCurrentPosition(pos: CellPosition): void {
  currentPosition = { ...pos };
}

/** Calculate the next cell position after a directional move */
export function calculateMove(
  current: CellPosition,
  direction: NavDirection,
  maxRow: number,
  maxCol: number,
): CellPosition {
  const next = { ...current };
  switch (direction) {
    case 'up':
      next.row = Math.max(0, current.row - 1);
      break;
    case 'down':
      next.row = Math.min(maxRow, current.row + 1);
      break;
    case 'left':
      next.col = Math.max(0, current.col - 1);
      break;
    case 'right':
      next.col = Math.min(maxCol, current.col + 1);
      break;
  }
  return next;
}

/** Calculate a jump navigation (Ctrl+Arrow, Home, End, etc.) */
export function calculateJump(
  current: CellPosition,
  target: NavJumpTarget,
  direction: NavDirection | null,
  maxRow: number,
  maxCol: number,
  isNonEmpty: (row: number, col: number) => boolean,
): CellPosition {
  switch (target) {
    case 'cell-start':
      return { row: 0, col: 0 };
    case 'cell-end':
      return { row: maxRow, col: maxCol };
    case 'row-start':
      return { row: current.row, col: 0 };
    case 'row-end':
      return { row: current.row, col: maxCol };

    case 'data-region': {
      if (!direction) return current;
      return jumpToDataEdge(current, direction, maxRow, maxCol, isNonEmpty);
    }

    case 'next-blank': {
      if (!direction) return current;
      return jumpToNextBlank(current, direction, maxRow, maxCol, isNonEmpty);
    }

    case 'prev-blank': {
      if (!direction) return current;
      const reverseDir = reverseDirection(direction);
      return jumpToNextBlank(current, reverseDir, maxRow, maxCol, isNonEmpty);
    }

    case 'next-sheet':
    case 'prev-sheet':
      // Sheet switching is handled by the UI layer; return current position
      return current;
  }
}

function jumpToDataEdge(
  current: CellPosition,
  direction: NavDirection,
  maxRow: number,
  maxCol: number,
  isNonEmpty: (row: number, col: number) => boolean,
): CellPosition {
  const dr = direction === 'down' ? 1 : direction === 'up' ? -1 : 0;
  const dc = direction === 'right' ? 1 : direction === 'left' ? -1 : 0;

  let r = current.row;
  let c = current.col;
  const startNonEmpty = isNonEmpty(r, c);

  if (startNonEmpty) {
    // Move until we hit an empty cell or boundary, then go back one
    while (true) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > maxRow || nc < 0 || nc > maxCol) break;
      if (!isNonEmpty(nr, nc)) break;
      r = nr;
      c = nc;
    }
  } else {
    // Move until we hit a non-empty cell or boundary
    while (true) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > maxRow || nc < 0 || nc > maxCol) {
        r = nr < 0 ? 0 : nr > maxRow ? maxRow : nr;
        c = nc < 0 ? 0 : nc > maxCol ? maxCol : nc;
        break;
      }
      r = nr;
      c = nc;
      if (isNonEmpty(r, c)) break;
    }
  }

  return { row: r, col: c };
}

function jumpToNextBlank(
  current: CellPosition,
  direction: NavDirection,
  maxRow: number,
  maxCol: number,
  isNonEmpty: (row: number, col: number) => boolean,
): CellPosition {
  const dr = direction === 'down' ? 1 : direction === 'up' ? -1 : 0;
  const dc = direction === 'right' ? 1 : direction === 'left' ? -1 : 0;

  let r = current.row + dr;
  let c = current.col + dc;

  while (r >= 0 && r <= maxRow && c >= 0 && c <= maxCol) {
    if (!isNonEmpty(r, c)) return { row: r, col: c };
    r += dr;
    c += dc;
  }

  return current;
}

function reverseDirection(dir: NavDirection): NavDirection {
  switch (dir) {
    case 'up': return 'down';
    case 'down': return 'up';
    case 'left': return 'right';
    case 'right': return 'left';
  }
}

/** Get the next cell in reading order after the current position */
export function getNextInReadingOrder(
  current: CellPosition,
  maxRow: number,
  maxCol: number,
): CellPosition {
  if (preferences.readingOrder === 'row-first') {
    if (current.col < maxCol) return { row: current.row, col: current.col + 1 };
    if (current.row < maxRow) return { row: current.row + 1, col: 0 };
    return current;
  } else {
    if (current.row < maxRow) return { row: current.row + 1, col: current.col };
    if (current.col < maxCol) return { row: 0, col: current.col + 1 };
    return current;
  }
}

/** Get the previous cell in reading order */
export function getPrevInReadingOrder(
  current: CellPosition,
  maxRow: number,
  maxCol: number,
): CellPosition {
  if (preferences.readingOrder === 'row-first') {
    if (current.col > 0) return { row: current.row, col: current.col - 1 };
    if (current.row > 0) return { row: current.row - 1, col: maxCol };
    return current;
  } else {
    if (current.row > 0) return { row: current.row - 1, col: current.col };
    if (current.col > 0) return { row: maxRow, col: current.col - 1 };
    return current;
  }
}

// ── Focus Mode ──

/** Get the current focus mode */
export function getFocusMode(): FocusMode {
  return currentFocusMode;
}

/** Set the focus mode (pushes previous onto stack) */
export function pushFocusMode(mode: FocusMode): void {
  focusStack.push(currentFocusMode);
  currentFocusMode = mode;
}

/** Restore the previous focus mode from the stack */
export function popFocusMode(): FocusMode {
  const prev = focusStack.pop();
  if (prev !== undefined) {
    currentFocusMode = prev;
  }
  return currentFocusMode;
}

// ── High Contrast Themes ──

/** Get all available high-contrast themes */
export function getHighContrastThemes(): HighContrastTheme[] {
  initBuiltInThemes();
  return [...highContrastThemes.values()];
}

/** Get a specific theme by name */
export function getHighContrastTheme(name: string): HighContrastTheme | null {
  initBuiltInThemes();
  return highContrastThemes.get(name) ?? null;
}

/** Register a custom high-contrast theme */
export function registerHighContrastTheme(theme: HighContrastTheme): void {
  highContrastThemes.set(theme.name, theme);
}

/** Get the currently active high-contrast theme (or null if disabled) */
export function getActiveHighContrastTheme(): HighContrastTheme | null {
  if (!preferences.highContrastEnabled) return null;
  initBuiltInThemes();
  return highContrastThemes.get(preferences.highContrastTheme) ?? null;
}

/** Generate CSS custom properties from a high-contrast theme */
export function generateThemeCssVars(theme: HighContrastTheme): Map<string, string> {
  const vars = new Map<string, string>();
  vars.set('--fs-hc-text', theme.textColor);
  vars.set('--fs-hc-bg', theme.bgColor);
  vars.set('--fs-hc-selection-border', theme.selectionBorderColor);
  vars.set('--fs-hc-selection-bg', theme.selectionBgColor);
  vars.set('--fs-hc-grid', theme.gridLineColor);
  vars.set('--fs-hc-header-bg', theme.headerBgColor);
  vars.set('--fs-hc-header-text', theme.headerTextColor);
  vars.set('--fs-hc-focus', theme.focusColor);
  vars.set('--fs-hc-freeze', theme.freezeLineColor);
  vars.set('--fs-hc-link', theme.linkColor);
  vars.set('--fs-hc-error', theme.errorColor);
  vars.set('--fs-hc-comment', theme.commentColor);
  return vars;
}

// ── Key Bindings ──

/** Get all key bindings */
export function getKeyBindings(): KeyBinding[] {
  initDefaultBindings();
  return [...keyBindings.values()];
}

/** Find key bindings matching a key combination */
export function findBinding(keys: string, context?: FocusMode): KeyBinding | null {
  initDefaultBindings();
  for (const binding of keyBindings.values()) {
    if (!binding.enabled) continue;
    if (binding.keys !== keys) continue;
    if (binding.context !== 'global' && context !== undefined && binding.context !== context) continue;
    return binding;
  }
  return null;
}

/** Register or update a key binding */
export function setKeyBinding(keys: string, action: string, description: string, context: FocusMode | 'global' = 'global'): KeyBinding {
  initDefaultBindings();
  // Check for existing binding with same keys and context
  for (const [id, binding] of keyBindings) {
    if (binding.keys === keys && binding.context === context) {
      binding.action = action;
      binding.description = description;
      return binding;
    }
    void id;
  }
  const binding: KeyBinding = {
    id: genId('kb'),
    keys,
    action,
    description,
    enabled: true,
    context,
  };
  keyBindings.set(binding.id, binding);
  return binding;
}

/** Enable or disable a key binding */
export function toggleKeyBinding(bindingId: string, enabled: boolean): boolean {
  const binding = keyBindings.get(bindingId);
  if (!binding) return false;
  binding.enabled = enabled;
  return true;
}

// ── Accessibility Audit ──

/** Check WCAG contrast ratio between two hex colors */
export function contrastRatio(hex1: string, hex2: string): number {
  const lum1 = relativeLuminance(hex1);
  const lum2 = relativeLuminance(hex2);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  const [r, g, b] = rgb.map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return [r, g, b];
}

/** Run accessibility audit on cell styles */
export function isLargeText(fontSize: number): boolean {
  // Cell font sizes are points: WCAG large text is 18 pt (bold weight is not tracked here).
  return fontSize >= 18;
}

export function auditCellContrast(
  sheetId: string,
  cells: Map<string, { textColor?: string; bgColor?: string; fontSize?: number }>,
  defaultBg: string,
  defaultText: string,
): A11yIssue[] {
  const found: A11yIssue[] = [];

  for (const [cellKey, style] of cells) {
    const text = style.textColor ?? defaultText;
    const bg = style.bgColor ?? defaultBg;
    const fontSize = style.fontSize ?? 11;

    const ratio = contrastRatio(text, bg);
    const largeText = isLargeText(fontSize);
    const threshold = largeText ? 3.0 : 4.5;

    if (ratio < threshold) {
      const issue: A11yIssue = {
        id: genId('issue'),
        category: 'contrast',
        severity: ratio < 2.0 ? 'error' : 'warning',
        location: `${sheetId}:${cellKey}`,
        message: `Contrast ratio ${ratio.toFixed(2)}:1 is below the ${threshold}:1 minimum for ${largeText ? 'large' : 'normal'} text`,
        wcagRef: 'WCAG 1.4.3 (AA)',
        suggestion: `Increase contrast between text color ${text} and background ${bg}`,
        dismissed: false,
      };
      issues.set(issue.id, issue);
      found.push(issue);
    }
  }

  return found;
}

/** Generate a full audit report for a sheet */
export function generateAuditReport(
  sheetId: string,
  cells: Map<string, { textColor?: string; bgColor?: string; fontSize?: number; value?: string; hyperlink?: string }>,
  defaultBg: string,
  defaultText: string,
): A11yAuditReport {
  const allIssues: A11yIssue[] = [];
  let passed = 0;
  let totalChecks = 0;

  // Check contrast for all cells with custom styles
  const contrastCells = new Map<string, { textColor?: string; bgColor?: string; fontSize?: number }>();
  for (const [key, cell] of cells) {
    if (cell.textColor || cell.bgColor) {
      contrastCells.set(key, cell);
    }
  }
  totalChecks += contrastCells.size;
  const contrastIssues = auditCellContrast(sheetId, contrastCells, defaultBg, defaultText);
  allIssues.push(...contrastIssues);
  passed += contrastCells.size - contrastIssues.length;

  // Check for missing alt text on linked content
  for (const [cellKey, cell] of cells) {
    if (cell.hyperlink) {
      totalChecks++;
      if (!cell.value || cell.value.trim() === '') {
        const issue: A11yIssue = {
          id: genId('issue'),
          category: 'missing-label',
          severity: 'warning',
          location: `${sheetId}:${cellKey}`,
          message: 'Hyperlinked cell has no descriptive text',
          wcagRef: 'WCAG 2.4.4 (AA)',
          suggestion: 'Add descriptive text that indicates the link destination',
          dismissed: false,
        };
        issues.set(issue.id, issue);
        allIssues.push(issue);
      } else {
        passed++;
      }
    }
  }

  const errors = allIssues.filter(i => i.severity === 'error').length;
  const warnings = allIssues.filter(i => i.severity === 'warning').length;
  const infos = allIssues.filter(i => i.severity === 'info').length;

  // Score: 100 if no issues, deduct for errors/warnings
  const score = totalChecks > 0
    ? Math.max(0, Math.round((passed / totalChecks) * 100))
    : 100;

  return {
    sheetId,
    timestamp: Date.now(),
    issues: allIssues,
    score,
    summary: { errors, warnings, infos, passed, totalChecks },
  };
}

/** Get all tracked accessibility issues */
export function getIssues(): A11yIssue[] {
  return [...issues.values()];
}

/** Dismiss an issue */
export function dismissIssue(issueId: string): boolean {
  const issue = issues.get(issueId);
  if (!issue) return false;
  issue.dismissed = true;
  return true;
}

/** Clear all tracked issues */
export function clearIssues(): void {
  issues.clear();
}

// ── Cleanup ──

/** Clear all accessibility engine state */
export function clearAll(): void {
  announcements.length = 0;
  announcementHistory.length = 0;
  issues.clear();
  keyBindings.clear();
  highContrastThemes.clear();
  focusStack.length = 0;
  currentFocusMode = 'cell-navigation';
  currentPosition = { row: 0, col: 0 };
  idCounter = 0;
}
