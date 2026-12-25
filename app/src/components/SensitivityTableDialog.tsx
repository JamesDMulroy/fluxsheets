import { useState, useCallback } from "react";
import { X, Table2, Play } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { letterToCol, cellKey } from "../lib/cellUtils";
import { computeDataTable1D, computeDataTable2D } from "../lib/solverEngine";
import type { DataTable1DResult, DataTable2DResult } from "../lib/solverEngine";
import { recalcSheet } from "../lib/formulaEngine";
import { useDialogA11y } from "../hooks/useDialogA11y";

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  const col = letterToCol(m[1]);
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

export function parseSensitivityNumberList(text: string): number[] {
  return text
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(s => s !== "")
    .map(Number)
    .filter(n => Number.isFinite(n));
}

const parseNumList = parseSensitivityNumberList;

export function generateRange(start: number, end: number, step: number): number[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(step) || step <= 0) return [];
  const count = Math.max(0, Math.floor((end + step * 0.001 - start) / step) + 1);
  if (count > 10000) return [];
  const nums: number[] = [];
  for (let i = 0; i < count; i++) {
    nums.push(Math.round((start + i * step) * 1e10) / 1e10);
  }
  return nums;
}

export function withTemporaryInputs<T>(cells: Map<string, any>, inputs: Array<[string, { value: unknown }]>, evaluate: () => T): T {
  const originals = inputs.map(([key]) => [key, cells.get(key)] as const);
  try {
    for (const [key, cell] of inputs) cells.set(key, { ...cells.get(key), ...cell });
    return evaluate();
  } finally {
    for (const [key, original] of originals) {
      if (original === undefined) cells.delete(key);
      else cells.set(key, original);
    }
  }
}

