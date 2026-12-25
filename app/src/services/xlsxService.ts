import type * as XLSX_NS from 'xlsx';
import { createSheet, generateSheetId } from '../lib/fileTypes';
import { xlsxFileSizeError, xlsxCellCountError, MAX_XLSX_FILE_BYTES } from '../lib/dataImport';
import { usesUnsupportedFeature } from '../lib/unsupportedFormulas';
import { useSheetStore } from '../store/sheetStore';
import type { Sheet, Cell, CellStyle, MergedRange } from '../types';
import { buildXlsxStyle, xlsxCellStyleToOurs } from './xlsxStyle';
import { buildXlsxStyleResolver, type WorkbookFiles } from './xlsxStyleXml';

// ── Import ────────────────────────────────────────────────

/** Import an XLSX workbook with style, merge, and column width preservation. */
export async function importXlsx(): Promise<string | null> {
  try {
    const { pickOpenFile, readBinaryFile, FILE_TOO_LARGE } = await import('../lib/fileAccess');
    // Untrusted workbooks are parsed with the current SheetJS build, which carries the
    // parser fixes. xlsx-js-style (an older fork) is used only to WRITE styled workbooks.
    const XLSX = await import('xlsx');

    const path = await pickOpenFile([{ name: 'Spreadsheet', extensions: ['xlsx', 'xls', 'ods', 'xml'] }]);
    if (!path) return null;
    const fname = path.split(/[\\/]/).pop() ?? 'Import';

    // DoS guard: Rust refuses oversized workbooks from the file size BEFORE reading them into memory.
    let data: Uint8Array;
    try {
      data = await readBinaryFile(path, MAX_XLSX_FILE_BYTES);
    } catch (err) {
      if (!String(err).includes(FILE_TOO_LARGE)) throw err;
      const { useAppStore } = await import('../store/appStore');
      useAppStore.setState({ fileNotice: { message: xlsxFileSizeError(MAX_XLSX_FILE_BYTES + 1) ?? 'This workbook is too large to import.', action: 'open-file' } });
      return null;
    }
    // cellStyles: true enables reading cell style objects; bookFiles: true retains the
    // decompressed archive entries so we can reconstruct font/border/alignment directly
    // from xl/styles.xml (the reader only surfaces fill onto `.s` — see xlsxStyleXml.ts).
    const workbook = XLSX.read(data, {
      type: 'array',
      cellStyles: true,
      cellNF: true,
      cellDates: false,
      sheetStubs: true,
      bookFiles: true,
    });

    const sharedStyles: CellStyle[] = [];

    // DoS guard: the import loop below iterates EVERY cell in each sheet's !ref
    // range, so a corrupt/hostile range (e.g. A1:XFD1048576) would hang the app.
    // Bound the total before doing ANY per-cell work — including the style parse below.
    let totalCells = 0;
    for (const name of workbook.SheetNames) {
      const ref = (workbook.Sheets[name] as XLSX_NS.WorkSheet)['!ref'];
      if (!ref) continue;
      const range = XLSX.utils.decode_range(ref);
      totalCells += (range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1);
    }
    const cellError = xlsxCellCountError(totalCells);
    if (cellError) {
      const { useAppStore } = await import('../store/appStore');
      useAppStore.setState({ fileNotice: { message: cellError, action: 'open-file' } });
      return null;
    }

    // Import-side style reconstruction from the raw OOXML. Built AFTER the cell-count
    // guard so a file crammed with millions of styled cells can't drive the style parse
    // before rejection. Null for non-xlsx inputs / unparseable archives — callers then
    // fall back to the reader's lossy `.s`. buildXlsxStyleResolver additionally caps the total
    // decompressed OOXML it will regex-scan (XLSX.read already decompressed it above), returning
    // null (→ fallback) past the ceiling so a huge styles.xml can't burn CPU on the parse.
    const styleResolver = buildXlsxStyleResolver(
      (workbook as { files?: WorkbookFiles }).files,
      workbook.SheetNames,
    );

    function getStyleIndex(s: CellStyle): number {
      const json = JSON.stringify(s);
      const idx = sharedStyles.findIndex(x => JSON.stringify(x) === json);
      if (idx >= 0) return idx;
      sharedStyles.push(s);
      return sharedStyles.length - 1;
    }

    let unsupportedFormulaCount = 0;
    const sheets: Sheet[] = workbook.SheetNames.map(name => {
      const ws = workbook.Sheets[name]! as XLSX_NS.WorkSheet;
      const sheet = createSheet(generateSheetId(), name);

      const ref = ws['!ref'];
      if (!ref) return sheet;

      const range = XLSX.utils.decode_range(ref);

      // Read cells
      for (let r = range.s.r; r <= range.e.r; r++) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const xlCell = ws[addr] as XLSX_NS.CellObject | undefined;
          if (!xlCell) continue;

          const cell: Cell = { value: null };

          // Value
          if (xlCell.t === 'n') cell.value = typeof xlCell.v === 'number' ? xlCell.v : Number(xlCell.v);
          else if (xlCell.t === 'b') cell.value = Boolean(xlCell.v);
          else if ((xlCell.t === 's' || (xlCell as any).t === 'str')) cell.value = xlCell.v != null ? String(xlCell.v) : null;
          else if (xlCell.t === 'd') cell.value = xlCell.w ?? String(xlCell.v);
          else if (xlCell.v != null) cell.value = String(xlCell.v);

          // Formula
          if (xlCell.f) {
            cell.formula = xlCell.f;
            if (usesUnsupportedFeature(xlCell.f)) unsupportedFormulaCount++;
          }

          // Style. Prefer the full style reconstructed from xl/styles.xml (font/fill/border/
          // alignment/numFmt); fall back to the reader's lossy `.s` (fill only) for non-xlsx
          // inputs or when the archive could not be parsed.
          const xmlStyle = styleResolver?.get(name, addr);
          // When the style came from the authoritative styles.xml parse, its fills are
          // real (the resolver skips default/index-0 fills) — do NOT apply the reader-path
          // noise suppression that drops yellow/black fills.
          const ourStyle = xlsxCellStyleToOurs(xmlStyle ?? (xlCell as any).s, xmlStyle != null);
          if (ourStyle) cell.styleIndex = getStyleIndex(ourStyle);

          // Number format on cell: honor the reader's resolved `.z` when the style parse did
          // not already carry one (keeps the pre-existing numFmt behavior intact).
          if (xlCell.z && typeof xlCell.z === 'string' && !ourStyle?.numberFormat) {
            const s: CellStyle = ourStyle ?? {};
            s.numberFormat = xlCell.z;
            cell.styleIndex = getStyleIndex(s);
          }

          sheet.cells.set(`${r},${c}`, cell);
        }
      }

      // Column widths
      const colInfo = ws['!cols'] as XLSX_NS.ColInfo[] | undefined;
      if (colInfo) {
        colInfo.forEach((ci, idx) => {
          if (ci?.wch) {
            // wch is width in characters, convert to pixels (~7px per char)
            sheet.columns.set(idx, { width: Math.max(40, Math.round(ci.wch * 7)) });
          } else if (ci?.wpx) {
            sheet.columns.set(idx, { width: Math.max(40, ci.wpx) });
          }
        });
      }

      // Row heights
      const rowInfo = ws['!rows'] as XLSX_NS.RowInfo[] | undefined;
      if (rowInfo) {
        rowInfo.forEach((ri, idx) => {
          if (ri?.hpx) sheet.rows.set(idx, { height: Math.max(16, ri.hpx) });
          else if (ri?.hpt) sheet.rows.set(idx, { height: Math.max(16, Math.round(ri.hpt * 1.33)) });
        });
      }

      // Merged cells
      const merges = ws['!merges'] as XLSX_NS.Range[] | undefined;
      if (merges && merges.length > 0) {
        sheet.mergedCells = merges.map(m => ({
          startRow: m.s.r,
          startCol: m.s.c,
          endRow: m.e.r,
          endCol: m.e.c,
        } as MergedRange));
      }

      // Frozen rows/cols
      const panes = (ws as any)['!panes'] as { xSplit?: number; ySplit?: number } | undefined;
      if (panes) {
        if (panes.ySplit) sheet.frozenRows = panes.ySplit;
        if (panes.xSplit) sheet.frozenCols = panes.xSplit;
      }

      return sheet;
    });

    if (sheets.length === 0) return null;
    useSheetStore.getState().loadSheets(sheets, sharedStyles, 0);
    if (unsupportedFormulaCount > 0) {
      const { useAppStore } = await import('../store/appStore');
      const n = unsupportedFormulaCount;
      if (!useAppStore.getState?.()?.fileNotice) {
        useAppStore.setState({ fileNotice: { message: `${n} formula${n === 1 ? '' : 's'} use features not supported yet (array constants or whole-column references); they show #ERROR!.`, action: 'info' } });
      }
    }
    return fname;
  } catch (e) {
    console.error('importXlsx error:', e);
    return null;
  }
}

