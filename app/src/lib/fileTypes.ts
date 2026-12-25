import type { FxsFile, FxsSheet, FxsCell, FxsChart, FxsConditionalFormat, FxsNamedRange, FxsPivotConfig, Sheet, Cell, CellStyle, ChartDefinition, ConditionalFormatRule, NamedRange, PivotTableConfig, SlicerConfig, Scenario } from "../types";
import type { ImportQueryDefinition } from "./dataImport";
import { cellKey, mapToRecord, recordToMap } from "./cellUtils";
import { migrateLegacyDates } from "./legacyDates";

/** Serialize sheet data to .fxs JSON format */
export function serializeToFxs(
  sheets: Sheet[],
  styles: CellStyle[],
  activeSheetIndex: number,
  pivotConfigs?: PivotTableConfig[],
  slicers?: SlicerConfig[],
  scenarios?: Scenario[],
  importQueries?: ImportQueryDefinition[],
): FxsFile {
  const fxs: FxsFile = {
    version: 1,
    sheets: sheets.map(serializeSheet),
    styles,
    activeSheetIndex,
  };
  if (pivotConfigs && pivotConfigs.length > 0) {
    fxs.pivotTables = pivotConfigs.map(serializePivotConfig);
  }
  if (slicers && slicers.length > 0) {
    fxs.slicers = slicers.map((slicer) => ({
      ...slicer,
      selectedValues: [...slicer.selectedValues],
      allValues: [...slicer.allValues],
    }));
  }
  if (scenarios && scenarios.length > 0) {
    fxs.scenarios = scenarios.map((scenario) => ({
      ...scenario,
      changingCells: { ...scenario.changingCells },
      resultCells: [...scenario.resultCells],
    }));
  }
  if (importQueries && importQueries.length > 0) {
    fxs.importQueries = importQueries.map((query) => ({
      ...query,
      steps: query.steps.map((step) => ({ ...step })),
    }));
  }
  return fxs;
}

function serializePivotConfig(config: PivotTableConfig): FxsPivotConfig {
  return {
    id: config.id,
    sourceRange: config.sourceRange,
    rows: config.rows,
    columns: config.columns,
    values: config.values,
    filters: config.filters,
    targetSheetId: config.targetSheetId,
    layoutMode: config.layoutMode,
    calculatedValues: config.calculatedValues,
    calculatedItems: config.calculatedItems,
    showGrandTotal: config.showGrandTotal,
    showSubtotals: config.showSubtotals,
  };
}