export function SensitivityTableDialog({ onClose }: { onClose: () => void }) {
  const { dialogRef, dialogProps } = useDialogA11y(true);
  const theme = useAppStore(s => s.settings.theme);
  const dark = theme === "dark";
  const activeSheet = useSheetStore(s => s.activeSheet);
  const sheets = useSheetStore(s => s.sheets);
  const styles = useSheetStore(s => s.styles);
  const setCellValue = useSheetStore(s => s.setCellValue);

  const [mode, setMode] = useState<"1d" | "2d">("1d");
  const [formulaCellRef, setFormulaCellRef] = useState("");
  const [inputCellRef1, setInputCellRef1] = useState("");
  const [inputCellRef2, setInputCellRef2] = useState("");
  const [rangeMode, setRangeMode] = useState<"list" | "range">("range");
  const [valueList1, setValueList1] = useState("");
  const [rangeStart1, setRangeStart1] = useState("0");
  const [rangeEnd1, setRangeEnd1] = useState("100");
  const [rangeStep1, setRangeStep1] = useState("10");
  const [valueList2, setValueList2] = useState("");
  const [rangeStart2, setRangeStart2] = useState("0");
  const [rangeEnd2, setRangeEnd2] = useState("100");
  const [rangeStep2, setRangeStep2] = useState("10");
  const [result1D, setResult1D] = useState<DataTable1DResult | null>(null);
  const [result2D, setResult2D] = useState<DataTable2DResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getInputValues = useCallback((idx: 1 | 2): number[] => {
    if (rangeMode === "list") {
      return parseNumList(idx === 1 ? valueList1 : valueList2);
    }
    const s = parseFloat(idx === 1 ? rangeStart1 : rangeStart2);
    const e = parseFloat(idx === 1 ? rangeEnd1 : rangeEnd2);
    const st = parseFloat(idx === 1 ? rangeStep1 : rangeStep2);
    if (isNaN(s) || isNaN(e) || isNaN(st)) return [];
    return generateRange(s, e, st);
  }, [rangeMode, valueList1, valueList2, rangeStart1, rangeEnd1, rangeStep1, rangeStart2, rangeEnd2, rangeStep2]);

  const handleCompute = useCallback(() => {
    setError(null);
    setResult1D(null);
    setResult2D(null);

    try {
      const fCell = parseCellRef(formulaCellRef);
      if (!fCell) throw new Error("Invalid formula cell reference");

      const iCell1 = parseCellRef(inputCellRef1);
      if (!iCell1) throw new Error("Invalid input cell 1 reference");

      const sheet = activeSheet();
      const formulaCellData = sheet.cells.get(cellKey(fCell.row, fCell.col));
      if (!formulaCellData?.formula) throw new Error("Formula cell must contain a formula");

      const inputValues1 = getInputValues(1);
      if (inputValues1.length === 0) throw new Error("No input values specified");

      if (mode === "1d") {
        const evaluate = (inputVal: number): number => {
          // Temporarily set input cell
          const key = cellKey(iCell1.row, iCell1.col);
          return withTemporaryInputs(sheet.cells, [[key, { value: inputVal }]], () => {
            recalcSheet(sheet, styles, sheets);
            const fData = sheet.cells.get(cellKey(fCell.row, fCell.col));
            return typeof fData?.value === "number" ? fData.value : parseFloat(String(fData?.value ?? 0)) || 0;
          });
        };

        const res = computeDataTable1D(
          { inputValues: inputValues1, inputCell: cellKey(iCell1.row, iCell1.col), formulaCell: cellKey(fCell.row, fCell.col), orientation: "column" },
          evaluate,
        );

        recalcSheet(sheet, styles, sheets);

        setResult1D(res);
      } else {
        const iCell2 = parseCellRef(inputCellRef2);
        if (!iCell2) throw new Error("Invalid input cell 2 reference");

        const inputValues2 = getInputValues(2);
        if (inputValues2.length === 0) throw new Error("No column input values specified");

        const evaluate = (rowVal: number, colVal: number): number => {
          const key1 = cellKey(iCell1.row, iCell1.col);
          const key2 = cellKey(iCell2.row, iCell2.col);
          return withTemporaryInputs(sheet.cells, [[key1, { value: rowVal }], [key2, { value: colVal }]], () => {
            recalcSheet(sheet, styles, sheets);
            const fData = sheet.cells.get(cellKey(fCell.row, fCell.col));
            return typeof fData?.value === "number" ? fData.value : parseFloat(String(fData?.value ?? 0)) || 0;
          });
        };

        const res = computeDataTable2D(
          {
            rowInputValues: inputValues1,
            colInputValues: inputValues2,
            rowInputCell: cellKey(iCell1.row, iCell1.col),
            colInputCell: cellKey(iCell2.row, iCell2.col),
            formulaCell: cellKey(fCell.row, fCell.col),
          },
          evaluate,
        );

        recalcSheet(sheet, styles, sheets);

        setResult2D(res);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [mode, formulaCellRef, inputCellRef1, inputCellRef2, getInputValues, activeSheet, sheets, styles]);

  const handleInsertToSheet = useCallback(() => {
    if (result1D) {
      // Insert as a column: input values in first col, outputs in second
      const startRow = 0;
      const startCol = Math.max(0, ...Array.from(activeSheet().cells.keys()).map(k => parseInt(k.split(",")[1]) + 2));
      setCellValue(startRow, startCol, inputCellRef1);
      setCellValue(startRow, startCol + 1, formulaCellRef);
      result1D.inputs.forEach((v, i) => {
        setCellValue(startRow + 1 + i, startCol, String(v));
        setCellValue(startRow + 1 + i, startCol + 1, String(result1D.outputs[i]));
      });
    }
    if (result2D) {
      const startRow = 0;
      const startCol = Math.max(0, ...Array.from(activeSheet().cells.keys()).map(k => parseInt(k.split(",")[1]) + 2));
      // Header row: col input values
      setCellValue(startRow, startCol, `${inputCellRef1} \\ ${inputCellRef2}`);
      result2D.colInputs.forEach((v, i) => {
        setCellValue(startRow, startCol + 1 + i, String(v));
      });
      // Data rows
      result2D.rowInputs.forEach((rv, ri) => {
        setCellValue(startRow + 1 + ri, startCol, String(rv));
        result2D.outputs[ri].forEach((val, ci) => {
          setCellValue(startRow + 1 + ri, startCol + 1 + ci, String(val));
        });
      });
    }
  }, [result1D, result2D, activeSheet, setCellValue, inputCellRef1, inputCellRef2, formulaCellRef]);

  const bg = dark ? "bg-gray-800" : "bg-white";
  const text = dark ? "text-gray-100" : "text-gray-900";
  const border = dark ? "border-gray-600" : "border-gray-300";
  const inputBg = dark ? "bg-gray-700 text-gray-100" : "bg-white text-gray-900";
  const cellBg = dark ? "bg-gray-700" : "bg-gray-50";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Sensitivity / Data Tables"
        className={`${bg} ${text} rounded-lg shadow-xl w-[620px] max-h-[90vh] flex flex-col`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-600">
          <div className="flex items-center gap-2">
            <Table2 size={18} className="text-green-400" />
            <h2 className="font-semibold">Sensitivity / Data Tables</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-gray-600 rounded"><X size={16} /></button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Mode toggle */}
          <div className="flex gap-2">
            <button
              onClick={() => setMode("1d")}
              className={`px-3 py-1.5 rounded text-sm ${mode === "1d" ? "bg-green-700 text-white" : dark ? "bg-gray-700" : "bg-gray-200"}`}
            >
              1-Variable
            </button>
            <button
              onClick={() => setMode("2d")}
              className={`px-3 py-1.5 rounded text-sm ${mode === "2d" ? "bg-green-700 text-white" : dark ? "bg-gray-700" : "bg-gray-200"}`}
            >
              2-Variable
            </button>
          </div>

          {/* Cell references */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Formula Cell</label>
              <input
                value={formulaCellRef}
                onChange={e => setFormulaCellRef(e.target.value)}
                placeholder="e.g. C1"
                className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm font-mono`}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{mode === "1d" ? "Input Cell" : "Row Input Cell"}</label>
              <input
                value={inputCellRef1}
                onChange={e => setInputCellRef1(e.target.value)}
                placeholder="e.g. A1"
                className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm font-mono`}
              />
            </div>
          </div>

          {mode === "2d" && (
            <div>
              <label className="block text-sm font-medium mb-1">Column Input Cell</label>
              <input
                value={inputCellRef2}
                onChange={e => setInputCellRef2(e.target.value)}
                placeholder="e.g. B1"
                className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm font-mono`}
              />
            </div>
          )}

          {/* Input value mode */}
          <div className="flex gap-2">
            <button
              onClick={() => setRangeMode("range")}
              className={`px-3 py-1.5 rounded text-sm ${rangeMode === "range" ? "bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)]" : dark ? "bg-gray-700" : "bg-gray-200"}`}
            >
              Range (start/end/step)
            </button>
            <button
              onClick={() => setRangeMode("list")}
              className={`px-3 py-1.5 rounded text-sm ${rangeMode === "list" ? "bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)]" : dark ? "bg-gray-700" : "bg-gray-200"}`}
            >
              Custom List
            </button>
          </div>

          {/* Input values - Row / Input 1 */}
          <div>
            <label className="block text-sm font-medium mb-1">{mode === "2d" ? "Row Input Values" : "Input Values"}</label>
            {rangeMode === "range" ? (
              <div className="grid grid-cols-3 gap-2">
                <input value={rangeStart1} onChange={e => setRangeStart1(e.target.value)} placeholder="Start" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
                <input value={rangeEnd1} onChange={e => setRangeEnd1(e.target.value)} placeholder="End" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
                <input value={rangeStep1} onChange={e => setRangeStep1(e.target.value)} placeholder="Step" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
              </div>
            ) : (
              <input value={valueList1} onChange={e => setValueList1(e.target.value)} placeholder="1, 2, 5, 10, 20" className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
            )}
          </div>

          {mode === "2d" && (
            <div>
              <label className="block text-sm font-medium mb-1">Column Input Values</label>
              {rangeMode === "range" ? (
                <div className="grid grid-cols-3 gap-2">
                  <input value={rangeStart2} onChange={e => setRangeStart2(e.target.value)} placeholder="Start" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
                  <input value={rangeEnd2} onChange={e => setRangeEnd2(e.target.value)} placeholder="End" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
                  <input value={rangeStep2} onChange={e => setRangeStep2(e.target.value)} placeholder="Step" className={`px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
                </div>
              ) : (
                <input value={valueList2} onChange={e => setValueList2(e.target.value)} placeholder="1, 2, 5, 10, 20" className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
              )}
            </div>
          )}

          {/* Compute */}
          <button
            onClick={handleCompute}
            className="flex items-center gap-2 px-4 py-2 bg-green-700 text-white rounded hover:bg-green-800"
          >
            <Play size={16} />
            Compute
          </button>

          {error && (
            <div className="p-3 bg-red-900/30 border border-red-700 rounded text-sm text-red-300">{error}</div>
          )}

          {/* 1D Results */}
          {result1D && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Results</h3>
              <div className="max-h-48 overflow-auto border rounded">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={cellBg}>
                      <th className="px-3 py-1.5 text-left border-b">Input</th>
                      <th className="px-3 py-1.5 text-left border-b">Output</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result1D.inputs.map((inp, i) => (
                      <tr key={i} className={i % 2 === 0 ? "" : cellBg}>
                        <td className="px-3 py-1 font-mono">{inp}</td>
                        <td className="px-3 py-1 font-mono">{result1D.outputs[i].toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                onClick={handleInsertToSheet}
                className="px-3 py-1.5 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)]"
              >
                Insert into Sheet
              </button>
            </div>
          )}

          {/* 2D Results */}
          {result2D && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Results</h3>
              <div className="max-h-64 overflow-auto border rounded">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={cellBg}>
                      <th className="px-2 py-1.5 border-b"></th>
                      {result2D.colInputs.map((c, i) => (
                        <th key={i} className="px-2 py-1.5 text-right border-b font-mono">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result2D.rowInputs.map((r, ri) => (
                      <tr key={ri} className={ri % 2 === 0 ? "" : cellBg}>
                        <td className="px-2 py-1 font-mono font-semibold">{r}</td>
                        {result2D.outputs[ri].map((val, ci) => (
                          <td key={ci} className="px-2 py-1 text-right font-mono">{val.toFixed(2)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                onClick={handleInsertToSheet}
                className="px-3 py-1.5 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)]"
              >
                Insert into Sheet
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

