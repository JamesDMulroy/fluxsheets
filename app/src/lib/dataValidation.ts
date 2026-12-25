import type { Sheet, DataValidationRule, CellValue } from '../types/index';
import { parseDateText } from './dateText';

export interface ValidationResult {
  valid: boolean;
  message?: string;
  errorStyle?: 'stop' | 'warning' | 'info';
}

/** Find the validation rule for a given cell */
export function getValidationRule(sheet: Sheet, row: number, col: number): DataValidationRule | null {
  if (!sheet.validationRules) return null;
  for (const rule of sheet.validationRules) {
    const { start, end } = rule.range;
    const r0 = Math.min(start.row, end.row);
    const r1 = Math.max(start.row, end.row);
    const c0 = Math.min(start.col, end.col);
    const c1 = Math.max(start.col, end.col);
    if (row >= r0 && row <= r1 && col >= c0 && col <= c1) {
      return rule;
    }
  }
  return null;
}

/** Validate a cell value against a validation rule. Returns error message or null if valid. */
export function validateCell(value: CellValue, rule: DataValidationRule): string | null {
  const result = validateValue(value, rule);
  return result.valid ? null : (result.message ?? 'Validation failed');
}

/** Full validation returning structured result */
export function validateValue(value: CellValue, rule: DataValidationRule): ValidationResult {
  if (value === null || value === '' || value === undefined) {
    if (rule.allowBlank) return { valid: true };
    return {
      valid: false,
      message: rule.errorMessage || 'Value is required',
      errorStyle: rule.errorStyle || 'stop',
    };
  }

  switch (rule.type) {
    case 'list': {
      const items = getListItems(rule);
      const strVal = String(value);
      if (!items.includes(strVal)) {
        return {
          valid: false,
          message: rule.errorMessage || `Value must be one of: ${items.join(', ')}`,
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      return { valid: true };
    }

    case 'number':
    case 'integer': {
      const num = typeof value === 'number' ? value : parseFloat(String(value));
      if (isNaN(num)) {
        return {
          valid: false,
          message: rule.errorMessage || 'Value must be a number',
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      if (rule.type === 'integer' && !Number.isInteger(num)) {
        return {
          valid: false,
          message: rule.errorMessage || 'Value must be a whole number',
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      return checkOperator(num, rule);
    }

    case 'date': {
      const dateVal = toSerial(value);
      if (dateVal === null) {
        return {
          valid: false,
          message: rule.errorMessage || 'Value must be a valid date',
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      return checkDateOperator(dateVal, rule);
    }

    case 'textLength': {
      const len = String(value).length;
      return checkOperator(len, rule);
    }

    case 'custom': {
      // Custom formula: value1 is a formula expression
      // For now, evaluate simple comparisons or always pass if no formula
      if (!rule.value1) return { valid: true };
      let result: boolean;
      try {
        result = evaluateCustomFormula(rule.value1, value);
      } catch {
        return {
          valid: false,
          message: 'This custom rule is not supported, so the value was not accepted.',
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      if (!result) {
        return {
          valid: false,
          message: rule.errorMessage || 'Custom validation failed',
          errorStyle: rule.errorStyle || 'stop',
        };
      }
      return { valid: true };
    }

    default:
      return { valid: true };
  }
}

/** A cell value or rule bound as an Excel serial day, or null when unreadable. */
function toSerial(value: CellValue | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const str = String(value).trim();
  if (!str) return null;
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(str)) return Number(str);
  return parseDateText(str);
}

function checkOperator(val: number, rule: DataValidationRule): ValidationResult {
  const { operator: op, value1: v1Str, value2: v2Str, errorMessage, errorStyle } = rule;
  if (!op) return { valid: true };
  const v1 = parseFloat(v1Str || '0');
  const v2 = parseFloat(v2Str || '0');
  const err: ValidationResult = {
    valid: false,
    message: errorMessage || 'Value does not meet validation criteria',
    errorStyle: errorStyle || 'stop',
  };

  switch (op) {
    case 'between': return (val >= v1 && val <= v2) ? { valid: true } : err;
    case 'notBetween': return (val < v1 || val > v2) ? { valid: true } : err;
    case 'equal': return val === v1 ? { valid: true } : err;
    case 'notEqual': return val !== v1 ? { valid: true } : err;
    case 'greaterThan': return val > v1 ? { valid: true } : err;
    case 'lessThan': return val < v1 ? { valid: true } : err;
    case 'greaterOrEqual': return val >= v1 ? { valid: true } : err;
    case 'lessOrEqual': return val <= v1 ? { valid: true } : err;
    default: return { valid: true };
  }
}

function checkDateOperator(ts: number, rule: DataValidationRule): ValidationResult {
  const { operator: op, value1: v1Str, value2: v2Str, errorMessage, errorStyle } = rule;
  if (!op) return { valid: true };

  const err: ValidationResult = {
    valid: false,
    message: errorMessage || 'Date does not meet validation criteria',
    errorStyle: errorStyle || 'stop',
  };

  const t1 = toSerial(v1Str);
  const t2 = toSerial(v2Str);
  const needsSecond = op === 'between' || op === 'notBetween';
  if (t1 === null || (needsSecond && t2 === null)) return err;
  const hi = t2 ?? 0;
  const day = Math.floor(ts);

  switch (op) {
    case 'between': return (ts >= t1 && ts <= hi) ? { valid: true } : err;
    case 'notBetween': return (ts < t1 || ts > hi) ? { valid: true } : err;
    case 'equal': return day === Math.floor(t1) ? { valid: true } : err;
    case 'notEqual': return day !== Math.floor(t1) ? { valid: true } : err;
    case 'greaterThan': return ts > t1 ? { valid: true } : err;
    case 'lessThan': return ts < t1 ? { valid: true } : err;
    case 'greaterOrEqual': return ts >= t1 ? { valid: true } : err;
    case 'lessOrEqual': return ts <= t1 ? { valid: true } : err;
    default: return { valid: true };
  }
}

/** Evaluate a custom formula-like expression against a value.
 *  Supports simple expressions: the cell value is referenced as `VALUE`.
 *  Examples: "VALUE>0", "VALUE<100", "LEN(VALUE)>3", "MOD(VALUE,2)=0"
 *
 *  Uses a safe recursive-descent parser instead of eval().
 */
function evaluateCustomFormula(formula: string, value: CellValue): boolean {
  {
    const numVal = typeof value === 'number' ? value : parseFloat(String(value));
    const strVal = String(value ?? '');

    let expr = formula.trim();
    // Expand built-in functions to numeric literals before parsing
    expr = expr.replace(/\bLEN\s*\(\s*VALUE\s*\)/gi, String(strVal.length));
    expr = expr.replace(/\bMOD\s*\(\s*VALUE\s*,\s*(\d+)\s*\)/gi, (_m, divisor) => {
      return String(isNaN(numVal) ? 0 : numVal % parseInt(divisor));
    });
    expr = expr.replace(/\bABS\s*\(\s*VALUE\s*\)/gi, String(isNaN(numVal) ? 0 : Math.abs(numVal)));
    expr = expr.replace(/\bINT\s*\(\s*VALUE\s*\)/gi, String(isNaN(numVal) ? 0 : Math.floor(numVal)));
    // Replace VALUE with the numeric or quoted string representation
    if (!isNaN(numVal)) {
      expr = expr.replace(/\bVALUE\b/g, String(numVal));
    } else {
      expr = expr.replace(/\bVALUE\b/g, JSON.stringify(strVal));
    }

    // Normalize comparison operators
    expr = expr.replace(/<>/g, '!=');

    const result = safeEvalComparison(expr);
    return !!result;
  }
}

// ---- Safe recursive-descent parser for comparison/arithmetic expressions ----
// Supports: numbers, quoted strings, +, -, *, /, %, parentheses, and comparisons (=, ==, !=, <, >, <=, >=)

type SToken = { type: 'NUM'; val: number } | { type: 'STR'; val: string } | { type: 'OP'; val: string } | { type: 'EOF' };

function safeTokenize(input: string): SToken[] {
  const tokens: SToken[] = [];
  let i = 0;
  while (i < input.length) {
    if (input[i] === ' ' || input[i] === '\t') { i++; continue; }
    // String literal
    if (input[i] === '"') {
      let s = ''; i++;
      while (i < input.length && input[i] !== '"') {
        if (input[i] === '\\' && i + 1 < input.length) { s += input[i + 1]; i += 2; }
        else { s += input[i]; i++; }
      }
      if (i >= input.length) throw new Error('Unterminated string');
      i++; // closing quote
      tokens.push({ type: 'STR', val: s });
      continue;
    }
    // Number (including negatives after an operator or at start)
    if ((input[i] >= '0' && input[i] <= '9') || input[i] === '.') {
      let num = '';
      while (i < input.length && ((input[i] >= '0' && input[i] <= '9') || input[i] === '.')) { num += input[i]; i++; }
      tokens.push({ type: 'NUM', val: parseFloat(num) });
      continue;
    }
    // Multi-char operators
    const two = input.substring(i, i + 2);
    if (two === '<=' || two === '>=' || two === '!=' || two === '==') {
      tokens.push({ type: 'OP', val: two }); i += 2; continue;
    }
    // Single-char operators
    if ('+-*/%()<>='.includes(input[i])) {
      tokens.push({ type: 'OP', val: input[i] }); i++; continue;
    }
    throw new Error(`Unsupported character: ${input[i]}`);
  }
  tokens.push({ type: 'EOF' });
  return tokens;
}

function safeEvalComparison(input: string): number | string | boolean {
  const tokens = safeTokenize(input);
  let pos = 0;

  function peek(): SToken { return tokens[pos] ?? { type: 'EOF' }; }
  function advance(): SToken { return tokens[pos++]; }

  // comparison = additive (('=' | '==' | '!=' | '<' | '>' | '<=' | '>=') additive)?
  function comparison(): number | string {
    let left = additive();
    const t = peek();
    if (t.type === 'OP' && (t.val === '=' || t.val === '==' || t.val === '!=' || t.val === '<' || t.val === '>' || t.val === '<=' || t.val === '>=')) {
      advance();
      const right = additive();
      const ln = typeof left === 'number' ? left : parseFloat(String(left));
      const rn = typeof right === 'number' ? right : parseFloat(String(right));
      const useNum = !isNaN(ln) && !isNaN(rn);
      switch (t.val) {
        case '=': case '==': return (useNum ? ln === rn : String(left) === String(right)) ? 1 : 0;
        case '!=': return (useNum ? ln !== rn : String(left) !== String(right)) ? 1 : 0;
        case '<': return (useNum ? ln < rn : false) ? 1 : 0;
        case '>': return (useNum ? ln > rn : false) ? 1 : 0;
        case '<=': return (useNum ? ln <= rn : false) ? 1 : 0;
        case '>=': return (useNum ? ln >= rn : false) ? 1 : 0;
      }
    }
    return left;
  }

  // additive = multiplicative (('+' | '-') multiplicative)*
  function additive(): number | string {
    let left = multiplicative();
    while (true) {
      const t = peek();
      if (t.type === 'OP' && (t.val === '+' || t.val === '-')) {
        advance();
        const right = multiplicative();
        const ln = typeof left === 'number' ? left : parseFloat(String(left));
        const rn = typeof right === 'number' ? right : parseFloat(String(right));
        left = t.val === '+' ? ln + rn : ln - rn;
      } else break;
    }
    return left;
  }

  // multiplicative = unary (('*' | '/' | '%') unary)*
  function multiplicative(): number | string {
    let left = unary();
    while (true) {
      const t = peek();
      if (t.type === 'OP' && (t.val === '*' || t.val === '/' || t.val === '%')) {
        advance();
        const right = unary();
        const ln = typeof left === 'number' ? left : parseFloat(String(left));
        const rn = typeof right === 'number' ? right : parseFloat(String(right));
        if (t.val === '*') left = ln * rn;
        else if (t.val === '/') left = rn !== 0 ? ln / rn : 0;
        else left = rn !== 0 ? ln % rn : 0;
      } else break;
    }
    return left;
  }

  // unary = ('-' | '+') unary | primary
  function unary(): number | string {
    const t = peek();
    if (t.type === 'OP' && (t.val === '-' || t.val === '+')) {
      advance();
      const val = unary();
      const n = typeof val === 'number' ? val : parseFloat(String(val));
      return t.val === '-' ? -n : n;
    }
    return primary();
  }

  // primary = NUMBER | STRING | '(' comparison ')'
  function primary(): number | string {
    const t = peek();
    if (t.type === 'NUM') { advance(); return t.val; }
    if (t.type === 'STR') { advance(); return t.val; }
    if (t.type === 'OP' && t.val === '(') {
      advance();
      const val = comparison();
      if (peek().type !== 'OP' || (peek() as { val: string }).val !== ')') throw new Error('Missing closing parenthesis');
      advance();
      return val;
    }
    throw new Error('Expected a value');
  }

  const result = comparison();
  if (peek().type !== 'EOF') throw new Error('Unexpected trailing input');
  return result;
}

/** Get list items for dropdown validation */
export function getListItems(rule: DataValidationRule): string[] {
  if (rule.type !== 'list' || !rule.value1) return [];
  return rule.value1.split(',').map(s => s.trim()).filter(Boolean);
}

/** Get a human-readable description of a validation rule */
export function describeRule(rule: DataValidationRule): string {
  switch (rule.type) {
    case 'list': {
      const items = (rule.value1 || '').slice(0, 40);
      return `List: ${items}${(rule.value1 || '').length > 40 ? '...' : ''}`;
    }
    case 'number':
    case 'integer': {
      const typeName = rule.type === 'integer' ? 'Whole number' : 'Number';
      if (!rule.operator) return typeName;
      return `${typeName} ${operatorLabel(rule.operator)} ${rule.value1 || ''}${rule.value2 ? ` and ${rule.value2}` : ''}`;
    }
    case 'date': {
      if (!rule.operator) return 'Date';
      return `Date ${operatorLabel(rule.operator)} ${rule.value1 || ''}${rule.value2 ? ` and ${rule.value2}` : ''}`;
    }
    case 'textLength': {
      if (!rule.operator) return 'Text length';
      return `Text length ${operatorLabel(rule.operator)} ${rule.value1 || ''}${rule.value2 ? ` and ${rule.value2}` : ''}`;
    }
    case 'custom':
      return `Custom: ${(rule.value1 || '').slice(0, 30)}`;
    default:
      return rule.type;
  }
}

function operatorLabel(op: string): string {
  const labels: Record<string, string> = {
    between: 'between',
    notBetween: 'not between',
    equal: '=',
    notEqual: '!=',
    greaterThan: '>',
    lessThan: '<',
    greaterOrEqual: '>=',
    lessOrEqual: '<=',
  };
  return labels[op] || op;
}
