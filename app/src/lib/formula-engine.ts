import type { ASTNode, CellValue, Sheet } from "../types";
import {
  adjustFormula,
  buildDependencyGraph,
  evaluateFormula,
  getDependencies,
  parseFormula,
  recalcDirty,
  recalcSheet,
} from "./formulaEngine";

export type CellGetter = (row: number, col: number, sheetName?: string) => CellValue;

export interface FormulaEvaluation {
  value: CellValue;
  dependencies: string[];
  ast: ASTNode;
}

export function parseFormulaExpression(formula: string): ASTNode {
  const normalized = formula.startsWith("=") ? formula.slice(1) : formula;
  return parseFormula(normalized);
}

export function evaluateFormulaExpression(formula: string, getCell: CellGetter): FormulaEvaluation {
  const normalized = formula.startsWith("=") ? formula.slice(1) : formula;
  const ast = parseFormula(normalized);
  const result = evaluateFormula(normalized, getCell);
  return {
    value: result.value,
    dependencies: getDependencies(ast),
    ast,
  };
}

export function recalculateWorkbookSheet(sheet: Sheet, styles: unknown[], workbook?: Sheet[]): Map<string, import("../types").Cell> {
  return recalcSheet(sheet, styles, workbook);
}

export function recalculateWorkbookDirty(sheet: Sheet, dirtyCells: Set<string>, workbook?: Sheet[]): void {
  recalcDirty(sheet, dirtyCells, workbook);
}

export {
  adjustFormula,
  buildDependencyGraph,
  evaluateFormula,
  getDependencies,
  parseFormula,
};

