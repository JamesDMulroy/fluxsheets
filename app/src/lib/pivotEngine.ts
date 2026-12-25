import type { PivotTableConfig, PivotResult, PivotAggregation, PivotSortOrder, PivotDateGrouping, PivotShowValuesAs } from "../types";
import { partsFromSerial } from "./dates";
import { parseDateText } from "./dateText";

/**
 * Extract raw 2D data from a sheet's cells as (string|number|null)[][].
 * The first row is assumed to be headers.
 */
export function extractDataFromCells(
  cells: Map<string, { value: string | number | boolean | null; formula?: string; computedValue?: string | number | boolean | null }>,
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
): (string | number | null)[][] {
  const data: (string | number | null)[][] = [];
  for (let r = startRow; r <= endRow; r++) {
    const row: (string | number | null)[] = [];
    for (let c = startCol; c <= endCol; c++) {
      const cell = cells.get(`${r},${c}`);
      if (!cell) {
        row.push(null);
      } else {
        const val = cell.formula ? cell.computedValue : cell.value;
        if (val === null || val === undefined) row.push(null);
        else if (typeof val === "boolean") row.push(val ? 1 : 0);
        else row.push(val as string | number);
      }
    }
    data.push(row);
  }
  return data;
}

export function aggregate(values: number[], agg: PivotAggregation): number {
  if (values.length === 0) return 0;
  switch (agg) {
    case "sum":
      return values.reduce((a, b) => a + b, 0);
    case "count":
      return values.length;
    case "average":
      return values.reduce((a, b) => a + b, 0) / values.length;
    case "min":
      return Math.min(...values);
    case "max":
      return Math.max(...values);
    case "countDistinct":
      return new Set(values).size;
    case "product":
      return values.reduce((a, b) => a * b, 1);
    case "stddev": {
      const avg = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / values.length;
      return Math.sqrt(variance);
    }
    case "variance": {
      const avg = values.reduce((a, b) => a + b, 0) / values.length;
      return values.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / values.length;
    }
  }
}