function serializeSheet(sheet: Sheet): FxsSheet {
  const cells: Record<string, FxsCell> = {};
  for (const [key, cell] of sheet.cells) {
    const fxsCell: FxsCell = {};
    if (cell.value !== null) fxsCell.v = cell.value;
    if (cell.formula) fxsCell.f = cell.formula;
    if (cell.styleIndex != null) fxsCell.s = cell.styleIndex;
    if (cell.comment) fxsCell.c = cell.comment;
    if (cell.hyperlink) fxsCell.h = cell.hyperlink;
    if (cell.imageUrl) fxsCell.img = cell.imageUrl;
    if (cell.locked === false) fxsCell.l = false;
    cells[key] = fxsCell;
  }

  // Serialize charts
  let charts: Record<string, FxsChart> | undefined;
  if (sheet.charts && sheet.charts.size > 0) {
    charts = {};
    for (const [id, c] of sheet.charts) {
      charts[id] = {
        id: c.id, type: c.type, title: c.title,
        labelRange: c.labelRange ? { sr: c.labelRange.start.row, sc: c.labelRange.start.col, er: c.labelRange.end.row, ec: c.labelRange.end.col } : undefined,
        dataRanges: c.dataRanges.map(r => ({ sr: r.start.row, sc: r.start.col, er: r.end.row, ec: r.end.col })),
        seriesNames: c.seriesNames,
        x: c.position.x, y: c.position.y, w: c.size.width, h: c.size.height,
        showLegend: c.showLegend, showGridLines: c.showGridLines, colors: c.colors,
      };
    }
  }

  // Serialize conditional formats
  let conditionalFormats: FxsConditionalFormat[] | undefined;
  if (sheet.conditionalFormats && sheet.conditionalFormats.length > 0) {
    conditionalFormats = sheet.conditionalFormats.map(cf => ({
      id: cf.id, type: cf.type,
      range: { sr: cf.range.start.row, sc: cf.range.start.col, er: cf.range.end.row, ec: cf.range.end.col },
      value1: cf.value1, value2: cf.value2,
      style: cf.style, colorScale: cf.colorScale, dataBar: cf.dataBar, iconSet: cf.iconSet,
      priority: cf.priority, enabled: cf.enabled,
    }));
  }

  // Serialize named ranges
  let namedRanges: Record<string, FxsNamedRange> | undefined;
  if (sheet.namedRanges && sheet.namedRanges.size > 0) {
    namedRanges = {};
    for (const [name, nr] of sheet.namedRanges) {
      namedRanges[name] = {
        name: nr.name,
        range: { sr: nr.range.start.row, sc: nr.range.start.col, er: nr.range.end.row, ec: nr.range.end.col },
        sheetId: nr.sheetId,
        comment: nr.comment,
        formula: nr.formula,
      };
    }
  }

  return {
    id: sheet.id,
    name: sheet.name,
    cells,
    columns: mapToRecord(sheet.columns),
    rows: mapToRecord(sheet.rows),
    frozenRows: sheet.frozenRows,
    frozenCols: sheet.frozenCols,
    charts,
    conditionalFormats,
    validationRules: sheet.validationRules && sheet.validationRules.length > 0 ? sheet.validationRules : undefined,
    namedRanges,
    mergedCells: sheet.mergedCells && sheet.mergedCells.length > 0 ? sheet.mergedCells : undefined,
    protection: sheet.protection?.enabled ? sheet.protection : undefined,
    lockedCells: sheet.lockedCells && sheet.lockedCells.size > 0 ? Array.from(sheet.lockedCells) : undefined,
  };
}

/** Deserialize .fxs JSON to sheet data */
export function deserializeFromFxs(
  fxs: FxsFile
): {
  sheets: Sheet[];
  styles: CellStyle[];
  activeSheetIndex: number;
  pivotConfigs: PivotTableConfig[];
  slicers: SlicerConfig[];
  scenarios: Scenario[];
  importQueries: ImportQueryDefinition[];
} {
  return {
    sheets: fxs.sheets.map(deserializeSheet),
    styles: fxs.styles,
    activeSheetIndex: fxs.activeSheetIndex,
    pivotConfigs: (fxs.pivotTables ?? []).map(deserializePivotConfig),
    slicers: (fxs.slicers ?? []).map((slicer) => ({
      ...slicer,
      selectedValues: [...(slicer.selectedValues ?? [])],
      allValues: [...(slicer.allValues ?? [])],
    })),
    scenarios: (fxs.scenarios ?? []).map((scenario) => ({
      ...scenario,
      changingCells: { ...scenario.changingCells },
      resultCells: [...(scenario.resultCells ?? [])],
    })),
    importQueries: (fxs.importQueries ?? []).map((query) => ({
      ...query,
      steps: (query.steps ?? []).map((step) => ({ ...step })),
    })),
  };
}

function deserializePivotConfig(fxs: FxsPivotConfig): PivotTableConfig {
  return {
    id: fxs.id,
    sourceRange: fxs.sourceRange,
    rows: fxs.rows,
    columns: fxs.columns,
    values: fxs.values,
    filters: fxs.filters,
    targetSheetId: fxs.targetSheetId,
    layoutMode: fxs.layoutMode,
    calculatedValues: fxs.calculatedValues,
    calculatedItems: fxs.calculatedItems,
    showGrandTotal: fxs.showGrandTotal,
    showSubtotals: fxs.showSubtotals,
  };
}

