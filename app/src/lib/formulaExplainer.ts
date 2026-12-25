export interface FormulaExplanation {
  summary: string;
  steps: string[];
  referencedSheets: string[];
  functions: string[];
  warnings: string[];
}

const FUNCTION_DESCRIPTIONS: Record<string, string> = {
  SUM: 'adds values together',
  AVERAGE: 'returns the arithmetic mean',
  IF: 'branches based on a condition',
  XLOOKUP: 'looks up a value and returns a matching result',
  VLOOKUP: 'looks up a value in the first column of a range',
  INDEX: 'returns a value by position',
  MATCH: 'returns the position of a lookup value',
  COUNTIF: 'counts cells that satisfy a condition',
  SUMIF: 'adds cells that satisfy a condition',
  FILTER: 'returns rows or values matching criteria',
  LET: 'stores intermediate names inside a formula',
  LAMBDA: 'creates a reusable inline function',
};

export function explainFormula(formula: string): FormulaExplanation {
  const raw = formula.trim();
  const normalized = raw.startsWith('=') ? raw.slice(1) : raw;
  const functions = [...normalized.matchAll(/([A-Z][A-Z0-9\.]*)\s*\(/gi)].map((m) => m[1].toUpperCase());
  const referencedSheets = [...new Set([...normalized.matchAll(/(?:'([^']+)'|([A-Za-z0-9_]+))!/g)].map((m) => m[1] || m[2]).filter(Boolean))] as string[];
  const steps: string[] = [];
  const warnings: string[] = [];

  if (/[%]/.test(normalized)) warnings.push('Uses percent arithmetic — verify expected percentage precedence.');
  if (/\bOFFSET\b|\bINDIRECT\b/i.test(normalized)) warnings.push('Contains volatile functions that may recalculate frequently.');
  if (/\$[A-Z]+\$?\d+/.test(normalized) || /[A-Z]+\$\d+/.test(normalized)) steps.push('Includes absolute references that stay anchored when filled.');
  if (referencedSheets.length) steps.push(`Pulls data from ${referencedSheets.join(', ')}.`);
  if (/[:,]/.test(normalized)) steps.push('Aggregates or compares one or more ranges.');

  for (const fn of functions) {
    steps.push(`${fn} ${FUNCTION_DESCRIPTIONS[fn] ?? 'performs a spreadsheet calculation'}.`);
  }

  if (!steps.length) {
    if (/^[A-Z]+\d+(\s*[+\-*/^]\s*[A-Z]+\d+)+$/i.test(normalized)) {
      steps.push('Combines cell references with arithmetic operators.');
    } else {
      steps.push('Evaluates the expression from left to right using normal spreadsheet precedence.');
    }
  }

  const summary = functions.length
    ? `Uses ${functions.join(', ')} to compute the final value.`
    : 'Calculates a value from cell references and operators.';

  return { summary, steps, referencedSheets, functions, warnings };
}