// ── Export ────────────────────────────────────────────────

/** Export current workbook to .xlsx with styles and merges. */
export async function exportXlsx(defaultFileName: string): Promise<void> {
  try {
    const { pickSaveFile, writeBinaryFile } = await import('../lib/fileAccess');
    // xlsx-js-style: drop-in fork of SheetJS that HONORS cell `.s` style objects on write
    // (community `xlsx` silently drops them — B1). Same utils/read/write API surface.
    const XLSX = await import('xlsx-js-style');

    const path = await pickSaveFile(`${defaultFileName.replace(/\.fxs$/, '')}.xlsx`, [{ name: 'Spreadsheet', extensions: ['xlsx', 'ods', 'xml'] }]);
    if (!path) return;

    const { sheets, styles } = useSheetStore.getState();
    const wb = XLSX.utils.book_new();

    for (const sheet of sheets) {
      let maxR = 0, maxC = 0;
      for (const key of sheet.cells.keys()) {
        const [r, c] = key.split(',').map(Number);
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
      }

      const ws: XLSX_NS.WorkSheet = {} as XLSX_NS.WorkSheet;
      const range = { s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } };
      (ws as any)['!ref'] = XLSX.utils.encode_range(range);

      for (let r = 0; r <= maxR; r++) {
        for (let c = 0; c <= maxC; c++) {
          const cell = sheet.cells.get(`${r},${c}`);
          if (!cell || (cell.value === null && !cell.formula)) continue;
          const addr = XLSX.utils.encode_cell({ r, c });
          const xlCell: XLSX_NS.CellObject & { s?: Record<string, unknown> } = { t: 'z', v: undefined } as any;

          const val = cell.computedValue !== undefined ? cell.computedValue : cell.value;
          if (typeof val === 'number') { xlCell.t = 'n'; xlCell.v = val; }
          else if (typeof val === 'boolean') { xlCell.t = 'b'; xlCell.v = val; }
          else if (typeof val === 'string' && val !== '') { xlCell.t = 's'; xlCell.v = val; }
          else { xlCell.t = 'z'; }

          if (cell.formula) xlCell.f = cell.formula;

          // Apply style
          if (cell.styleIndex != null && styles[cell.styleIndex]) {
            const st = styles[cell.styleIndex];
            xlCell.s = buildXlsxStyle(st);
          }

          (ws as any)[addr] = xlCell;
        }
      }

      // Column widths
      if (sheet.columns.size > 0) {
        const colInfo: XLSX_NS.ColInfo[] = [];
        for (const [idx, colDef] of sheet.columns) {
          while (colInfo.length <= idx) colInfo.push({});
          colInfo[idx] = { wpx: colDef.width };
        }
        (ws as any)['!cols'] = colInfo;
      }

      // Row heights
      if (sheet.rows.size > 0) {
        const rowInfo: XLSX_NS.RowInfo[] = [];
        for (const [idx, rowDef] of sheet.rows) {
          while (rowInfo.length <= idx) rowInfo.push({});
          rowInfo[idx] = { hpx: rowDef.height };
        }
        (ws as any)['!rows'] = rowInfo;
      }

      // Merged cells
      if (sheet.mergedCells && sheet.mergedCells.length > 0) {
        (ws as any)['!merges'] = sheet.mergedCells.map(m => ({
          s: { r: m.startRow, c: m.startCol },
          e: { r: m.endRow, c: m.endCol },
        }));
      }

      XLSX.utils.book_append_sheet(wb, ws, sheet.name);
    }

    const lower = path.toLowerCase();
    const bookType = lower.endsWith('.ods') ? 'ods' : lower.endsWith('.xml') ? 'xlml' : 'xlsx';
    const buf = XLSX.write(wb, { bookType, type: 'array', cellStyles: true });
    await writeBinaryFile(path, new Uint8Array(buf));
  } catch (e) {
    console.error('exportXlsx error:', e);
  }
}