function deserializeSheet(fxsSheet: FxsSheet): Sheet {
  const cells = new Map<string, Cell>();
  // Guard against older / malformed files lacking `cells`
  const rawCells = fxsSheet.cells ?? {};
  for (const [key, fxsCell] of Object.entries(rawCells)) {
    const cell: Cell = {
      value: fxsCell.v ?? null,
      formula: fxsCell.f,
      styleIndex: fxsCell.s,
      comment: fxsCell.c,
      hyperlink: fxsCell.h,
      imageUrl: fxsCell.img,
    };
    if (fxsCell.l === false) cell.locked = false;
    cells.set(key, cell);
  }

  // Deserialize charts
  const charts = new Map<string, ChartDefinition>();
  if (fxsSheet.charts) {
    for (const [id, fc] of Object.entries(fxsSheet.charts)) {
      charts.set(id, {
        id: fc.id, type: fc.type, title: fc.title,
        labelRange: fc.labelRange ? { start: { row: fc.labelRange.sr, col: fc.labelRange.sc }, end: { row: fc.labelRange.er, col: fc.labelRange.ec } } : undefined,
        dataRanges: fc.dataRanges.map(r => ({ start: { row: r.sr, col: r.sc }, end: { row: r.er, col: r.ec } })),
        seriesNames: fc.seriesNames,
        position: { x: fc.x, y: fc.y }, size: { width: fc.w, height: fc.h },
        showLegend: fc.showLegend, showGridLines: fc.showGridLines, colors: fc.colors,
      });
    }
  }

  // Deserialize conditional formats
  const conditionalFormats: ConditionalFormatRule[] = (fxsSheet.conditionalFormats || []).map(cf => ({
    id: cf.id, type: cf.type,
    range: { start: { row: cf.range.sr, col: cf.range.sc }, end: { row: cf.range.er, col: cf.range.ec } },
    value1: cf.value1, value2: cf.value2,
    style: cf.style, colorScale: cf.colorScale, dataBar: cf.dataBar, iconSet: cf.iconSet,
    priority: cf.priority, enabled: cf.enabled,
  }));

  // Deserialize named ranges
  let namedRanges: Map<string, NamedRange> | undefined;
  if (fxsSheet.namedRanges) {
    namedRanges = new Map();
    for (const [key, fnr] of Object.entries(fxsSheet.namedRanges)) {
      namedRanges.set(key, {
        name: fnr.name,
        range: { start: { row: fnr.range.sr, col: fnr.range.sc }, end: { row: fnr.range.er, col: fnr.range.ec } },
        sheetId: fnr.sheetId,
        comment: fnr.comment,
        formula: fnr.formula,
      });
    }
  }

  return {
    id: fxsSheet.id,
    name: fxsSheet.name,
    cells,
    columns: recordToMap((fxsSheet.columns ?? {}) as Record<string, { width: number }>),
    rows: recordToMap((fxsSheet.rows ?? {}) as Record<string, { height: number }>),
    frozenRows: fxsSheet.frozenRows ?? 0,
    frozenCols: fxsSheet.frozenCols ?? 0,
    charts,
    conditionalFormats: conditionalFormats.length > 0 ? conditionalFormats : undefined,
    validationRules: fxsSheet.validationRules,
    namedRanges,
    mergedCells: fxsSheet.mergedCells,
    protection: fxsSheet.protection,
    lockedCells: fxsSheet.lockedCells ? new Set(fxsSheet.lockedCells) : undefined,
  };
}

/** Create a new empty sheet */
export function createSheet(id: string, name: string): Sheet {
  return {
    id,
    name,
    cells: new Map(),
    columns: new Map(),
    rows: new Map(),
    frozenRows: 0,
    frozenCols: 0,
    charts: new Map(),
  };
}

/** Generate unique sheet ID */
let sheetCounter = 0;
export function generateSheetId(): string {
  return `sheet_${Date.now()}_${++sheetCounter}`;
}

/** Generate unique tab name */
export function nextSheetName(existing: string[]): string {
  let i = 1;
  while (existing.includes(`Sheet ${i}`)) i++;
  return `Sheet ${i}`;
}

