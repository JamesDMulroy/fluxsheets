import { useMemo, useState } from 'react';
import { X, Plus, Trash2, GripVertical } from "../lib/icons";
import type { PivotTableConfig, PivotField, PivotValueField, PivotFilter, PivotLayoutMode } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

export function availableRowFields(availableFields: string[], rows: PivotField[]): string[] {
  return availableFields.filter((field) => !rows.some((row) => row.field === field));
}

export function isCalculatedFormulaValid(calculated: { name: string; formula: string }[]): boolean {
  return calculated.every((field) => field.formula.trim().length > 0);
}

export function removeFilterDraft(drafts: Record<string, string>, id: string): Record<string, string> {
  const { [id]: _removed, ...remaining } = drafts;
  return remaining;
}

interface PivotTableDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (config: Omit<PivotTableConfig, 'id' | 'sourceRange' | 'targetSheetId'>) => void;
  availableFields: string[];
  fieldValuesMap?: Record<string, string[]>;
}

export function PivotTableDialog({ isOpen, onClose, onApply, availableFields, fieldValuesMap = {} }: PivotTableDialogProps) {
  const [rows, setRows] = useState<PivotField[]>([]);
  const [columns, setColumns] = useState<PivotField[]>([]);
  const [values, setValues] = useState<PivotValueField[]>([]);
  const [filters, setFilters] = useState<(PivotFilter & { id: string })[]>([]);
  const nextFilterId = useMemo(() => ({ current: 0 }), []);
  const [calculated, setCalculated] = useState<{ name: string; formula: string }[]>([]);
  const [layoutMode, setLayoutMode] = useState<PivotLayoutMode>('compact');
  const [showGrandTotal, setShowGrandTotal] = useState(true);
  const [showSubtotals, setShowSubtotals] = useState(true);
  const [filterDrafts, setFilterDrafts] = useState<Record<string, string>>({});

  const availableValueFields = useMemo(
    () => availableFields.filter((field) => !rows.some((r) => r.field === field) && !columns.some((c) => c.field === field)),
    [availableFields, rows, columns],
  );

  const { dialogRef, dialogProps } = useDialogA11y(isOpen);

  if (!isOpen) return null;

  const handleApply = () => {
    if (!isCalculatedFormulaValid(calculated)) return;
    onApply({ rows, columns, values, filters, calculatedValues: calculated.length > 0 ? calculated : undefined, layoutMode, showGrandTotal, showSubtotals });
    onClose();
  };

  const addRow = () => {
    const fields = availableRowFields(availableFields, rows);
    if (fields.length > 0) {
      setRows([...rows, { field: fields[0], sortOrder: 'asc' }]);
    }
  };

  const addColumn = () => {
    if (availableFields.length > 0) {
      setColumns([...columns, { field: availableFields[0], sortOrder: 'asc' }]);
    }
  };

  const addValue = () => {
    const sourceFields = availableValueFields.length > 0 ? availableValueFields : availableFields;
    if (sourceFields.length > 0) {
      setValues([...values, { field: sourceFields[0], aggregation: 'sum' }]);
    }
  };

  const addFilter = () => {
    if (availableFields.length > 0) {
      setFilters([...filters, { id: `filter-${nextFilterId.current++}`, field: availableFields[0], values: [] }]);
    }
  };

  const updateFilterDraft = (id: string, index: number, rawValue: string) => {
    setFilterDrafts((prev) => ({ ...prev, [id]: rawValue }));
    const values = rawValue
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    setFilters((prev) => prev.map((filter, i) => (i === index ? { ...filter, values } : filter)));
  };

  const toggleFilterValue = (id: string, index: number, value: string) => {
    const filter = filters[index];
    if (!filter) return;
    const selected = filter.values.includes(value);
    const nextValues = selected ? filter.values.filter((item) => item !== value) : [...filter.values, value];
    const nextDraft = nextValues.join(', ');
    setFilters((prev) => prev.map((current, i) => (i === index ? { ...current, values: nextValues } : current)));
    setFilterDrafts((prev) => ({ ...prev, [id]: nextDraft }));
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-labelledby="pivot-table-dialog-title"
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-[800px] max-h-[80vh] flex flex-col"
      >
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <h2 id="pivot-table-dialog-title" className="text-lg font-semibold text-gray-900 dark:text-white">Create Pivot Table</h2>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Row Fields */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Row Fields</label>
              <button onClick={addRow} className="text-[#0f7a54] hover:text-[#128a5c] text-sm flex items-center gap-1">
                <Plus size={16} /> Add Row
              </button>
            </div>
            <div className="space-y-2">
              {rows.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <GripVertical size={16} className="text-gray-400" />
                  <select
                    value={row.field}
                    onChange={(e) => {
                      const newRows = [...rows];
                      newRows[i].field = e.target.value;
                      setRows(newRows);
                    }}
                    className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {availableFields.map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <select
                    value={row.sortOrder || 'asc'}
                    onChange={(e) => {
                      const newRows = [...rows];
                      newRows[i].sortOrder = e.target.value as 'asc' | 'desc' | 'none';
                      setRows(newRows);
                    }}
                    className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="asc">A→Z</option>
                    <option value="desc">Z→A</option>
                    <option value="none">None</option>
                  </select>
                  <select
                    value={row.dateGrouping || 'none'}
                    onChange={(e) => {
                      const newRows = [...rows];
                      newRows[i] = { ...newRows[i], dateGrouping: e.target.value as any };
                      setRows(newRows);
                    }}
                    className="px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                    title="Date grouping"
                  >
                    <option value="none">No grouping</option>
                    <option value="year">Year</option>
                    <option value="quarter">Quarter</option>
                    <option value="month">Month</option>
                    <option value="week">Week</option>
                    <option value="day">Day</option>
                  </select>
                  <button onClick={() => setRows(rows.filter((_, idx) => idx !== i))} className="text-red-600 hover:text-red-700">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Column Fields */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Column Fields</label>
              <button onClick={addColumn} className="text-[#0f7a54] hover:text-[#128a5c] text-sm flex items-center gap-1">
                <Plus size={16} /> Add Column
              </button>
            </div>
            <div className="space-y-2">
              {columns.map((col, i) => (
                <div key={i} className="flex items-center gap-2">
                  <GripVertical size={16} className="text-gray-400" />
                  <select
                    value={col.field}
                    onChange={(e) => {
                      const newCols = [...columns];
                      newCols[i].field = e.target.value;
                      setColumns(newCols);
                    }}
                    className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {availableFields.map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <select
                    value={col.sortOrder || 'asc'}
                    onChange={(e) => {
                      const newCols = [...columns];
                      newCols[i].sortOrder = e.target.value as 'asc' | 'desc' | 'none';
                      setColumns(newCols);
                    }}
                    className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="asc">A→Z</option>
                    <option value="desc">Z→A</option>
                    <option value="none">None</option>
                  </select>
                  <select
                    value={col.dateGrouping || 'none'}
                    onChange={(e) => {
                      const newCols = [...columns];
                      newCols[i] = { ...newCols[i], dateGrouping: e.target.value as any };
                      setColumns(newCols);
                    }}
                    className="px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                    title="Date grouping"
                  >
                    <option value="none">No grouping</option>
                    <option value="year">Year</option>
                    <option value="quarter">Quarter</option>
                    <option value="month">Month</option>
                    <option value="week">Week</option>
                    <option value="day">Day</option>
                  </select>
                  <button onClick={() => setColumns(columns.filter((_, idx) => idx !== i))} className="text-red-600 hover:text-red-700">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Filter Fields */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Filters</label>
              <button onClick={addFilter} className="text-[#0f7a54] hover:text-[#128a5c] text-sm flex items-center gap-1">
                <Plus size={16} /> Add Filter
              </button>
            </div>
            <div className="space-y-3">
              {filters.map((filter, i) => {
                const suggestedValues = fieldValuesMap[filter.field] ?? [];
                const draftValue = filterDrafts[filter.id] ?? filter.values.join(', ');
                return (
                  <div key={filter.id} className="rounded border border-gray-200 dark:border-gray-700 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={filter.field}
                        onChange={(e) => {
                          const field = e.target.value;
                          setFilters((prev) => prev.map((current, idx) => (idx === i ? { ...current, field, values: [] } : current)));
                          setFilterDrafts((prev) => ({ ...prev, [filter.id]: '' }));
                        }}
                        className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      >
                        {availableFields.map((field) => <option key={field} value={field}>{field}</option>)}
                      </select>
                      <button onClick={() => { setFilters(filters.filter((_, idx) => idx !== i)); setFilterDrafts((prev) => removeFilterDraft(prev, filter.id)); }} className="text-red-600 hover:text-red-700">
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <input
                      value={draftValue}
                      onChange={(e) => updateFilterDraft(filter.id, i, e.target.value)}
                      placeholder="Allowed values, comma-separated"
                      className="w-full px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
                    />
                    {suggestedValues.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {suggestedValues.slice(0, 16).map((value) => {
                          const selected = filter.values.includes(value);
                          return (
                            <button
                              key={value}
                              type="button"
                              onClick={() => toggleFilterValue(filter.id, i, value)}
                              className={`px-2 py-1 rounded-full text-xs border ${
                                selected
                                  ? 'bg-[#0f7a54] text-white border-[#0f7a54]'
                                  : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300'
                              }`}
                            >
                              {value || '(Blank)'}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Value Fields */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Values</label>
              <button onClick={addValue} className="text-[#0f7a54] hover:text-[#128a5c] text-sm flex items-center gap-1">
                <Plus size={16} /> Add Value
              </button>
            </div>
            <div className="space-y-2">
              {values.map((val, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select
                    value={val.field}
                    onChange={(e) => {
                      const newVals = [...values];
                      newVals[i].field = e.target.value;
                      if (!newVals[i].alias) {
                        newVals[i].alias = e.target.value;
                      }
                      setValues(newVals);
                    }}
                    className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {availableFields.map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <input
                    value={val.alias ?? ''}
                    onChange={(e) => {
                      const newVals = [...values];
                      newVals[i].alias = e.target.value;
                      setValues(newVals);
                    }}
                    placeholder="Alias"
                    className="w-28 px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                  />
                  <select
                    value={val.aggregation}
                    onChange={(e) => {
                      const newVals = [...values];
                      newVals[i].aggregation = e.target.value as any;
                      setValues(newVals);
                    }}
                    className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="sum">Sum</option>
                    <option value="average">Average</option>
                    <option value="count">Count</option>
                    <option value="min">Min</option>
                    <option value="max">Max</option>
                    <option value="countDistinct">Count Distinct</option>
                    <option value="product">Product</option>
                    <option value="stddev">Std Dev</option>
                    <option value="variance">Variance</option>
                  </select>
                  <select
                    value={(val as any).showValuesAs || 'normal'}
                    onChange={(e) => {
                      const newVals = [...values];
                      (newVals[i] as any).showValuesAs = e.target.value;
                      setValues(newVals);
                    }}
                    className="px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                    title="Show values as"
                  >
                    <option value="normal">Normal</option>
                    <option value="percentOfGrandTotal">% of Grand Total</option>
                    <option value="percentOfColumnTotal">% of Column Total</option>
                    <option value="percentOfRowTotal">% of Row Total</option>
                    <option value="runningTotal">Running Total</option>
                    <option value="percentRunningTotal">% Running Total</option>
                    <option value="differenceFrom">Difference From</option>
                  </select>
                  {(val.showValuesAs === 'differenceFrom') && (
                    <>
                      <select
                        value={val.baseField ?? availableFields[0]}
                        onChange={(e) => {
                          const newVals = [...values];
                          newVals[i].baseField = e.target.value;
                          setValues(newVals);
                        }}
                        className="px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                      >
                        {availableFields.map((field) => <option key={field} value={field}>{field}</option>)}
                      </select>
                      <input
                        value={val.baseItem ?? ''}
                        onChange={(e) => {
                          const newVals = [...values];
                          newVals[i].baseItem = e.target.value;
                          setValues(newVals);
                        }}
                        placeholder="Base item"
                        className="w-24 px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                      />
                    </>
                  )}
                  <button onClick={() => setValues(values.filter((_, idx) => idx !== i))} className="text-red-600 hover:text-red-700">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
          {/* Calculated Fields */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Calculated Fields</label>
              <button onClick={() => setCalculated([...calculated, { name: `Calc ${calculated.length + 1}`, formula: "" }])} className="text-[#0f7a54] hover:text-[#128a5c] text-sm flex items-center gap-1">
                <Plus size={16} /> Add Calc
              </button>
            </div>
            <div className="space-y-2">
              {calculated.map((cf, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={cf.name}
                    onChange={e => { const arr=[...calculated]; arr[i] = { ...arr[i], name: e.target.value }; setCalculated(arr); }}
                    placeholder="Name"
                    className="w-40 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
                  />
                  <input
                    value={cf.formula}
                    onChange={e => { const arr=[...calculated]; arr[i] = { ...arr[i], formula: e.target.value }; setCalculated(arr); }}
                    placeholder="Formula (e.g., Sales/Quantity)"
                    className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-mono"
                  />
                  <button onClick={() => setCalculated(calculated.filter((_, idx) => idx !== i))} className="text-red-600 hover:text-red-700">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">Use value field names, aliases, or agg_field like sum_Sales in formulas.</div>
          </div>

          {/* Layout & Display Options */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-2">Layout &amp; Display</label>
            <div className="flex flex-wrap gap-4 items-center">
              <div className="flex items-center gap-2">
                <label htmlFor="pivot-layout-mode" className="text-xs text-gray-600 dark:text-gray-400">Layout:</label>
                <select
                  id="pivot-layout-mode"
                  value={layoutMode}
                  onChange={(e) => setLayoutMode(e.target.value as PivotLayoutMode)}
                  className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
                >
                  <option value="compact">Compact</option>
                  <option value="outline">Outline</option>
                  <option value="tabular">Tabular</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                <input type="checkbox" checked={showGrandTotal} onChange={(e) => setShowGrandTotal(e.target.checked)} />
                Grand totals
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                <input type="checkbox" checked={showSubtotals} onChange={(e) => setShowSubtotals(e.target.checked)} />
                Subtotals
              </label>
            </div>
          </div>

        </div>

        <div className="flex items-center justify-end gap-2 p-4 border-t border-gray-200 dark:border-gray-700">
          <button onClick={onClose} className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded">
            Cancel
          </button>
          <button onClick={handleApply} className="px-4 py-2 bg-[#0f7a54] text-white rounded hover:bg-[#128a5c]">
            Create Pivot Table
          </button>
        </div>
      </div>
    </div>
  );
}