function roundNum(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** Apply date grouping to a cell value — convert raw date serial/string to a group label */
export function applyDateGrouping(val: string | number | null, grouping: PivotDateGrouping): string {
  if (grouping === 'none' || val === null) return val !== null ? String(val) : "(blank)";
  const serial = typeof val === 'number' ? val : parseDateText(val);
  const parts = serial === null ? null : partsFromSerial(serial);
  if (!parts) return String(val);
  const { year, month, day } = parts;
  switch (grouping) {
    case 'year': return String(year);
    case 'quarter': return `Q${Math.ceil(month / 3)} ${year}`;
    case 'month': return `${year}-${String(month).padStart(2, '0')}`;
    case 'week': {
      const jan1Days = Date.UTC(year, 0, 1) / 86400000;
      const dayOfYear = Date.UTC(year, month - 1, day) / 86400000 - jan1Days;
      const jan1Weekday = (((jan1Days + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
      const week = Math.ceil((dayOfYear + jan1Weekday + 1) / 7);
      return `${year}-W${String(week).padStart(2, '0')}`;
    }
    case 'day': return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    default: return String(val);
  }
}

/** Apply showValuesAs transformation to a result grid.
 *  rawRows: number values for each [rowIdx][colIdx] (only value columns, not label columns)
 *  totals: grand total per column
 *  rowTotals: grand total per row
 */
export function applyShowValuesAsForColumn(
  rawColumn: number[],
  columnTotal: number,
  rowTotals: number[],
  showAs: PivotShowValuesAs,
  measureTotals: number[] = [columnTotal],
): number[] {
  return applyShowValuesAs(rawColumn.map(value => [value]), measureTotals, rowTotals, showAs).map(row => row[0]);
}

function applyShowValuesAs(
  rawRows: number[][],
  totals: number[],
  rowTotals: number[],
  showAs: PivotShowValuesAs,
): number[][] {
  if (showAs === 'normal') return rawRows;
  const result: number[][] = rawRows.map(r => [...r]);
  const nRows = rawRows.length;
  const nCols = rawRows[0]?.length ?? 0;
  switch (showAs) {
    case 'percentOfGrandTotal': {
      const grandTotal = totals.reduce((a, b) => a + b, 0);
      for (let r = 0; r < nRows; r++)
        for (let c = 0; c < nCols; c++)
          result[r][c] = grandTotal !== 0 ? roundNum((rawRows[r][c] / grandTotal) * 100) : 0;
      break;
    }
    case 'percentOfColumnTotal': {
      for (let c = 0; c < nCols; c++) {
        const colTotal = totals[c] ?? 0;
        for (let r = 0; r < nRows; r++)
          result[r][c] = colTotal !== 0 ? roundNum((rawRows[r][c] / colTotal) * 100) : 0;
      }
      break;
    }
    case 'percentOfRowTotal': {
      for (let r = 0; r < nRows; r++) {
        const rowTotal = rowTotals[r] ?? 0;
        for (let c = 0; c < nCols; c++)
          result[r][c] = rowTotal !== 0 ? roundNum((rawRows[r][c] / rowTotal) * 100) : 0;
      }
      break;
    }
    case 'runningTotal': {
      for (let c = 0; c < nCols; c++) {
        let running = 0;
        for (let r = 0; r < nRows; r++) {
          running += rawRows[r][c];
          result[r][c] = roundNum(running);
        }
      }
      break;
    }
    case 'percentRunningTotal': {
      for (let c = 0; c < nCols; c++) {
        const colTotal = totals[c] ?? 0;
        let running = 0;
        for (let r = 0; r < nRows; r++) {
          running += rawRows[r][c];
          result[r][c] = colTotal !== 0 ? roundNum((running / colTotal) * 100) : 0;
        }
      }
      break;
    }
  }
  return result;
}

function sortValues(values: string[], order: PivotSortOrder): string[] {
  if (order === "none") return values;
  const sorted = [...values];
  sorted.sort((a, b) => {
    // Try numeric comparison first
    const na = parseFloat(a);
    const nb = parseFloat(b);
    if (!isNaN(na) && !isNaN(nb)) {
      return order === "asc" ? na - nb : nb - na;
    }
    return order === "asc" ? a.localeCompare(b) : b.localeCompare(a);
  });
  return sorted;
}

/**
 * Build a pivot table from raw 2D data.
 * data[0] = header row, data[1..] = data rows.
 */
export function buildPivotTable(
  data: (string | number | null)[][],
  config: PivotTableConfig,
): PivotResult {
  if (data.length < 2) {
    return { headers: [], rows: [], totals: [], rowFieldCount: 0, columnTotals: [] };
  }

  const headerRow = data[0].map(h => (h !== null ? String(h) : ""));
  const dataRows = data.slice(1);

  // Map field name to column index
  const fieldIndex = new Map<string, number>();
  for (let i = 0; i < headerRow.length; i++) {
    fieldIndex.set(headerRow[i], i);
  }

  // Apply filters
  let filteredRows = dataRows;
  for (const filter of config.filters) {
    if (filter.values.length === 0) continue;
    const idx = fieldIndex.get(filter.field);
    if (idx === undefined) continue;
    const allowed = new Set(filter.values);
    filteredRows = filteredRows.filter(row => {
      const val = row[idx];
      return allowed.has(val !== null ? String(val) : "");
    });
  }

  // Get field indices and sort orders
  const rowFieldSpecs = config.rows.map(f => ({
    idx: fieldIndex.get(f.field),
    sortOrder: f.sortOrder ?? "asc" as PivotSortOrder,
    field: f.field,
    dateGrouping: f.dateGrouping ?? 'none' as PivotDateGrouping,
  })).filter((f): f is { idx: number; sortOrder: PivotSortOrder; field: string; dateGrouping: PivotDateGrouping } => f.idx !== undefined);

  const colFieldSpecs = config.columns.map(f => ({
    idx: fieldIndex.get(f.field),
    sortOrder: f.sortOrder ?? "asc" as PivotSortOrder,
    field: f.field,
    dateGrouping: f.dateGrouping ?? 'none' as PivotDateGrouping,
  })).filter((f): f is { idx: number; sortOrder: PivotSortOrder; field: string; dateGrouping: PivotDateGrouping } => f.idx !== undefined);

  const valueFieldSpecs = config.values
    .map(v => ({
      idx: fieldIndex.get(v.field),
      agg: v.aggregation,
      field: v.field,
      alias: v.alias,
      showValuesAs: v.showValuesAs ?? 'normal' as PivotShowValuesAs,
      baseField: v.baseField,
      baseItem: v.baseItem,
    }))
    .filter((v): v is { idx: number; agg: PivotAggregation; field: string; alias: string | undefined; showValuesAs: PivotShowValuesAs; baseField: string | undefined; baseItem: string | undefined } => v.idx !== undefined);

  const calcFields = config.calculatedValues;
  const calculatedSpecs = Array.isArray(calcFields) ? calcFields : [];

  const compareCombos = (
    left: string[],
    right: string[],
    specs: Array<{ sortOrder: PivotSortOrder }>,
  ): number => {
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const a = left[i] ?? "";
      const b = right[i] ?? "";
      if (a === b) continue;
      const numericA = parseFloat(a);
      const numericB = parseFloat(b);
      const delta = !isNaN(numericA) && !isNaN(numericB)
        ? numericA - numericB
        : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
      return (specs[i]?.sortOrder ?? "asc") === "desc" ? -delta : delta;
    }
    return 0;
  };

  const uniqueObservedCombos = (
    rowsToScan: (string | number | null)[][],
    specs: Array<{ idx: number; sortOrder: PivotSortOrder; dateGrouping: PivotDateGrouping }>,
  ): string[][] => {
    if (specs.length === 0) return [];
    const combos = new Map<string, string[]>();
    for (const row of rowsToScan) {
      const combo = specs.map((spec) => applyDateGrouping(row[spec.idx], spec.dateGrouping));
      combos.set(combo.join("\x00"), combo);
    }
    return Array.from(combos.values()).sort((a, b) => compareCombos(a, b, specs));
  };

  const colCombinations: string[][] = uniqueObservedCombos(filteredRows, colFieldSpecs);
  const rowCombinations: string[][] = uniqueObservedCombos(filteredRows, rowFieldSpecs);

  const rowFieldNames = rowFieldSpecs.map(s => s.field);
  let rowFieldCount = rowFieldNames.length;

  // Build column header labels and metadata per data column
  const headers: string[] = [...rowFieldNames];
  type ColMeta = { kind: 'base' | 'calc'; vfIdx?: number; calcIdx?: number; colComboIdx: number };
  const colMeta: ColMeta[] = [];
  const metricCount = valueFieldSpecs.length + calculatedSpecs.length;
  if (colCombinations.length > 0 && metricCount > 0) {
    colCombinations.forEach((combo, comboIdx) => {
      const colLabel = combo.join(" / ");
      valueFieldSpecs.forEach((vf, i) => {
        headers.push(`${colLabel} - ${vf.alias || vf.field} (${vf.agg})`);
        colMeta.push({ kind: 'base', vfIdx: i, colComboIdx: comboIdx });
      });
      calculatedSpecs.forEach((cf, _i) => {
        headers.push(`${colLabel} - ${cf.name}`);
        colMeta.push({ kind: 'calc', calcIdx: _i, colComboIdx: comboIdx });
      });
    });
  } else {
    valueFieldSpecs.forEach((_vf, i) => {
      const vf = valueFieldSpecs[i];
      headers.push(`${vf.agg.toUpperCase()}(${vf.field})`);
      colMeta.push({ kind: 'base', vfIdx: i, colComboIdx: 0 });
    });
    calculatedSpecs.forEach((_cf, i) => {
      const cf = calculatedSpecs[i];
      headers.push(`${cf.name}`);
      colMeta.push({ kind: 'calc', calcIdx: i, colComboIdx: 0 });
    });
  }

  // Build a lookup: group key -> data rows
  type GroupKey = string;
  const makeKey = (parts: string[]): GroupKey => parts.join("\x00");

  // For each data row, determine its rowCombo and colCombo
  const buckets = new Map<GroupKey, number[]>();
  const distinctBuckets = new Map<GroupKey, Set<string>>();
  const drillMap = new Map<GroupKey, (string | number | null)[][]>();
  for (const dataRow of filteredRows) {
    const rowParts = rowFieldSpecs.map(spec => applyDateGrouping(dataRow[spec.idx], spec.dateGrouping));
    const colParts = colFieldSpecs.map(spec => applyDateGrouping(dataRow[spec.idx], spec.dateGrouping));

    for (const vf of valueFieldSpecs) {
      const val = dataRow[vf.idx];
      const numVal = typeof val === "number" ? val : (val !== null ? parseFloat(String(val)) : NaN);
      const key = makeKey([...rowParts, ...colParts, vf.field]);
      if (!buckets.has(key)) buckets.set(key, []);
      if (!isNaN(numVal)) buckets.get(key)!.push(numVal);
      else if (vf.agg === "count" || vf.agg === "countDistinct") buckets.get(key)!.push(0);

      // Track distinct values
      if (vf.agg === "countDistinct") {
        if (!distinctBuckets.has(key)) distinctBuckets.set(key, new Set());
        const strVal = val !== null ? String(val) : "";
        distinctBuckets.get(key)!.add(strVal);
      }

      // Track drill-down rows
      if (!drillMap.has(key)) drillMap.set(key, []);
      drillMap.get(key)!.push(dataRow);
    }
  }

  // Also track count separately for count aggregation
  const countBuckets = new Map<GroupKey, number>();
  for (const dataRow of filteredRows) {
    const rowParts = rowFieldSpecs.map(spec => applyDateGrouping(dataRow[spec.idx], spec.dateGrouping));
    const colParts = colFieldSpecs.map(spec => applyDateGrouping(dataRow[spec.idx], spec.dateGrouping));
    for (const vf of valueFieldSpecs) {
      const key = makeKey([...rowParts, ...colParts, vf.field]);
      countBuckets.set(key, (countBuckets.get(key) ?? 0) + 1);
    }
  }

  // Helper to get value for a bucket
  const getBucketValue = (key: string, vf: { agg: PivotAggregation }): number => {
    if (vf.agg === "count") {
      return countBuckets.get(key) ?? 0;
    }
    if (vf.agg === "countDistinct") {
      return distinctBuckets.get(key)?.size ?? 0;
    }
    const vals = buckets.get(key) ?? [];
    return vals.length > 0 ? roundNum(aggregate(vals, vf.agg)) : 0;
  };

  // Build result rows
  const resultRows: (string | number)[][] = [];
  for (const rowCombo of rowCombinations) {
    const resultRow: (string | number)[] = [...rowCombo];

    if (colCombinations.length > 0) {
      for (const colCombo of colCombinations) {
        const calcContext: Record<string, number> = {};
        for (const vf of valueFieldSpecs) {
          const key = makeKey([...rowCombo, ...colCombo, vf.field]);
          const value = getBucketValue(key, vf);
          resultRow.push(value);
          calcContext[vf.field] = value;
          if (vf.alias) calcContext[vf.alias] = value;
          calcContext[vf.agg + '_' + vf.field] = value;
        }
        for (const cf of calculatedSpecs) resultRow.push(roundNum(safeEvalCalc(cf.formula, calcContext)));
      }
    } else {
      const calcContext: Record<string, number> = {};
      for (const vf of valueFieldSpecs) {
        const key = makeKey([...rowCombo, vf.field]);
        const value = getBucketValue(key, vf);
        resultRow.push(value);
        calcContext[vf.field] = value;
        if (vf.alias) calcContext[vf.alias] = value;
        calcContext[vf.agg + '_' + vf.field] = value;
      }
      for (const cf of calculatedSpecs) resultRow.push(roundNum(safeEvalCalc(cf.formula, calcContext)));
    }

    resultRows.push(resultRow);
  }

  // Build grand totals row (across all rows)
  const totals: (string | number)[] = rowFieldNames.map(() => "");
  if (totals.length > 0) totals[0] = "Grand Total";

  const valueStartIdx = rowFieldCount;
  for (let c = valueStartIdx; c < headers.length; c++) {
    const meta = colMeta[c - valueStartIdx];
    const colValues = resultRows.map(r => r[c]).filter((v): v is number => typeof v === 'number');
    if (meta.kind === 'base' && meta.vfIdx != null) {
      const vf = valueFieldSpecs[meta.vfIdx];
      if (vf.agg === 'count' || vf.agg === 'countDistinct') {
        totals.push(colValues.reduce((a, b) => a + b, 0));
      } else if (vf.agg === 'average') {
        totals.push(colValues.length > 0 ? roundNum(colValues.reduce((a, b) => a + b, 0) / colValues.length) : 0);
      } else {
        totals.push(colValues.length > 0 ? roundNum(aggregate(colValues, vf.agg)) : 0);
      }
    } else if (meta.kind === 'calc' && meta.colComboIdx != null) {
      // Build totals context from base totals for this column combo
      const ctx: Record<string, number> = {};
      valueFieldSpecs.forEach((vf, i) => {
        const baseColIndex = valueStartIdx + meta.colComboIdx * (valueFieldSpecs.length + calculatedSpecs.length) + i;
        const baseTot = resultRows.reduce((sum, r) => sum + (typeof r[baseColIndex] === 'number' ? (r[baseColIndex] as number) : 0), 0);
        ctx[vf.field] = baseTot;
        if (vf.alias) ctx[vf.alias] = baseTot;
        ctx[vf.agg + '_' + vf.field] = baseTot;
      });
      const cf = calculatedSpecs[meta.calcIdx!];
      totals.push(roundNum(safeEvalCalc(cf.formula, ctx)));
    } else {
      totals.push(0);
    }
  }

  // Build column totals (for each row, aggregate across column combinations)
  const columnTotals: (string | number)[] = rowFieldNames.map(() => "");
  if (colCombinations.length > 0 && valueFieldSpecs.length > 0) {
    for (const vf of valueFieldSpecs) {
      const allVals: number[] = [];
      for (const rowCombo of rowCombinations) {
        let rowAgg = 0;
        for (const colCombo of colCombinations) {
          const key = makeKey([...rowCombo, ...colCombo, vf.field]);
          rowAgg += getBucketValue(key, vf);
        }
        allVals.push(rowAgg);
      }
      if (vf.agg === "average") {
        columnTotals.push(allVals.length > 0 ? roundNum(allVals.reduce((a, b) => a + b, 0) / allVals.length) : 0);
      } else {
        columnTotals.push(allVals.reduce((a, b) => a + b, 0));
      }
    }
  }

  // Apply showValuesAs transformations per value field
  // Only apply if at least one value field has non-normal showValuesAs
  const hasShowValuesAs = valueFieldSpecs.some(vf => vf.showValuesAs && vf.showValuesAs !== 'normal');
  if (hasShowValuesAs) {
    // Process each base value column
    for (let cm = 0; cm < colMeta.length; cm++) {
      const meta = colMeta[cm];
      if (meta.kind !== 'base' || meta.vfIdx == null) continue;
      const vf = valueFieldSpecs[meta.vfIdx];
      if (!vf.showValuesAs || vf.showValuesAs === 'normal') continue;

      const colIdx = valueStartIdx + cm;
      const rawCol = resultRows.map(r => typeof r[colIdx] === 'number' ? (r[colIdx] as number) : 0);
      const colTotal = typeof totals[colIdx] === 'number' ? (totals[colIdx] as number) : rawCol.reduce((a, b) => a + b, 0);
      const rowTotals2 = resultRows.map(r => {
        let sum = 0;
        for (let c2 = valueStartIdx; c2 < headers.length; c2++) {
          if (typeof r[c2] === 'number') sum += r[c2] as number;
        }
        return sum;
      });

      // Wrap as 2D single-column and apply transformation
      const raw2D = rawCol.map(v => [v]);
      const measureTotals = colMeta
        .map((candidate, index) => candidate.kind === 'base' && candidate.vfIdx != null
          ? totals[valueStartIdx + index]
          : 0)
        .map(value => typeof value === 'number' ? value : 0);
      const transformed = applyShowValuesAs(raw2D, measureTotals, rowTotals2, vf.showValuesAs);
      for (let r = 0; r < resultRows.length; r++) {
        resultRows[r][colIdx] = transformed[r][0];
      }
    }
  }

  let finalHeaders = headers;
  let finalRows = resultRows;
  let finalTotals = totals;
  let finalSubtotalRows = new Set<number>();

  if (config.showSubtotals !== false && rowFieldCount > 1) {
    const subtotals = insertSubtotalRows(finalRows, rowFieldCount);
    finalRows = subtotals.rows;
    finalSubtotalRows = subtotals.generated;
  }

  if (config.layoutMode === "outline") {
    finalRows = applyOutlineLayout(finalRows, rowFieldCount, finalSubtotalRows);
  } else if (config.layoutMode === "compact") {
    const compact = applyCompactLayout(finalHeaders, finalRows, finalTotals, rowFieldCount);
    finalHeaders = compact.headers;
    finalRows = compact.rows;
    finalTotals = compact.totals;
    rowFieldCount = compact.rowFieldCount;
  }

  if (config.showGrandTotal === false) {
    finalTotals = [];
  }

  const valueFieldNames = [...valueFieldSpecs.map(v => v.field), ...calculatedSpecs.map(c => c.name)];
  const drillObj: Record<string, (string | number | null)[][]> = {};
  for (const [k, v] of drillMap.entries()) drillObj[k] = v;
  return {
    headers: finalHeaders,
    rows: finalRows,
    totals: finalTotals,
    rowFieldCount,
    columnTotals,
    sourceHeaders: headerRow,
    drillMap: drillObj,
    valueFieldNames,
    colCombinations,
  };
}

// Evaluate simple arithmetic expressions against a context of variables.
// Uses a safe recursive-descent parser instead of new Function().
function safeEvalCalc(expr: string, ctx: Record<string, number>): number {
  // Only allow identifiers, numbers, spaces, and basic operators/parentheses/underscores
  if (!/^[-+*/()._ a-zA-Z0-9]+$/.test(expr)) return 0;
  // Substitute variable names with their numeric values
  const replaced = expr.replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, (name) => {
    if (Object.prototype.hasOwnProperty.call(ctx, name)) return String(ctx[name]);
    return '0';
  });
  try {
    const v = safeParseArithmetic(replaced);
    return typeof v === 'number' && isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

// ---- Safe recursive-descent arithmetic parser ----
// Supports: numbers, +, -, *, /, parentheses

type CalcToken = { type: 'NUM'; val: number } | { type: 'OP'; val: string } | { type: 'EOF' };

function calcTokenize(input: string): CalcToken[] {
  const tokens: CalcToken[] = [];
  let i = 0;
  while (i < input.length) {
    if (input[i] === ' ' || input[i] === '\t') { i++; continue; }
    if ((input[i] >= '0' && input[i] <= '9') || input[i] === '.') {
      let num = '';
      while (i < input.length && ((input[i] >= '0' && input[i] <= '9') || input[i] === '.')) { num += input[i]; i++; }
      tokens.push({ type: 'NUM', val: parseFloat(num) });
      continue;
    }
    if ('+-*/()'.includes(input[i])) {
      tokens.push({ type: 'OP', val: input[i] }); i++; continue;
    }
    i++; // skip unknown
  }
  tokens.push({ type: 'EOF' });
  return tokens;
}

function safeParseArithmetic(input: string): number {
  const tokens = calcTokenize(input);
  let pos = 0;

  function peek(): CalcToken { return tokens[pos] ?? { type: 'EOF' }; }
  function advance(): CalcToken { return tokens[pos++]; }

  // additive = multiplicative (('+' | '-') multiplicative)*
  function additive(): number {
    let left = multiplicative();
    while (true) {
      const t = peek();
      if (t.type === 'OP' && (t.val === '+' || t.val === '-')) {
        advance();
        const right = multiplicative();
        left = t.val === '+' ? left + right : left - right;
      } else break;
    }
    return left;
  }

  // multiplicative = unary (('*' | '/') unary)*
  function multiplicative(): number {
    let left = unary();
    while (true) {
      const t = peek();
      if (t.type === 'OP' && (t.val === '*' || t.val === '/')) {
        advance();
        const right = unary();
        if (t.val === '*') left = left * right;
        else left = right !== 0 ? left / right : 0;
      } else break;
    }
    return left;
  }

  // unary = ('-' | '+') unary | primary
  function unary(): number {
    const t = peek();
    if (t.type === 'OP' && (t.val === '-' || t.val === '+')) {
      advance();
      const val = unary();
      return t.val === '-' ? -val : val;
    }
    return primary();
  }

  // primary = NUMBER | '(' additive ')'
  function primary(): number {
    const t = peek();
    if (t.type === 'NUM') { advance(); return t.val; }
    if (t.type === 'OP' && t.val === '(') {
      advance();
      const val = additive();
      if (peek().type === 'OP' && (peek() as { val: string }).val === ')') advance();
      return val;
    }
    advance();
    return 0;
  }

  return additive();
}

/** Compute cross product of arrays of strings */
function crossProduct(arrays: string[][]): string[][] {
  if (arrays.length === 0) return [];
  let result: string[][] = arrays[0].map(v => [v]);
  for (let i = 1; i < arrays.length; i++) {
    const next: string[][] = [];
    for (const existing of result) {
      for (const val of arrays[i]) {
        next.push([...existing, val]);
      }
    }
    result = next;
  }
  return result;
}

export function insertSubtotalRows(rows: (string | number)[][], rowFieldCount: number): { rows: (string | number)[][]; generated: Set<number> } {
  if (rowFieldCount < 2 || rows.length === 0) return { rows, generated: new Set<number>() };

  const valueStart = rowFieldCount;
  const groupStarts = Array.from({ length: rowFieldCount - 1 }, () => 0);
  const output: (string | number)[][] = [];
  const generated = new Set<number>();

  const makeSubtotalRow = (start: number, end: number, depth: number): (string | number)[] => {
    const subtotal = new Array<string | number>(rows[0].length).fill("");
    const label = rows[end].slice(0, depth + 1).filter(Boolean).join(" / ");
    subtotal[0] = `${label} Subtotal`;
    for (let col = valueStart; col < rows[0].length; col++) {
      let sum = 0;
      for (let row = start; row <= end; row++) {
        const value = rows[row][col];
        if (typeof value === "number") sum += value;
      }
      subtotal[col] = roundNum(sum);
    }
    return subtotal;
  };

  const isBoundary = (rowIndex: number, depth: number): boolean => {
    const next = rows[rowIndex + 1];
    if (!next) return true;
    for (let i = 0; i <= depth; i++) {
      if (rows[rowIndex][i] !== next[i]) return true;
    }
    return false;
  };

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    output.push(rows[rowIndex]);
    for (let depth = rowFieldCount - 2; depth >= 0; depth--) {
      if (!isBoundary(rowIndex, depth)) continue;
      generated.add(output.length);
      output.push(makeSubtotalRow(groupStarts[depth], rowIndex, depth));
      groupStarts[depth] = rowIndex + 1;
    }
  }

  return { rows: output, generated };
}

export function applyOutlineLayout(rows: (string | number)[][], rowFieldCount: number, generatedSubtotalRows: Set<number> = new Set()): (string | number)[][] {
  if (rowFieldCount <= 1) return rows;

  const previous: (string | number)[] = new Array(rowFieldCount).fill("");
  return rows.map((row, rowIndex) => {
    if (generatedSubtotalRows.has(rowIndex)) {
      previous.fill("");
      return row;
    }
    const next = [...row];
    for (let i = 0; i < rowFieldCount; i++) {
      if (row[i] === previous[i]) {
        next[i] = "";
      } else {
        break;
      }
    }
    for (let i = 0; i < rowFieldCount; i++) previous[i] = row[i];
    return next;
  });
}

function applyCompactLayout(
  headers: string[],
  rows: (string | number)[][],
  totals: (string | number)[],
  rowFieldCount: number,
): {
  headers: string[];
  rows: (string | number)[][];
  totals: (string | number)[];
  rowFieldCount: number;
} {
  if (rowFieldCount <= 1) {
    return { headers, rows, totals, rowFieldCount };
  }

  const valueHeaders = headers.slice(rowFieldCount);
  const compactRows = rows.map((row) => {
    const labels = row.slice(0, rowFieldCount).filter((value) => value !== "");
    return [labels.join(" / "), ...row.slice(rowFieldCount)];
  });
  const compactTotals = totals.length > 0 ? ["Grand Total", ...totals.slice(rowFieldCount)] : [];
  return {
    headers: ["Row Labels", ...valueHeaders],
    rows: compactRows,
    totals: compactTotals,
    rowFieldCount: 1,
  };
}

