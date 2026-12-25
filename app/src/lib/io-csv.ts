import { importCSVToSheet } from "./fileTypes";
import { parseCSV, toCSV } from "./csvParser";
import { maxUsedCol, maxUsedRow } from "./cellUtils";
import type { CellStyle, Sheet } from "../types";
import { pickOpenFile, pickSaveFile, readTextFile as readText, writeTextFile as writeText } from "./fileAccess";

export async function importCsvFromDialog(): Promise<{ sheet: Sheet; fileName: string; formats: Map<string, string> } | null> {
  const path = await pickOpenFile([{ name: "CSV", extensions: ["csv", "tsv", "txt"] }]);
  if (!path) return null;
  const text = await readText(path);
  const extension = path.split(".").pop()?.toLowerCase();
  let delimiter = ",";
  if (extension === "tsv") {
    delimiter = "\t";
  } else {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    if (firstLine.includes("\t") && !firstLine.includes(",")) delimiter = "\t";
    else if (firstLine.includes(";") && !firstLine.includes(",")) delimiter = ";";
    else if (firstLine.includes("|") && !firstLine.includes(",")) delimiter = "|";
  }

  const { cells, formats } = parseCSV(text, delimiter);
  const fileName = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "Import";
  return { sheet: importCSVToSheet(cells, fileName), fileName, formats };
}

export async function exportSheetToCsv(sheet: Sheet, defaultFileName: string, styles: CellStyle[] = []): Promise<string | null> {
  const path = await pickSaveFile(`${defaultFileName.replace(/\.[^.]+$/, "")}.csv`, [{ name: "CSV", extensions: ["csv"] }]);
  if (!path) return null;

  const csv = toCSV(sheet.cells, maxUsedRow(sheet), maxUsedCol(sheet), styles);
  await writeText(path, csv);
  return path;
}
