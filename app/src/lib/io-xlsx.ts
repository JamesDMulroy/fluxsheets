import { importXlsx, exportXlsx } from "../services/xlsxService";

/**
 * SheetJS workbook I/O wrapper.
 * The heavy lifting remains in the xlsx service so the existing workbook/style
 * import-export path stays consistent across the app.
 */
export async function importXlsxWorkbook(): Promise<string | null> {
  return importXlsx();
}

export async function exportXlsxWorkbook(defaultFileName: string): Promise<void> {
  await exportXlsx(defaultFileName);
}

