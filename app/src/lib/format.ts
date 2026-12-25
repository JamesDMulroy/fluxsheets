import type { CellValue } from "../types";
import { formatCellValue, parseInput } from "./numberFormat";

export function formatNumber(value: number, format = "#,##0.00"): string {
  return formatCellValue(value, format);
}

export function formatCurrency(value: number, format = "$#,##0.00"): string {
  return formatCellValue(value, format);
}

export function formatDate(serial: number, format = "mm/dd/yyyy"): string {
  return formatCellValue(serial, format);
}

export function formatPercent(value: number, format = "0.00%"): string {
  return formatCellValue(value, format);
}

export function formatCellDisplay(value: CellValue, format?: string): string {
  return formatCellValue(value, format);
}

export function parseCellInput(input: string): CellValue {
  return parseInput(input);
}
