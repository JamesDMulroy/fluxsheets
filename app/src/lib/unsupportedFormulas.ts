/** Formula features the engine does not support yet: array constants and whole-column/row references. */

const QUOTED_TEXT = /"(?:[^"]|"")*"/g;
const WHOLE_COLUMN = /(?<![A-Za-z0-9_.$])\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}(?![A-Za-z0-9_(])/;
const WHOLE_ROW = /(?<![A-Za-z0-9_.$])\$?\d+:\$?\d+(?![A-Za-z0-9_(])/;

export function usesUnsupportedFeature(formula: string): boolean {
  const code = formula.replace(QUOTED_TEXT, '""');
  return /[{}]/.test(code) || WHOLE_COLUMN.test(code) || WHOLE_ROW.test(code);
}

export function countUnsupportedFormulas(formulas: Iterable<string>): number {
  let n = 0;
  for (const f of formulas) if (usesUnsupportedFeature(f)) n++;
  return n;
}
