import type { Sheet, CellStyle } from "../types";
import { isLegacyMillis, serialFromMs } from "./dates";
import { isDateTimeFormat } from "./csvParser";

export function migrateLegacyDates(sheets: Sheet[], styles: CellStyle[], timeZone?: string): number {
  let converted = 0;
  for (const sheet of sheets) {
    for (const cell of sheet.cells.values()) {
      if (cell.formula !== undefined || typeof cell.value !== "number" || !isLegacyMillis(cell.value)) continue;
      if (typeof cell.styleIndex !== "number") continue;
      const format = styles[cell.styleIndex]?.numberFormat;
      if (typeof format !== "string" || !isDateTimeFormat(format)) continue;
      const serial = serialFromMs(cell.value, timeZone);
      if (serial === null) continue;
      cell.value = serial;
      converted++;
    }
  }
  return converted;
}