/** Serialize for saving — returns JSON string */
export function saveToJson(
  sheets: Sheet[],
  styles: CellStyle[],
  activeSheetIndex: number,
  pivotConfigs?: PivotTableConfig[],
  slicers?: SlicerConfig[],
  scenarios?: Scenario[],
  importQueries?: ImportQueryDefinition[],
): string {
  const fxs = serializeToFxs(sheets, styles, activeSheetIndex, pivotConfigs, slicers, scenarios, importQueries);
  return JSON.stringify(fxs, null, 2);
}

/** Current .fxs schema version */
export const FXS_SCHEMA_VERSION = 1;

/** Deserialize from JSON string.
 *  Backward-compatible: accepts files with version <= current and migrates.
 *  Forward-incompatible: rejects files with version > current (unknown future schema).
 */
export function loadFromJson(json: string, timeZone?: string): {
  sheets: Sheet[];
  styles: CellStyle[];
  activeSheetIndex: number;
  pivotConfigs: PivotTableConfig[];
  slicers: SlicerConfig[];
  scenarios: Scenario[];
  importQueries: ImportQueryDefinition[];
  legacyDatesMigrated: number;
} {
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid .fxs file: expected an object");
  }
  const raw = parsed as Record<string, unknown>;
  if (!Array.isArray(raw.sheets)) {
    throw new Error("Invalid .fxs file: sheets must be an array");
  }
  if (!raw.sheets.every((sheet) => !!sheet && typeof sheet === "object" && !Array.isArray(sheet))) {
    throw new Error("Invalid .fxs file: sheets must contain objects");
  }
  if (!Array.isArray(raw.styles) || !raw.styles.every((style) => !!style && typeof style === "object" && !Array.isArray(style))) {
    throw new Error("Invalid .fxs file: styles must be an array of objects");
  }
  if (typeof raw.activeSheetIndex !== "number" || !Number.isFinite(raw.activeSheetIndex)) {
    throw new Error("Invalid .fxs file: activeSheetIndex must be a number");
  }
  const fxs = {
    ...raw,
    activeSheetIndex: Math.max(0, Math.min(raw.sheets.length - 1, Math.floor(raw.activeSheetIndex))),
    pivotTables: Array.isArray(raw.pivotTables) ? raw.pivotTables.filter((entry) => !!entry && typeof entry === "object" && !Array.isArray(entry)) : [],
    slicers: Array.isArray(raw.slicers) ? raw.slicers.filter((entry) => !!entry && typeof entry === "object" && !Array.isArray(entry)) : [],
  } as unknown as FxsFile;
  const v = typeof fxs.version === "number" ? fxs.version : 1;
  if (v > FXS_SCHEMA_VERSION) {
    throw new Error(`Unsupported .fxs version: ${v} (this build supports up to v${FXS_SCHEMA_VERSION}). Please update FluxSheets.`);
  }
  // Older versions fall through — the deserializer defaults any missing fields.
  const result = deserializeFromFxs(fxs);
  const legacyDatesMigrated = migrateLegacyDates(result.sheets, result.styles, timeZone);
  return { ...result, legacyDatesMigrated };
}

/** Import CSV into a new sheet */
export function importCSVToSheet(csvCells: Map<string, Cell>, name: string): Sheet {
  const id = generateSheetId();
  return {
    id,
    name,
    cells: csvCells,
    columns: new Map(),
    rows: new Map(),
    frozenRows: 0,
    frozenCols: 0,
    charts: new Map(),
  };
}

/** Convert XLSX worksheet to our Sheet format */
export function xlsxToSheet(
  worksheetData: unknown[][],
  name: string
): Sheet {
  const id = generateSheetId();
  const cells = new Map<string, Cell>();

  for (let r = 0; r < worksheetData.length; r++) {
    const row = worksheetData[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      if (val === null || val === undefined || val === "") continue;
      let value: string | number | boolean | null;
      if (typeof val === "number" || typeof val === "boolean") {
        value = val;
      } else {
        value = String(val);
      }
      cells.set(cellKey(r, c), { value });
    }
  }

  return {
    id,
    name,
    cells,
    columns: new Map(),
    rows: new Map(),
    frozenRows: 0,
    frozenCols: 0,
    charts: new Map(),
  };
}
