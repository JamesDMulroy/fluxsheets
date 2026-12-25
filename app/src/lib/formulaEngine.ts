import type { ASTNode, CellValue, Cell, Sheet, CellKey, Selection } from "../types";
import { APP_VERSION } from "./appVersion";
import { cellKey, letterToCol, colToLetter } from "./cellUtils";
import { evalExpand, evalXLOOKUPArray, evalXMATCHArray } from "./arrayFormulas";
import { parseSheet3DRef, expandSheet3DSheets, parseA1ToRowCol, parseA1Range } from "./sheet3DRefs";
import { aggregate as pivotAggregate } from "./pivotEngine";
import type { PivotAggregation } from "../types";
import { serialFromParts, partsFromSerial, serialFromMs, zonedParts, MAX_SERIAL } from "./dates";
import { parseDateText } from "./dateText";
import { formatCellValue } from "./numberFormat";

// ===== Named Range Registry (set from sheetStore) =====

interface NamedRangeResolution {
  range: Selection;
  sheetName?: string;
  formula?: string;
}

let _namedRangeResolver: ((name: string) => NamedRangeResolution | null) | null = null;

export function setNamedRangeResolver(fn: (name: string) => NamedRangeResolution | null): void {
  _namedRangeResolver = fn;
}

// ===== Used area (finding 2132:1004: huge ranges must not be walked cell by cell) =====
/** Ranges up to this many cells are read exactly (positional functions keep their meaning). */
export const MAX_EXACT_RANGE_CELLS = 1_000_000;
/** Last used row/col (0-based, inclusive; -1 when empty) of a sheet, by name (undefined = current). */
let _usedAreaProvider: ((sheetName?: string) => { maxRow: number; maxCol: number } | null) | null = null;

export function setUsedAreaProvider(fn: ((sheetName?: string) => { maxRow: number; maxCol: number } | null) | null): void {
  _usedAreaProvider = fn;
}

/**
 * The cells a range walker may visit. Ranges up to MAX_EXACT_RANGE_CELLS are exact; a larger one
 * (whole columns, A1:XFD1048576) is clamped to the used area of ITS sheet (cells beyond are empty).
 * Without a used area (no sheet context, unknown sheet) it fails closed with #REF!.
 * Every range walker goes through this, so no function walks millions of empty cells.
 */
export function clampRange(
  start: { row: number; col: number }, end: { row: number; col: number }, sheetName?: string,
): { r1: number; c1: number; r2: number; c2: number } {
  const r1 = Math.min(start.row, end.row), c1 = Math.min(start.col, end.col);
  let r2 = Math.max(start.row, end.row), c2 = Math.max(start.col, end.col);
  if ((r2 - r1 + 1) * (c2 - c1 + 1) > MAX_EXACT_RANGE_CELLS) {
    const used = _usedAreaProvider?.(sheetName);
    if (!used) throw new Error("#REF!");
    r2 = Math.min(r2, used.maxRow);
    c2 = Math.min(c2, used.maxCol);
  }
  return { r1, c1, r2, c2 };
}

// ===== Formula Checker (for ISFORMULA — set from sheetStore) =====

let _formulaChecker: ((row: number, col: number, sheetName?: string) => boolean) | null = null;

// ===== IMPORTDATA / IMPORTHTML handler (set from sheetStore/Tauri bridge) =====
// Returns the cached result string (or null if fetch not yet complete / not wired)
let _importDataHandler: ((url: string, type: string, index?: number) => CellValue | null) | null = null;
export function setImportDataHandler(fn: ((url: string, type: string, index?: number) => CellValue | null) | null): void {
  _importDataHandler = fn;
}

// ===== IMPORTRANGE handler (set from sheetStore) =====
// IMPORTRANGE(source, range) imports a cell range from ANOTHER LOCAL .fxs workbook (confined
// filesystem read — NOT network). Returns null while the async read is pending (→ #GETTING_DATA),
// an error sentinel string ("#REF!"/"#VALUE!"/"#ERROR!"), or a JSON-encoded 2-D value array that
// the IMPORTRANGE array-builtin decodes and spills.
let _importRangeHandler: ((source: string, range: string) => CellValue | null) | null = null;
export function setImportRangeHandler(fn: ((source: string, range: string) => CellValue | null) | null): void {
  _importRangeHandler = fn;
}

// ===== AI cell function handler (set from appStore after AI config) =====
// Returns the cached result (or null if async not yet resolved)
let _aiCellHandler: ((prompt: string, context: string) => CellValue | null) | null = null;
export function setAICellHandler(fn: ((prompt: string, context: string) => CellValue | null) | null): void {
  _aiCellHandler = fn;
}

// The id of the sheet currently being recalculated. recalcSheet/recalcDirty set this for the
// duration of a pass so async-cell handlers (e.g. =AI()) can identify the OWNING sheet of the
// cell they resolve — which is NOT necessarily the store's "active" sheet: during loadSheets the
// active id is committed only AFTER the initial recalc, so reading activeSheet() there is stale.
// null outside a recalc pass (a bare evaluateFormula call), which callers treat as "not the demo".
let _currentRecalcSheetId: string | null = null;
export function getCurrentRecalcSheetId(): string | null {
  return _currentRecalcSheetId;
}

// ===== =JS() cell function handler =====
// Synchronous cache wrapper: async evalJSCell writes result back, handler returns cached or #COMPUTING
let _jsCellHandler: ((code: string, args: CellValue[]) => CellValue | null) | null = null;
export function setJsCellHandler(fn: ((code: string, args: CellValue[]) => CellValue | null) | null): void {
  _jsCellHandler = fn;
}

export function setFormulaChecker(fn: (row: number, col: number, sheetName?: string) => boolean): void {
  _formulaChecker = fn;
}

// ===== Sheet Info Resolver (for SHEET / SHEETS functions) =====

let _sheetInfoResolver: (() => { count: number; activeIndex: number; names: string[] }) | null = null;

export function setSheetInfoResolver(fn: () => { count: number; activeIndex: number; names: string[] }): void {
  _sheetInfoResolver = fn;
}

// ===== AST Cache (avoids re-parsing identical formula strings) =====

const _astCache = new Map<string, ASTNode>();

function getCachedAST(formula: string): ASTNode {
  let ast = _astCache.get(formula);
  if (!ast) {
    ast = new Parser(tokenize(formula)).parse();
    _astCache.set(formula, ast);
  }
  return ast;
}

// ===== Dependency Graph Cache (per sheet id) =====

interface DepGraphCache {
  graph: Map<CellKey, Set<CellKey>>;
  /** Formula string snapshot per cell — used to detect stale entries */
  formulaSnapshot: Map<CellKey, string>;
}

const _depGraphCaches = new Map<string, DepGraphCache>();

/** Invalidate a single cell's entry in the cached dep graph and update it.
 *  If the cell's formula changed (or was added/removed), only that row
 *  of the adjacency list is rebuilt — the rest stays intact.
 */
export function invalidateDepGraphCell(sheet: Sheet, key: CellKey): void {
  const cache = _depGraphCaches.get(sheet.id);
  if (!cache) return; // no cache yet — buildDependencyGraph will create one

  const cell = sheet.cells.get(key);
  const oldFormula = cache.formulaSnapshot.get(key);
  const newFormula = cell?.formula ?? undefined;

  if (oldFormula === newFormula) return; // nothing changed

  // Remove old entry
  cache.graph.delete(key);
  cache.formulaSnapshot.delete(key);

  // Add new entry if cell has a formula
  if (newFormula) {
    try {
      const ast = getCachedAST(newFormula);
      const deps = getDependencies(ast);
      cache.graph.set(key, new Set(deps));
      cache.formulaSnapshot.set(key, newFormula);
    } catch {
      // invalid formula — no deps
    }
  }
}

/** Clear all formula caches (AST + dep graphs). Call on file open / sheet restructure. */
export function clearFormulaCache(sheetId?: string): void {
  if (sheetId) {
    _depGraphCaches.delete(sheetId);
  } else {
    _depGraphCaches.clear();
    _astCache.clear();
  }
}

// ===== Math Helpers =====

/** Error function (erf) approximation — Abramowitz & Stegun formula 7.1.26 */
function erf(x: number): number {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const t = 1.0 / (1.0 + p * Math.abs(x));
  const y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return sign * y;
}

/** Factorial function */
function factorial(n: number): number {
  if (n < 0) return NaN;
  if (n <= 1) return 1;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

/** Regularized incomplete beta function — I_x(a, b) */
function regularizedBetaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Use continued fraction (Lentz algorithm)
  const lnBeta = lnGamma(a) + lnGamma(b) - lnGamma(a + b);
  const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lnBeta) / a;
  // Simple series approximation for small x
  if (x < (a + 1) / (a + b + 2)) {
    return front * betaCF(x, a, b);
  }
  return 1 - (Math.exp(Math.log(1 - x) * b + Math.log(x) * a - lnBeta) / b) * betaCF(1 - x, b, a);
}

function betaCF(x: number, a: number, b: number): number {
  const maxIter = 200;
  let qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-10) break;
  }
  return h;
}

/** Regularized incomplete gamma function P(a, x) = gamma(a, x) / Gamma(a) */
function regularizedGammaInc(a: number, x: number): number {
  if (x < 0) return 0;
  if (x === 0) return 0;
  if (x < a + 1) {
    // Series representation
    let sum = 1 / a, term = 1 / a;
    for (let n = 1; n < 200; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-10) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  // Continued fraction
  let f = 1e-30, c2 = 1e-30, d2 = 1 / (x + 1 - a);
  f = d2;
  for (let n = 1; n < 200; n++) {
    const an = -n * (n - a);
    const bn = x + 2 * n + 1 - a;
    d2 = bn + an * d2; if (Math.abs(d2) < 1e-30) d2 = 1e-30;
    c2 = bn + an / c2; if (Math.abs(c2) < 1e-30) c2 = 1e-30;
    d2 = 1 / d2;
    const del = d2 * c2;
    f *= del;
    if (Math.abs(del - 1) < 1e-10) break;
  }
  return 1 - f * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}

/** T-distribution CDF approximation */
function tDistCDF(t: number, df: number): number {
  const x = df / (df + t * t);
  return 1 - 0.5 * regularizedBetaInc(x, df / 2, 0.5);
}

/** Inverse normal (probit) — rational approximation (Beasley-Springer-Moro) */
function normalInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p === 0.5) return 0;
  // Rational approximation
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0];
  const pLow = 0.02425, pHigh = 1 - pLow;
  let q: number, r: number;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  }
  if (p <= pHigh) {
    q = p - 0.5; r = q * q;
    return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
}

/** Parse complex number string "a+bi" into [real, imaginary] */
function parseComplex(s: string): [number, number] {
  if (!s || typeof s !== "string") return [0, 0];
  // Handle pure real
  const cleaned = s.trim();
  if (!cleaned.includes("i") && !cleaned.includes("j")) return [parseFloat(cleaned) || 0, 0];
  // Handle pure imaginary
  const pureIm = cleaned.match(/^([+-]?\d*\.?\d*)[ij]$/);
  if (pureIm) return [0, pureIm[1] === "" || pureIm[1] === "+" ? 1 : pureIm[1] === "-" ? -1 : parseFloat(pureIm[1])];
  // Handle a+bi or a-bi
  const m = cleaned.match(/^([+-]?\d+\.?\d*)([+-]\d*\.?\d*)[ij]$/);
  if (m) return [parseFloat(m[1]), m[2] === "+" ? 1 : m[2] === "-" ? -1 : parseFloat(m[2])];
  return [0, 0];
}

/** Format complex number as string */
function formatComplex(re: number, im: number): string {
  if (Math.abs(im) < 1e-15) return `${re}`;
  if (Math.abs(re) < 1e-15) return `${im}i`;
  return im > 0 ? `${re}+${im}i` : `${re}${im}i`;
}

/** Bessel function of the first kind J_n(x) — series */
function besselJ(x: number, n: number): number {
  let sum = 0;
  for (let k = 0; k < 50; k++) {
    const term = ((-1) ** k / (factorial(k) * factorial(k + n))) * (x / 2) ** (2 * k + n);
    sum += term;
    if (Math.abs(term) < 1e-15) break;
  }
  return sum;
}

/** Modified Bessel function of the first kind I_n(x) — series */
function besselI(x: number, n: number): number {
  let sum = 0;
  for (let k = 0; k < 50; k++) {
    const term = (1 / (factorial(k) * factorial(k + n))) * (x / 2) ** (2 * k + n);
    sum += term;
    if (Math.abs(term) < 1e-15) break;
  }
  return sum;
}

/** Bessel function of the second kind Y_n(x) — approximation via J */
function besselY(x: number, n: number): number {
  // Weber's formula: Y_n(x) = (J_n(x) cos(n*pi) - J_{-n}(x)) / sin(n*pi)
  // For integer n, use limiting form
  if (Number.isInteger(n)) {
    // Series approximation for Y_0 and recurrence for Y_n
    if (n === 0) {
      const euler = 0.5772156649;
      let sum = (2 / Math.PI) * ((Math.log(x / 2) + euler) * besselJ(x, 0));
      for (let k = 1; k < 50; k++) {
        let hk = 0; for (let j = 1; j <= k; j++) hk += 1 / j;
        sum += (2 / Math.PI) * ((-1) ** (k + 1) * hk / (factorial(k) ** 2)) * (x / 2) ** (2 * k);
      }
      return sum;
    }
    // Use forward recurrence from Y_0 and Y_1
    const y0 = besselY(x, 0);
    if (n === 0) return y0;
    let ym1 = y0;
    let y1 = (2 / Math.PI / x) - besselJ(x, 1) * Math.cos(Math.PI) / Math.sin(Math.PI) || (besselJ(x, 0) * 2 / (Math.PI * x) - besselY(x, 0) * 0 + (2 * besselJ(x, 0) * Math.log(x / 2) - besselJ(x, 0)) * 2 / Math.PI);
    // Simplified Y_1 from series
    y1 = -(2 / (Math.PI * x)) + (2 / Math.PI) * Math.log(x / 2) * besselJ(x, 1);
    if (n === 1) return y1;
    for (let k = 1; k < n; k++) {
      const ynext = (2 * k / x) * y1 - ym1;
      ym1 = y1; y1 = ynext;
    }
    return y1;
  }
  return (besselJ(x, n) * Math.cos(n * Math.PI) - besselJ(x, -n)) / Math.sin(n * Math.PI);
}

/** Modified Bessel function of the second kind K_n(x) — approximation */
function besselK(x: number, n: number): number {
  // K_n(x) = (pi/2) * (I_{-n}(x) - I_n(x)) / sin(n*pi) for non-integer n
  // For integer n, use limiting form
  if (n === 0) {
    let sum = -(Math.log(x / 2) + 0.5772156649) * besselI(x, 0);
    for (let k = 0; k < 50; k++) {
      let hk = 0; for (let j = 1; j <= k; j++) hk += 1 / j;
      sum += (hk / factorial(k) ** 2) * (x / 2) ** (2 * k);
      if (k > 5 && Math.abs((x / 2) ** (2 * k) / factorial(k) ** 2) < 1e-15) break;
    }
    return sum;
  }
  // Use recurrence K_{n+1}(x) = K_{n-1}(x) + (2n/x) K_n(x)
  const k0 = besselK(x, 0);
  if (n === 0) return k0;
  let km1 = k0;
  let k1 = (1 / x) + besselK(x, 0) * 0; // K_1 approximation
  k1 = -(Math.log(x / 2) + 0.5772156649) * besselI(x, 1) + (1 / x);
  if (n === 1) return k1;
  for (let k = 1; k < n; k++) {
    const knext = km1 + (2 * k / x) * k1;
    km1 = k1; k1 = knext;
  }
  return k1;
}

// ===== Tokenizer =====

type TokenType =
  | "NUMBER" | "STRING" | "BOOLEAN" | "CELL" | "RANGE" | "FUNCTION"
  | "SHEET_CELL" | "SHEET_RANGE" | "SHEET_3D_CELL" | "SHEET_3D_RANGE" | "NAME"
  | "LPAREN" | "RPAREN" | "COMMA" | "COLON"
  | "PLUS" | "MINUS" | "MULT" | "DIV" | "POWER" | "CONCAT" | "PERCENT"
  | "EQ" | "NEQ" | "LT" | "GT" | "LTE" | "GTE"
  | "EOF";

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = formula;

  while (i < s.length) {
    // Skip whitespace
    if (s[i] === " " || s[i] === "\t") { i++; continue; }

    // String literal
    if (s[i] === '"') {
      let str = "";
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && i + 1 < s.length) { str += s[i + 1]; i += 2; }
        else { str += s[i]; i++; }
      }
      i++; // closing quote
      tokens.push({ type: "STRING", value: str });
      continue;
    }

    // Number
    if ((s[i] >= "0" && s[i] <= "9") || (s[i] === "." && i + 1 < s.length && s[i + 1] >= "0" && s[i + 1] <= "9")) {
      let num = "";
      while (i < s.length && ((s[i] >= "0" && s[i] <= "9") || s[i] === ".")) { num += s[i]; i++; }
      tokens.push({ type: "NUMBER", value: num });
      continue;
    }

    // 3D sheet reference: Sheet1:Sheet3!A1 or 'Sheet 1':'Sheet 3'!A1:B2
    // Try a greedy candidate scan first; if parseSheet3DRef accepts, emit;
    // otherwise fall through to the regular quoted/unquoted sheet refs below.
    if (s[i] === "'" || /[A-Za-z_]/.test(s[i])) {
      let j = i;
      // Walk: optional 'quoted' name (or unquoted), then ':' , then optional 'quoted' / unquoted, then '!', then A1[:A1]
      const tryParse = (): { token: TokenType; value: string; len: number } | null => {
        let k = j;
        // First sheet name
        if (s[k] === "'") {
          k++;
          while (k < s.length && s[k] !== "'") k++;
          if (k >= s.length) return null;
          k++;
        } else {
          while (k < s.length && /[A-Za-z0-9_]/.test(s[k])) k++;
        }
        if (s[k] !== ":") return null;
        k++;
        // Second sheet name
        if (s[k] === "'") {
          k++;
          while (k < s.length && s[k] !== "'") k++;
          if (k >= s.length) return null;
          k++;
        } else {
          while (k < s.length && /[A-Za-z0-9_]/.test(s[k])) k++;
        }
        if (s[k] !== "!") return null;
        k++;
        // A1 cell (possibly with $) followed optionally by :A1
        const a1Start = k;
        while (k < s.length && /[A-Za-z0-9$]/.test(s[k])) k++;
        if (k === a1Start) return null;
        if (s[k] === ":") {
          k++;
          const a1Start2 = k;
          while (k < s.length && /[A-Za-z0-9$]/.test(s[k])) k++;
          if (k === a1Start2) return null;
        }
        const candidate = s.substring(j, k);
        const parsed = parseSheet3DRef(candidate);
        if (!parsed) return null;
        return {
          token: parsed.kind === "3d-cell" ? "SHEET_3D_CELL" : "SHEET_3D_RANGE",
          value: candidate,
          len: k - j,
        };
      };
      const t3d = tryParse();
      if (t3d) {
        tokens.push({ type: t3d.token, value: t3d.value });
        i += t3d.len;
        continue;
      }
    }

    // Quoted sheet reference: 'Sheet Name'!A1 or 'Sheet Name'!A1:B2
    if (s[i] === "'") {
      const qStart = i + 1;
      i++;
      while (i < s.length && s[i] !== "'") i++;
      const sheetName = s.substring(qStart, i);
      i++; // skip closing '
      if (i < s.length && s[i] === "!") {
        i++; // skip !
        let ref = "";
        while (i < s.length && /[A-Za-z0-9$]/.test(s[i])) { ref += s[i]; i++; }
        if (i < s.length && s[i] === ":") {
          ref += ":"; i++;
          while (i < s.length && /[A-Za-z0-9$]/.test(s[i])) { ref += s[i]; i++; }
          tokens.push({ type: "SHEET_RANGE", value: `${sheetName}!${ref}` });
        } else {
          tokens.push({ type: "SHEET_CELL", value: `${sheetName}!${ref}` });
        }
        continue;
      }
      // Fallback: treat as string
      tokens.push({ type: "STRING", value: sheetName });
      continue;
    }

    // Cell ref, range, function, or boolean
    if ((s[i] === "$" || (s[i] >= "A" && s[i] <= "Z") || (s[i] >= "a" && s[i] <= "z"))) {
      let word = "";
      const start = i;
      // Collect $, letters, digits
      while (i < s.length && (/[A-Za-z0-9$_]/.test(s[i]))) { word += s[i]; i++; }
      // Dotted function names (STDEV.S, PERCENTRANK.INC, T.TEST, NORM.S.DIST): only when the whole
      // dotted name is directly followed by "(", so cell references and numbers are unaffected.
      if (s[i] === ".") {
        let k = i;
        let ext = "";
        while (k < s.length && /[A-Za-z0-9._]/.test(s[k])) { ext += s[k]; k++; }
        if (s[k] === "(" && /^(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(ext)) { word += ext; i = k; }
      }

      // Unquoted sheet reference: Sheet1!A1 or Sheet1!A1:B2
      if (i < s.length && s[i] === "!") {
        const sheetName = word;
        i++; // skip !
        let ref = "";
        while (i < s.length && /[A-Za-z0-9$]/.test(s[i])) { ref += s[i]; i++; }
        if (i < s.length && s[i] === ":") {
          ref += ":"; i++;
          while (i < s.length && /[A-Za-z0-9$]/.test(s[i])) { ref += s[i]; i++; }
          tokens.push({ type: "SHEET_RANGE", value: `${sheetName}!${ref}` });
        } else {
          tokens.push({ type: "SHEET_CELL", value: `${sheetName}!${ref}` });
        }
        continue;
      }

      // Check for range (A1:B2)
      if (i < s.length && s[i] === ":") {
        const beforeColon = word;
        i++; // skip :
        let after = "";
        while (i < s.length && /[A-Za-z0-9$]/.test(s[i])) { after += s[i]; i++; }
        tokens.push({ type: "RANGE", value: `${beforeColon}:${after}` });
        continue;
      }

      const upper = word.toUpperCase();

      // Boolean
      if (upper === "TRUE" || upper === "FALSE") {
        tokens.push({ type: "BOOLEAN", value: upper });
        continue;
      }

      // Function (followed by open paren)
      if (i < s.length && s[i] === "(") {
        tokens.push({ type: "FUNCTION", value: upper });
        continue;
      }

      // Cell reference (matches $?[A-Z]+$?[0-9]+)
      if (/^\$?[A-Za-z]{1,3}\$?\d+$/.test(word)) {
        tokens.push({ type: "CELL", value: word.toUpperCase() });
        continue;
      }

      // Unknown identifier — could be a named range
      i = start;
      let ident = "";
      while (i < s.length && /[A-Za-z0-9_$]/.test(s[i])) { ident += s[i]; i++; }
      tokens.push({ type: "NAME", value: ident });
      continue;
    }

    // Operators and punctuation
    switch (s[i]) {
      case "(": tokens.push({ type: "LPAREN", value: "(" }); i++; break;
      case ")": tokens.push({ type: "RPAREN", value: ")" }); i++; break;
      case ",": tokens.push({ type: "COMMA", value: "," }); i++; break;
      case ":": tokens.push({ type: "COLON", value: ":" }); i++; break;
      case "+": tokens.push({ type: "PLUS", value: "+" }); i++; break;
      case "-": tokens.push({ type: "MINUS", value: "-" }); i++; break;
      case "*": tokens.push({ type: "MULT", value: "*" }); i++; break;
      case "/": tokens.push({ type: "DIV", value: "/" }); i++; break;
      case "^": tokens.push({ type: "POWER", value: "^" }); i++; break;
      case "&": tokens.push({ type: "CONCAT", value: "&" }); i++; break;
      case "%": tokens.push({ type: "PERCENT", value: "%" }); i++; break;
      case "=": tokens.push({ type: "EQ", value: "=" }); i++; break;
      case "<":
        if (i + 1 < s.length && s[i + 1] === "=") { tokens.push({ type: "LTE", value: "<=" }); i += 2; }
        else if (i + 1 < s.length && s[i + 1] === ">") { tokens.push({ type: "NEQ", value: "<>" }); i += 2; }
        else { tokens.push({ type: "LT", value: "<" }); i++; }
        break;
      case ">":
        if (i + 1 < s.length && s[i + 1] === "=") { tokens.push({ type: "GTE", value: ">=" }); i += 2; }
        else { tokens.push({ type: "GT", value: ">" }); i++; }
        break;
      case "{":
      case "}":
        // Array constants are not supported yet. Skipping the braces turned
        // SUMPRODUCT({1,2},{3,4}) into SUMPRODUCT(1,2,3,4) = 24 (Excel: 11), a silent
        // wrong answer, so the formula fails instead (shown as #ERROR!).
        throw new Error("Array constants ({...}) are not supported yet");
      default:
        i++; // skip unknown
    }
  }

  tokens.push({ type: "EOF", value: "" });
  return tokens;
}

// ===== Parser (recursive descent) =====

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token { return this.tokens[this.pos]; }
  private advance(): Token { return this.tokens[this.pos++]; }
  private expect(type: TokenType): Token {
    const t = this.advance();
    if (t.type !== type) throw new Error(`Expected ${type} but got ${t.type}`);
    return t;
  }

  parse(): ASTNode {
    const node = this.expression();
    if (this.peek().type !== "EOF") throw new Error("Unexpected token after expression");
    return node;
  }

  private expression(): ASTNode {
    return this.concat();
  }

  private concat(): ASTNode {
    let left = this.comparison();
    while (this.peek().type === "CONCAT") {
      this.advance();
      const right = this.comparison();
      left = { type: "binop", op: "&", left, right };
    }
    return left;
  }

  private comparison(): ASTNode {
    let left = this.addition();
    const compOps = ["EQ", "NEQ", "LT", "GT", "LTE", "GTE"] as TokenType[];
    while (compOps.includes(this.peek().type)) {
      const op = this.advance().value;
      const right = this.addition();
      left = { type: "binop", op, left, right };
    }
    return left;
  }

  private addition(): ASTNode {
    let left = this.multiplication();
    while (this.peek().type === "PLUS" || this.peek().type === "MINUS") {
      const op = this.advance().value;
      const right = this.multiplication();
      left = { type: "binop", op, left, right };
    }
    return left;
  }

  private multiplication(): ASTNode {
    let left = this.power();
    while (this.peek().type === "MULT" || this.peek().type === "DIV") {
      const op = this.advance().value;
      const right = this.power();
      left = { type: "binop", op, left, right };
    }
    return left;
  }

  private power(): ASTNode {
    let left = this.unary();
    while (this.peek().type === "POWER") {
      this.advance();
      const right = this.unary();
      left = { type: "binop", op: "^", left, right };
    }
    return left;
  }

  private unary(): ASTNode {
    if (this.peek().type === "MINUS") {
      this.advance();
      const operand = this.unary();
      return { type: "unary", op: "-", operand };
    }
    if (this.peek().type === "PLUS") {
      this.advance();
      return this.unary();
    }
    return this.postfix();
  }

  private postfix(): ASTNode {
    let left = this.primary();
    for (;;) {
      if (this.peek().type === "PERCENT") {
        this.advance();
        left = { type: "unary", op: "%", operand: left };
        continue;
      }
      // LAMBDA immediately-invoked: LAMBDA(p1,...,pN, body)(a1,...,aN).
      // Desugar to LET(p1,a1,...,pN,aN, body) — binding params to args and evaluating
      // the body is exactly LET's semantics, so no separate evaluator path is needed.
      if (this.peek().type === "LPAREN" && left.type === "function" && left.name === "LAMBDA") {
        this.advance(); // consume LPAREN
        const callArgs: ASTNode[] = [];
        if (this.peek().type !== "RPAREN") {
          callArgs.push(this.expression());
          while (this.peek().type === "COMMA") {
            this.advance();
            callArgs.push(this.expression());
          }
        }
        this.expect("RPAREN");
        // In LAMBDA(p1,...,pN, body) the parameters are optional; only the body is
        // required. A zero-parameter lambda LAMBDA(42)() is valid and evaluates its body.
        const body = left.args.length > 0 ? left.args[left.args.length - 1] : null;
        const params = left.args.slice(0, -1);
        if (!body || callArgs.length !== params.length) {
          // Missing body, or wrong number of arguments → #VALUE! (Excel semantics).
          left = { type: "string", value: "#VALUE!" };
        } else if (params.length === 0) {
          // Zero-parameter IIFE: no bindings, just evaluate the body.
          left = body;
        } else {
          const letArgs: ASTNode[] = [];
          for (let i = 0; i < params.length; i++) {
            letArgs.push(params[i]);
            letArgs.push(callArgs[i]);
          }
          letArgs.push(body);
          left = { type: "function", name: "LET", args: letArgs };
        }
        continue;
      }
      break;
    }
    return left;
  }

  private primary(): ASTNode {
    const t = this.peek();

    if (t.type === "NUMBER") {
      this.advance();
      const val = parseFloat(t.value);
      return { type: "number", value: val };
    }

    if (t.type === "STRING") {
      this.advance();
      return { type: "string", value: t.value };
    }

    if (t.type === "BOOLEAN") {
      this.advance();
      return { type: "boolean", value: t.value === "TRUE" };
    }

    if (t.type === "FUNCTION") {
      const name = this.advance().value;
      this.expect("LPAREN");
      const args: ASTNode[] = [];
      if (this.peek().type !== "RPAREN") {
        args.push(this.expression());
        while (this.peek().type === "COMMA") {
          this.advance();
          args.push(this.expression());
        }
      }
      this.expect("RPAREN");
      return { type: "function", name, args };
    }

    if (t.type === "RANGE") {
      this.advance();
      const parts = t.value.split(":");
      const s = parseCellRef(parts[0]);
      const e = parseCellRef(parts[1]);
      if (!s || !e) throw new Error(`Invalid range: ${t.value}`);
      return { type: "range", start: { row: s.row, col: s.col }, end: { row: e.row, col: e.col } };
    }

    if (t.type === "CELL") {
      this.advance();
      const ref = parseCellRef(t.value);
      if (!ref) throw new Error(`Invalid cell ref: ${t.value}`);
      return { type: "cell", row: ref.row, col: ref.col, absRow: ref.absRow, absCol: ref.absCol };
    }

    // Cross-sheet references: Sheet1!A1 or 'Sheet Name'!A1:B2
    if (t.type === "SHEET_CELL") {
      this.advance();
      const bangIdx = t.value.indexOf("!");
      const sheetName = t.value.substring(0, bangIdx);
      const ref = parseCellRef(t.value.substring(bangIdx + 1).toUpperCase());
      if (!ref) throw new Error(`Invalid sheet cell ref: ${t.value}`);
      return { type: "cell", row: ref.row, col: ref.col, absRow: ref.absRow, absCol: ref.absCol, sheetName };
    }

    if (t.type === "SHEET_RANGE") {
      this.advance();
      const bangIdx = t.value.indexOf("!");
      const sheetName = t.value.substring(0, bangIdx);
      const rangePart = t.value.substring(bangIdx + 1).toUpperCase();
      const parts = rangePart.split(":");
      const s = parseCellRef(parts[0]);
      const e = parseCellRef(parts[1]);
      if (!s || !e) throw new Error(`Invalid sheet range ref: ${t.value}`);
      return { type: "range", start: { row: s.row, col: s.col }, end: { row: e.row, col: e.col }, sheetName };
    }

    if (t.type === "SHEET_3D_CELL" || t.type === "SHEET_3D_RANGE") {
      this.advance();
      const parsed = parseSheet3DRef(t.value);
      if (!parsed) throw new Error(`Invalid 3D sheet ref: ${t.value}`);
      return {
        type: "sheet3d",
        firstSheet: parsed.firstSheet,
        lastSheet: parsed.lastSheet,
        ref: parsed.ref,
        refKind: parsed.kind === "3d-cell" ? "cell" : "range",
      };
    }

    if (t.type === "NAME") {
      this.advance();
      return { type: "namedRange", name: t.value };
    }

    if (t.type === "LPAREN") {
      this.advance();
      const expr = this.expression();
      this.expect("RPAREN");
      return { type: "paren", expr };
    }

    throw new Error(`Unexpected token: ${t.type} (${t.value})`);
  }
}

function parseCellRef(s: string): { row: number; col: number; absRow: boolean; absCol: boolean } | null {
  const m = s.match(/^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i);
  if (!m) return null;
  const col = letterToCol(m[2].toUpperCase());
  const row = parseInt(m[4], 10) - 1;
  if (!Number.isSafeInteger(row) || row < 0 || row >= 1048576 || col < 0 || col >= 16384) return null;
  return {
    absCol: m[1] === "$",
    col,
    absRow: m[3] === "$",
    row,
  };
}

export function parseFormula(formula: string): ASTNode {
  return getCachedAST(formula);
}

// ===== Dependency Tracking =====

/** Ranges up to this many cells list each cell; larger ones are one interval key (no enumeration). */
export const MAX_ENUMERATED_RANGE_CELLS = 64;
/** Interval dependency: "R:top:left:bottom:right" (0-based, inclusive). Matched by containment. */
export type RangeRect = { top: number; left: number; bottom: number; right: number };

export function rangeDepKey(r: RangeRect): CellKey {
  return `R:${r.top}:${r.left}:${r.bottom}:${r.right}`;
}

export function parseRangeDepKey(key: CellKey): RangeRect | null {
  if (!key.startsWith("R:")) return null;
  const [top, left, bottom, right] = key.slice(2).split(":").map(Number);
  return { top, left, bottom, right };
}

function pushRangeDeps(deps: CellKey[], r1: number, c1: number, r2: number, c2: number): void {
  const top = Math.min(r1, r2), bottom = Math.max(r1, r2), left = Math.min(c1, c2), right = Math.max(c1, c2);
  if ((bottom - top + 1) * (right - left + 1) > MAX_ENUMERATED_RANGE_CELLS) {
    deps.push(rangeDepKey({ top, left, bottom, right }));
    return;
  }
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) deps.push(cellKey(r, c));
  }
}

/**
 * Who reads a cell, for a dependency graph (formula -> deps): exact cell edges from a reverse index,
 * interval edges by containment. Build once per recalc; each lookup costs O(interval formulas).
 */
export function dependentsIndex(depGraph: Map<CellKey, Set<CellKey>>): (cell: CellKey) => Set<CellKey> {
  const exact = new Map<CellKey, Set<CellKey>>();
  const intervals: Array<{ formula: CellKey; rect: RangeRect }> = [];
  for (const [formula, deps] of depGraph) {
    for (const dep of deps) {
      const rect = parseRangeDepKey(dep);
      if (rect) { intervals.push({ formula, rect }); continue; }
      let s = exact.get(dep);
      if (!s) { s = new Set(); exact.set(dep, s); }
      s.add(formula);
    }
  }
  return (cell: CellKey) => {
    const out = new Set<CellKey>(exact.get(cell) ?? []);
    if (intervals.length) {
      const comma = cell.indexOf(",");
      const row = Number(cell.slice(0, comma)), col = Number(cell.slice(comma + 1));
      for (const { formula, rect } of intervals) {
        if (row >= rect.top && row <= rect.bottom && col >= rect.left && col <= rect.right) out.add(formula);
      }
    }
    return out;
  };
}

export function getDependencies(ast: ASTNode): CellKey[] {
  const deps: CellKey[] = [];
  function walk(node: ASTNode) {
    switch (node.type) {
      case "cell":
        deps.push(cellKey(node.row, node.col));
        break;
      case "range":
        pushRangeDeps(deps, node.start.row, node.start.col, node.end.row, node.end.col);
        break;
      case "namedRange": {
        // Resolve named range to actual range and add those deps
        const resolved = _namedRangeResolver?.(node.name);
        if (resolved) {
          const { range } = resolved;
          const r1 = Math.min(range.start.row, range.end.row);
          const r2 = Math.max(range.start.row, range.end.row);
          const c1 = Math.min(range.start.col, range.end.col);
          const c2 = Math.max(range.start.col, range.end.col);
          pushRangeDeps(deps, r1, c1, r2, c2);
        }
        break;
      }
      case "sheet3d": {
        // 3D ref: enumerate cells across all matched sheets in the workbook.
        // CellKey is row/col only (sheet-agnostic), so we add the cells once;
        // the recalculator will pick up changes on any sheet for those rows/cols.
        if (node.refKind === "cell") {
          const rc = parseA1ToRowCol(node.ref);
          if (rc) deps.push(cellKey(rc.row, rc.col));
        } else {
          const rg = parseA1Range(node.ref);
          if (rg) {
            const r1 = Math.min(rg.start.row, rg.end.row);
            const r2 = Math.max(rg.start.row, rg.end.row);
            const c1 = Math.min(rg.start.col, rg.end.col);
            const c2 = Math.max(rg.start.col, rg.end.col);
            for (let r = r1; r <= r2; r++) {
              for (let c = c1; c <= c2; c++) {
                deps.push(cellKey(r, c));
              }
            }
          }
        }
        break;
      }
      case "function":
        node.args.forEach(walk);
        break;
      case "binop":
        walk(node.left);
        walk(node.right);
        break;
      case "unary":
        walk(node.operand);
        break;
      case "paren":
        walk(node.expr);
        break;
    }
  }
  walk(ast);
  return deps;
}

/** Topological sort for formula recalculation order. Returns null on circular reference. */
export function topologicalSort(
  depGraph: Map<CellKey, Set<CellKey>>,
  dirty: Set<CellKey>
): CellKey[] | null {
  // Collect all cells that need recalc: dirty + anything that depends on dirty (transitive).
  // Interval (range) dependencies are matched by containment; each affected cell's dependents
  // are looked up once and reused for the ordering below.
  const affected = new Set<CellKey>();
  const queue = [...dirty];
  const dependentsOf = dependentsIndex(depGraph);
  const reverseDeps = new Map<CellKey, Set<CellKey>>();

  while (queue.length > 0) {
    const cell = queue.pop()!;
    if (affected.has(cell)) continue;
    affected.add(cell);
    const dependents = dependentsOf(cell);
    reverseDeps.set(cell, dependents);
    for (const d of dependents) {
      if (!affected.has(d)) queue.push(d);
    }
  }

  // Kahn's algorithm on affected cells
  const inDegree = new Map<CellKey, number>();
  for (const cell of affected) inDegree.set(cell, 0);
  for (const cell of affected) {
    for (const d of reverseDeps.get(cell) ?? []) {
      // A formula whose range contains itself keeps an in-degree it can never lose: circular.
      if (affected.has(d)) inDegree.set(d, (inDegree.get(d) ?? 0) + 1);
    }
  }

  const sorted: CellKey[] = [];
  const ready: CellKey[] = [];
  for (const [cell, deg] of inDegree) {
    if (deg === 0) ready.push(cell);
  }

  while (ready.length > 0) {
    const cell = ready.pop()!;
    sorted.push(cell);
    const dependents = reverseDeps.get(cell);
    if (dependents) {
      for (const d of dependents) {
        if (d === cell || !affected.has(d)) continue;
        const newDeg = (inDegree.get(d) ?? 0) - 1;
        inDegree.set(d, newDeg);
        if (newDeg === 0) ready.push(d);
      }
    }
  }

  if (sorted.length < affected.size) return null; // circular reference
  return sorted;
}

// ===== Evaluator =====

type CellGetter = ((row: number, col: number, sheetName?: string) => CellValue) & { getFormula?: (row: number, col: number, sheetName?: string) => string | null };

function toNumber(v: CellValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    if (v.trim() === "" || isNaN(Number(v))) {
      const serial = parseDateText(v);
      if (serial !== null) return serial;
    }
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

function dateSerialArg(value: CellValue): number | "#VALUE!" {
  if (typeof value === "number") return value;
  if (typeof value === "string") return parseDateText(value) ?? "#VALUE!";
  return "#VALUE!";
}

function weekendDays(value: CellValue): boolean[] | null {
  if (typeof value === "string") {
    if (!/^[01]{7}$/.test(value) || value === "0000000" || value === "1111111") return null;
    return Array.from(value, day => day === "1");
  }
  const code = value === null ? 1 : Math.floor(toNumber(value));
  const patterns: Record<number, string> = {
    1: "0000011", 2: "1000001", 3: "1100000", 4: "0110000", 5: "0011000", 6: "0001100", 7: "0000110",
    11: "1000000", 12: "0100000", 13: "0010000", 14: "0001000", 15: "0000100", 16: "0000010", 17: "0000001",
  };
  const pattern = patterns[code];
  return pattern ? Array.from(pattern, day => day === "1") : null;
}

function toString(v: CellValue): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

function rangeValues(start: { row: number; col: number }, end: { row: number; col: number }, getCell: CellGetter, sheetName?: string): CellValue[] {
  const vals: CellValue[] = [];
  const { r1, c1, r2, c2 } = clampRange(start, end, sheetName);
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      vals.push(getCell(r, c, sheetName));
    }
  }
  return vals;
}

function flattenArgs(args: ASTNode[], getCell: CellGetter, evalNode: (n: ASTNode) => CellValue): CellValue[] {
  const result: CellValue[] = [];
  for (const arg of args) {
    if (arg.type === "range") {
      for (const v of rangeValues(arg.start, arg.end, getCell, arg.sheetName)) result.push(v);
    } else if (arg.type === "sheet3d") {
      for (const v of expand3DValues(arg, getCell)) result.push(v);
    } else if (arg.type === "namedRange") {
      const resolved = resolveNamedRange(arg.name);
      if (resolved.type === "range") {
        for (const v of rangeValues(resolved.start, resolved.end, getCell, resolved.sheetName)) result.push(v);
      } else {
        result.push(evalNode(resolved));
      }
    } else {
      result.push(evalNode(arg));
    }
  }
  return result;
}

/** Expands a sheet3d AST node to a flat list of cell values across all matched sheets. */
function expand3DValues(
  node: { firstSheet: string; lastSheet: string; ref: string; refKind: "cell" | "range" },
  getCell: CellGetter
): CellValue[] {
  const info = _sheetInfoResolver?.();
  const allNames = info?.names ?? [];
  if (allNames.length === 0) return [];
  // Resolve the contiguous workbook slice.
  const lcAll = allNames.map(n => n.toLowerCase());
  const a = lcAll.indexOf(node.firstSheet.toLowerCase());
  const b = lcAll.indexOf(node.lastSheet.toLowerCase());
  if (a < 0 || b < 0) return [];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const sheets = allNames.slice(lo, hi + 1);
  const values: CellValue[] = [];
  if (node.refKind === "cell") {
    const rc = parseA1ToRowCol(node.ref);
    if (!rc) return [];
    for (const sn of sheets) values.push(getCell(rc.row, rc.col, sn));
    return values;
  }
  const rg = parseA1Range(node.ref);
  if (!rg) return [];
  for (const sn of sheets) {
    const { r1, c1, r2, c2 } = clampRange(rg.start, rg.end, sn);
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        values.push(getCell(r, c, sn));
      }
    }
  }
  return values;
}

/** Match a cell value against a criteria string (e.g., ">5", "apple", "<>0") */
function matchCriteria(val: CellValue, criteria: string): boolean {
  // Operator-based: ">5", "<=10", "<>0", "=text"
  const opMatch = criteria.match(/^([<>!=]{1,2})(.*)$/);
  if (opMatch) {
    const [, op, rhs] = opMatch;
    let rhsNum = Number(rhs);
    const valNum = typeof val === "number" ? val : NaN;
    let isNumericCompare = rhs.trim() !== "" && !isNaN(rhsNum);
    if (!isNumericCompare && rhs.trim() !== "") {
      const serial = parseDateText(rhs);
      if (serial !== null) { rhsNum = serial; isNumericCompare = true; }
    }
    switch (op) {
      case ">": return isNumericCompare ? valNum > rhsNum : false;
      case "<": return isNumericCompare ? valNum < rhsNum : false;
      case ">=": return isNumericCompare ? valNum >= rhsNum : false;
      case "<=": return isNumericCompare ? valNum <= rhsNum : false;
      case "<>": case "!=": return isNumericCompare ? valNum !== rhsNum : toString(val).toLowerCase() !== rhs.toLowerCase();
      case "=": return isNumericCompare ? valNum === rhsNum : toString(val).toLowerCase() === rhs.toLowerCase();
    }
  }
  // Wildcard: * and ? patterns
  if (criteria.includes("*") || criteria.includes("?")) {
    const pattern = criteria.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${pattern}$`, 'i').test(toString(val));
  }
  // Exact match (case-insensitive for text, exact for numbers)
  const critNum = parseFloat(criteria);
  if (!isNaN(critNum) && typeof val === "number") {
    if (isNaN(Number(criteria))) {
      const serial = parseDateText(criteria);
      if (serial !== null) return val === serial;
    }
    return val === critNum;
  }
  return toString(val).toLowerCase() === criteria.toLowerCase();
}

/** Convert 1-based column number to letter(s) for ADDRESS function */
function colToLetterFormula(col: number): string {
  let result = "";
  let c = col;
  while (c > 0) {
    c--;
    result = String.fromCharCode(65 + (c % 26)) + result;
    c = Math.floor(c / 26);
  }
  return result;
}

/** Standard normal CDF approximation */
function normalCDF(x: number): number {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
  const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + p * z);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * y);
}

/** Log-gamma (Lanczos approximation) */
function lnGamma(x: number): number {
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Gamma function */
function gammaFn(x: number): number {
  if (x <= 0 && Number.isInteger(x)) return Infinity;
  return Math.exp(lnGamma(x));
}

/** Resolve a named range arg to its underlying range/cell node; passthrough for other types */
function resolveArg(arg: ASTNode): ASTNode {
  if (arg.type === "namedRange") return resolveNamedRange(arg.name);
  return arg;
}

/** Build a case-insensitive RegExp from a spreadsheet wildcard pattern (* = any, ? = one, ~ escapes). */
function wildcardToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "~" && i + 1 < pattern.length && (pattern[i + 1] === "*" || pattern[i + 1] === "?" || pattern[i + 1] === "~")) {
      out += pattern[i + 1].replace(/[.+^${}()|[\]\\]/g, "\\$&");
      i++;
    } else if (ch === "*") {
      out += ".*";
    } else if (ch === "?") {
      out += ".";
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${out}$`, "i");
}

/**
 * Compare a candidate cell value against a lookup value for ordered (approximate) lookups.
 * Returns negative if candidate < lookup, 0 if equal, positive if candidate > lookup.
 * Uses numeric comparison when both are numbers, otherwise case-insensitive string compare.
 */
function compareForLookup(candidate: CellValue, lookup: CellValue): number {
  if (typeof candidate === "number" && typeof lookup === "number") {
    return candidate - lookup;
  }
  const a = toString(candidate).toLowerCase();
  const b = toString(lookup).toLowerCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Binary search over a sorted vector of `count` cells (via `getAt(i)`).
 * direction 1  = ascending data, return index of largest value <= lookup (VLOOKUP/MATCH type 1).
 * direction -1 = descending data, return index of smallest value >= lookup (MATCH type -1).
 * Returns -1 if no element satisfies the constraint.
 */
function binarySearchApprox(
  getAt: (i: number) => CellValue,
  count: number,
  lookup: CellValue,
  direction: 1 | -1,
): number {
  let lo = 0, hi = count - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cmp = compareForLookup(getAt(mid), lookup);
    if (direction === 1) {
      // ascending: want largest candidate <= lookup
      if (cmp <= 0) { best = mid; lo = mid + 1; }
      else { hi = mid - 1; }
    } else {
      // descending: want smallest candidate >= lookup
      if (cmp >= 0) { best = mid; lo = mid + 1; }
      else { hi = mid - 1; }
    }
  }
  return best;
}

// Bind one LET name lazily: evaluated on first use with only the EARLIER bindings
// in scope (so self/later references hit the fallback, #NAME?), then cached.
function bindLetLazy(
  scope: Map<string, ASTNode | (() => CellValue)>,
  name: string,
  value: ASTNode,
  getCell: CellGetter,
  fallback: (n: ASTNode) => CellValue,
): void {
  const earlier = new Map(scope);
  let done = false;
  let cached: CellValue = null;
  scope.set(name, () => {
    if (!done) { cached = evalNodeWithScope(value, earlier, getCell, fallback); done = true; }
    return cached;
  });
}

// Recursively evaluate an AST node with a set of LET/LAMBDA-bound names in scope.
// Bound names shadow cell/named-range resolution; anything not bound falls back to
// `fallback` (the caller's normal evaluator). Used by BOTH the scalar (evalBuiltin)
// and array (evalArrayBuiltin) LET paths so top-level and nested LET behave identically
// — a top-level `LET(x,5,x*2)` must compute 10, not resolve `x` as a named range.
function evalNodeWithScope(
  n: ASTNode,
  // LET binds names to expressions, evaluated where used (GF06).
  scope: Map<string, ASTNode | (() => CellValue)>,
  getCell: CellGetter,
  fallback: (n: ASTNode) => CellValue,
): CellValue {
  const rec = (m: ASTNode): CellValue => evalNodeWithScope(m, scope, getCell, fallback);
  if (n.type === "namedRange" && scope.has(n.name.toUpperCase())) {
    const bound = scope.get(n.name.toUpperCase())!;
    return typeof bound === "function" ? bound() : evalNodeWithScope(bound, scope, getCell, fallback);
  }
  if (n.type === "binop") {
    const l = rec(n.left);
    // Propagate spreadsheet error values through every operator (never coerce them).
    if (typeof l === "string" && l.startsWith("#")) return l;
    const r = rec(n.right);
    if (typeof r === "string" && r.startsWith("#")) return r;
    const ln = toNumber(l);
    const rn = toNumber(r);
    switch (n.op) {
      case "+": return ln + rn;
      case "-": return ln - rn;
      case "*": return ln * rn;
      case "/": return rn === 0 ? "#DIV/0!" : ln / rn;
      case "^": return Math.pow(ln, rn);
      case "=": return l === r || ln === rn;
      case "<>": return l !== r && ln !== rn;
      case "<": return ln < rn;
      case ">": return ln > rn;
      case "<=": return ln <= rn;
      case ">=": return ln >= rn;
      case "&": return toString(l) + toString(r);
      default: return "#ERROR!";
    }
  }
  if (n.type === "unary") {
    const v = rec(n.operand);
    if (typeof v === "string" && v.startsWith("#")) return v;
    if (n.op === "-") return -toNumber(v);
    if (n.op === "%") return toNumber(v) / 100;
  }
  if (n.type === "paren") return rec(n.expr);
  if (n.type === "function") return evalBuiltin(n.name, n.args, getCell, rec);
  return fallback(n);
}

function evalBuiltin(name: string, args: ASTNode[], getCell: CellGetter, evalNode: (n: ASTNode) => CellValue): CellValue {
  switch (name) {
    case "SUM": {
      const vals = flattenArgs(args, getCell, evalNode);
      let s = 0;
      for (const v of vals) {
        if (typeof v === "string" && v.startsWith("#")) return v;
        if (typeof v === "number") s += v;
        else if (typeof v === "boolean") s += v ? 1 : 0;
        // Spreadsheet semantics: SUM ignores text (non-error) and blanks in ranges
      }
      return s;
    }
    case "AVERAGE": {
      const raw = flattenArgs(args, getCell, evalNode);
      let s = 0, n = 0;
      for (const v of raw) {
        if (typeof v === "string" && v.startsWith("#")) return v;
        if (typeof v === "number") { s += v; n++; }
        else if (typeof v === "boolean") { s += v ? 1 : 0; n++; }
        // text and blanks ignored
      }
      if (n === 0) return "#DIV/0!";
      return s / n;
    }
    case "COUNT": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.filter(v => typeof v === "number").length;
    }
    case "COUNTA": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.filter(v => v !== null && v !== "").length;
    }
    case "MIN": {
      const vals = flattenArgs(args, getCell, evalNode);
      const nums: number[] = [];
      for (const v of vals) {
        if (typeof v === "string" && v.startsWith("#")) return v;
        if (typeof v === "number") nums.push(v);
      }
      return nums.length > 0 ? Math.min(...nums) : 0;
    }
    case "MAX": {
      const vals = flattenArgs(args, getCell, evalNode);
      const nums: number[] = [];
      for (const v of vals) {
        if (typeof v === "string" && v.startsWith("#")) return v;
        if (typeof v === "number") nums.push(v);
      }
      return nums.length > 0 ? Math.max(...nums) : 0;
    }
    case "ABS":
      return Math.abs(toNumber(evalNode(args[0])));
    case "ROUND": {
      const val = toNumber(evalNode(args[0]));
      const digits = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const factor = Math.pow(10, digits);
      return Math.round(val * factor) / factor;
    }
    case "FLOOR": {
      const val = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      return sig === 0 ? 0 : Math.floor(val / sig) * sig;
    }
    case "CEILING": {
      const val = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      return sig === 0 ? 0 : Math.ceil(val / sig) * sig;
    }
    case "MOD": {
      const n = toNumber(evalNode(args[0]));
      const d = toNumber(evalNode(args[1]));
      return d === 0 ? "#DIV/0!" : n - d * Math.floor(n / d);
    }
    case "POWER":
      return Math.pow(toNumber(evalNode(args[0])), toNumber(evalNode(args[1])));
    case "SQRT": {
      const v = toNumber(evalNode(args[0]));
      return v < 0 ? "#NUM!" : Math.sqrt(v);
    }
    case "IF": {
      const cond = evalNode(args[0]);
      // Propagate errors from the condition
      if (typeof cond === "string" && cond.startsWith("#")) return cond;
      const truthy = cond !== false && cond !== null && cond !== 0 && cond !== "";
      return truthy ? evalNode(args[1]) : (args.length > 2 ? evalNode(args[2]) : false);
    }
    case "AND": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.every(v => v && v !== 0 && v !== "");
    }
    case "OR": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.some(v => v && v !== 0 && v !== "");
    }
    case "NOT":
      return !evalNode(args[0]) || evalNode(args[0]) === 0 || evalNode(args[0]) === "";
    case "IFERROR": {
      try {
        const val = evalNode(args[0]);
        if (typeof val === "string" && val.startsWith("#")) return evalNode(args[1]);
        return val;
      } catch {
        return evalNode(args[1]);
      }
    }
    case "CONCATENATE":
    case "CONCAT":
      return flattenArgs(args, getCell, evalNode).map(toString).join("");
    case "LEFT": {
      const s = toString(evalNode(args[0]));
      const n = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      return s.substring(0, n);
    }
    case "RIGHT": {
      const s = toString(evalNode(args[0]));
      const n = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      return s.substring(s.length - n);
    }
    case "MID": {
      const s = toString(evalNode(args[0]));
      const start = toNumber(evalNode(args[1]));
      const len = toNumber(evalNode(args[2]));
      return s.substring(start - 1, start - 1 + len);
    }
    case "LEN":
      return toString(evalNode(args[0])).length;
    case "TRIM":
      return toString(evalNode(args[0])).trim();
    case "UPPER":
      return toString(evalNode(args[0])).toUpperCase();
    case "LOWER":
      return toString(evalNode(args[0])).toLowerCase();
    case "TEXT": {
      const raw = evalNode(args[0]);
      const fmt = toString(evalNode(args[1]));
      const serial = typeof raw === "string" ? parseDateText(raw) : null;
      return formatCellValue(serial !== null ? serial : toNumber(raw), fmt);
    }
    case "VLOOKUP": {
      const lookupVal = evalNode(args[0]);
      if (typeof lookupVal === "string" && lookupVal.startsWith("#")) return lookupVal;
      const tableRange = resolveArg(args[1]);
      const colIdxRaw = toNumber(evalNode(args[2]));
      const colIndex = Math.floor(colIdxRaw) - 1;
      // Default for range_lookup is TRUE (approximate match) in classic spreadsheet
      const exactMatch = args.length > 3 ? !evalNode(args[3]) : false;
      if (tableRange.type !== "range") return "#VALUE!";
      const { start, end } = tableRange;
      const vSheet = (tableRange as { sheetName?: string }).sheetName;
      const { r1, c1, r2, c2 } = clampRange(start, end, vSheet);
      // Bounds check on column index
      if (colIdxRaw < 1) return "#VALUE!";
      // Index is checked against the range as written; the clamp only limits the search.
      // Index is checked against the range as written; the clamp only limits the search.
      if (colIndex > Math.abs(end.col - start.col)) return "#REF!";
      if (exactMatch) {
        // Exact match: sequential scan for first match
        for (let r = r1; r <= r2; r++) {
          const cellVal = getCell(r, c1, vSheet);
          if (cellVal === lookupVal || toString(cellVal).toLowerCase() === toString(lookupVal).toLowerCase()) {
            return getCell(r, c1 + colIndex, vSheet);
          }
        }
        return "#N/A";
      }
      // Approximate match: largest value <= lookupVal (assumes first column sorted ascending).
      const vlookupCount = r2 - r1 + 1;
      const vlookupIdx = binarySearchApprox((i) => getCell(r1 + i, c1, vSheet), vlookupCount, lookupVal, 1);
      return vlookupIdx >= 0 ? getCell(r1 + vlookupIdx, c1 + colIndex, vSheet) : "#N/A";
    }
    case "INDEX": {
      const rangeArg = resolveArg(args[0]);
      const rowArg = evalNode(args[1]);
      const colArg = args.length > 2 ? evalNode(args[2]) : 1;
      // An error in row_num / column_num propagates (e.g. INDEX(B:B, XMATCH(...)) when XMATCH fails).
      if (typeof rowArg === "string" && rowArg.startsWith("#")) return rowArg;
      if (typeof colArg === "string" && colArg.startsWith("#")) return colArg;
      if ((typeof rowArg === "string" && rowArg.trim() !== "" && isNaN(Number(rowArg))) || (typeof colArg === "string" && colArg.trim() !== "" && isNaN(Number(colArg)))) return "#VALUE!";
      const rowIdx = Math.trunc(toNumber(rowArg));
      const colIdx = Math.trunc(toNumber(colArg));
      // Below 1 has no cell in this range (0 means "whole row/column", an array result this path does not return).
      if (!Number.isFinite(rowIdx) || !Number.isFinite(colIdx) || rowIdx < 1 || colIdx < 1) return "#VALUE!";
      if (rangeArg.type !== "range") return "#VALUE!";
      const { start, end } = rangeArg;
      // Past the range is #REF!, not a cell outside it.
      if (rowIdx > Math.abs(end.row - start.row) + 1 || colIdx > Math.abs(end.col - start.col) + 1) return "#REF!";
      return getCell(Math.min(start.row, end.row) + rowIdx - 1, Math.min(start.col, end.col) + colIdx - 1, (rangeArg as { sheetName?: string }).sheetName);
    }
    case "MATCH": {
      const lookupVal = evalNode(args[0]);
      if (typeof lookupVal === "string" && lookupVal.startsWith("#")) return lookupVal;
      const rangeArg = resolveArg(args[1]);
      if (rangeArg.type !== "range") return "#VALUE!";
      // Default match_type is 1 (largest value <= lookup, ascending).
      const matchType = args.length > 2 ? Math.sign(toNumber(evalNode(args[2]))) : 1;
      const { start, end } = rangeArg;
      const mSheet = (rangeArg as { sheetName?: string }).sheetName;
      const { r1, c1, r2, c2 } = clampRange(start, end, (rangeArg as { sheetName?: string }).sheetName);
      const isRow = r1 === r2;
      const count = isRow ? (c2 - c1 + 1) : (r2 - r1 + 1);
      const at = (i: number): CellValue => isRow ? getCell(r1, c1 + i, mSheet) : getCell(r1 + i, c1, mSheet);
      if (matchType === 0) {
        // Exact match, sequential scan; support text wildcards.
        const usesWildcard = typeof lookupVal === "string" && /[*?]/.test(lookupVal);
        const wc = usesWildcard ? wildcardToRegExp(lookupVal) : null;
        for (let i = 0; i < count; i++) {
          const v = at(i);
          if (wc) {
            if (wc.test(toString(v))) return i + 1;
          } else if (v === lookupVal
            || toString(v).toLowerCase() === toString(lookupVal).toLowerCase()) {
            return i + 1;
          }
        }
        return "#N/A";
      }
      // Approximate match via binary search (assumes sorted: ascending for 1, descending for -1).
      const idx = binarySearchApprox(at, count, lookupVal, matchType === -1 ? -1 : 1);
      return idx >= 0 ? idx + 1 : "#N/A";
    }
    case "NOW":
      return serialFromMs(Date.now()) ?? "#NUM!";
    case "TODAY": {
      const p = zonedParts(Date.now());
      return serialFromParts(p.year, p.month, p.day) ?? "#NUM!";
    }
    case "DATE": {
      let y = Math.trunc(toNumber(evalNode(args[0])));
      const m = Math.trunc(toNumber(evalNode(args[1])));
      const d = Math.trunc(toNumber(evalNode(args[2])));
      if (y >= 0 && y <= 1899) y += 1900;
      const serial = serialFromParts(y, m, d);
      return serial === null ? "#NUM!" : serial;
    }
    case "YEAR": case "MONTH": case "DAY": case "HOUR": case "MINUTE": case "SECOND": {
      const serial = dateSerialArg(evalNode(args[0]));
      if (serial === "#VALUE!") return serial;
      if (serial < 0 || serial > MAX_SERIAL) return "#NUM!";
      const parts = partsFromSerial(serial);
      if (!parts) return "#NUM!";
      return name === "YEAR" ? parts.year : name === "MONTH" ? parts.month : name === "DAY" ? parts.day
        : name === "HOUR" ? parts.hour : name === "MINUTE" ? parts.minute : parts.second;
    }
    case "DATEVALUE": {
      const parsed = typeof evalNode(args[0]) === "string" ? parseDateText(evalNode(args[0]) as string) : null;
      return parsed === null ? "#VALUE!" : Math.floor(parsed);
    }

    // ─── Lookup functions ──────────────────────────────
    case "HLOOKUP": {
      const lookupVal = evalNode(args[0]);
      if (typeof lookupVal === "string" && lookupVal.startsWith("#")) return lookupVal;
      const tableRange = resolveArg(args[1]);
      const rowIdxRaw = toNumber(evalNode(args[2]));
      const rowIndex = Math.floor(rowIdxRaw) - 1;
      const exactMatch = args.length > 3 ? !evalNode(args[3]) : false;
      if (tableRange.type !== "range") return "#VALUE!";
      const { start, end } = tableRange;
      const { r1, c1, r2, c2 } = clampRange(start, end, tableRange.sheetName);
      // Bounds check on row index
      if (rowIdxRaw < 1) return "#VALUE!";
      // Index is checked against the range as written; the clamp only limits the search.
      // Index is checked against the range as written; the clamp only limits the search.
      if (rowIndex > Math.abs(end.row - start.row)) return "#REF!";
      if (exactMatch) {
        for (let c = c1; c <= c2; c++) {
          const cellVal = getCell(r1, c, tableRange.sheetName);
          if (cellVal === lookupVal || toString(cellVal).toLowerCase() === toString(lookupVal).toLowerCase()) {
            return getCell(r1 + rowIndex, c, tableRange.sheetName);
          }
        }
        return "#N/A";
      }
      // Approximate match: largest value <= lookupVal (assumes first row sorted left-to-right).
      const hlookupCount = c2 - c1 + 1;
      const hlookupIdx = binarySearchApprox((i) => getCell(r1, c1 + i, tableRange.sheetName), hlookupCount, lookupVal, 1);
      return hlookupIdx >= 0 ? getCell(r1 + rowIndex, c1 + hlookupIdx, tableRange.sheetName) : "#N/A";
    }
    // XLOOKUP is dispatched via ARRAY_FUNCTIONS → evalArrayBuiltin (see evalXLOOKUPArray);
    // the previous duplicate scalar case here was unreachable and has been removed.
    case "CHOOSE": {
      const idx = toNumber(evalNode(args[0]));
      if (idx < 1 || idx >= args.length) return "#VALUE!";
      return evalNode(args[Math.floor(idx)]);
    }

    // ─── Logical functions ─────────────────────────────
    case "XOR": {
      const vals = flattenArgs(args, getCell, evalNode);
      let trueCount = 0;
      for (const v of vals) if (v && v !== 0 && v !== "") trueCount++;
      return trueCount % 2 === 1;
    }
    case "IFS": {
      for (let i = 0; i < args.length - 1; i += 2) {
        const cond = evalNode(args[i]);
        if (cond && cond !== 0 && cond !== "") return evalNode(args[i + 1]);
      }
      return "#N/A";
    }
    case "SWITCH": {
      const expr = evalNode(args[0]);
      for (let i = 1; i < args.length - 1; i += 2) {
        if (evalNode(args[i]) === expr || toNumber(evalNode(args[i])) === toNumber(expr)) return evalNode(args[i + 1]);
      }
      return args.length % 2 === 0 ? evalNode(args[args.length - 1]) : "#N/A";
    }

    // ─── Information functions ──────────────────────────
    case "ISBLANK":
      return evalNode(args[0]) === null || evalNode(args[0]) === "";
    case "ISTEXT":
      return typeof evalNode(args[0]) === "string" && !String(evalNode(args[0])).startsWith("#");
    case "ISNUMBER":
      return typeof evalNode(args[0]) === "number";
    case "ISERROR": {
      const v = evalNode(args[0]);
      return typeof v === "string" && v.startsWith("#");
    }
    case "TYPE": {
      const v = evalNode(args[0]);
      if (typeof v === "number") return 1;
      if (typeof v === "string") return 2;
      if (typeof v === "boolean") return 4;
      return 0;
    }
    case "N": {
      const v = evalNode(args[0]);
      return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : 0;
    }
    case "T": {
      const v = evalNode(args[0]);
      return typeof v === "string" ? v : "";
    }

    // ─── Text functions ────────────────────────────────
    case "PROPER": {
      const s = toString(evalNode(args[0]));
      return s.replace(/\b\w/g, c => c.toUpperCase());
    }
    case "SUBSTITUTE": {
      const s = toString(evalNode(args[0]));
      const old = toString(evalNode(args[1]));
      const rep = toString(evalNode(args[2]));
      const instance = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      if (instance <= 0) return s.split(old).join(rep);
      let count = 0;
      return s.replace(new RegExp(old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), (match) => {
        count++;
        return count === instance ? rep : match;
      });
    }
    case "REPLACE": {
      const s = toString(evalNode(args[0]));
      const start = toNumber(evalNode(args[1]));
      const len = toNumber(evalNode(args[2]));
      const rep = toString(evalNode(args[3]));
      return s.substring(0, start - 1) + rep + s.substring(start - 1 + len);
    }
    case "VALUE": {
      const v = toString(evalNode(args[0]));
      const n = parseFloat(v.replace(/[,$%]/g, ""));
      return isNaN(n) ? "#VALUE!" : (v.includes("%") ? n / 100 : n);
    }
    case "FIND": {
      const needle = toString(evalNode(args[0]));
      const haystack = toString(evalNode(args[1]));
      const startPos = args.length > 2 ? toNumber(evalNode(args[2])) - 1 : 0;
      const idx = haystack.indexOf(needle, startPos);
      return idx < 0 ? "#VALUE!" : idx + 1;
    }
    case "SEARCH": {
      const needle = toString(evalNode(args[0])).toLowerCase();
      const haystack = toString(evalNode(args[1])).toLowerCase();
      const startPos = args.length > 2 ? toNumber(evalNode(args[2])) - 1 : 0;
      const idx = haystack.indexOf(needle, startPos);
      return idx < 0 ? "#VALUE!" : idx + 1;
    }
    case "REPT": {
      const s = toString(evalNode(args[0]));
      const n = toNumber(evalNode(args[1]));
      return n < 0 ? "#VALUE!" : s.repeat(Math.floor(n));
    }
    case "EXACT":
      return toString(evalNode(args[0])) === toString(evalNode(args[1]));
    case "CLEAN": {
      const s = toString(evalNode(args[0]));
      return s.replace(/[\x00-\x1F]/g, "");
    }
    case "CHAR":
      return String.fromCharCode(toNumber(evalNode(args[0])));
    case "CODE":
      return toString(evalNode(args[0])).charCodeAt(0) || 0;
    case "TEXTJOIN": {
      const delimiter = toString(evalNode(args[0]));
      const ignoreEmpty = !!evalNode(args[1]);
      const vals = flattenArgs(args.slice(2), getCell, evalNode).map(toString);
      return (ignoreEmpty ? vals.filter(v => v !== "") : vals).join(delimiter);
    }

    case "HYPERLINK": {
      const hUrl = toString(evalNode(args[0]));
      const hLabel = args.length > 1 ? toString(evalNode(args[1])) : hUrl;
      return hLabel; // Display text; renderer detects HYPERLINK and applies link styling
    }
    case "IMAGE": {
      // IMAGE(url, [alt_text], [height], [width])
      // Returns the URL string; the cell renderer detects IMAGE formula and displays the image
      const imgUrl = toString(evalNode(args[0]));
      return imgUrl;
    }

    // ─── Math/trig functions ───────────────────────────
    case "INT":
      return Math.floor(toNumber(evalNode(args[0])));
    case "RAND":
      return Math.random();
    case "RANDBETWEEN": {
      const lo = toNumber(evalNode(args[0]));
      const hi = toNumber(evalNode(args[1]));
      return Math.floor(Math.random() * (hi - lo + 1)) + lo;
    }
    case "PI":
      return Math.PI;
    case "LOG": {
      const v = toNumber(evalNode(args[0]));
      const base = args.length > 1 ? toNumber(evalNode(args[1])) : 10;
      return v <= 0 || base <= 0 ? "#NUM!" : Math.log(v) / Math.log(base);
    }
    case "LOG10": {
      const v = toNumber(evalNode(args[0]));
      return v <= 0 ? "#NUM!" : Math.log10(v);
    }
    case "LN": {
      const v = toNumber(evalNode(args[0]));
      return v <= 0 ? "#NUM!" : Math.log(v);
    }
    case "EXP":
      return Math.exp(toNumber(evalNode(args[0])));
    case "ROUNDUP": {
      const val = toNumber(evalNode(args[0]));
      const digits = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const factor = Math.pow(10, digits);
      return val >= 0 ? Math.ceil(val * factor) / factor : -Math.ceil(-val * factor) / factor;
    }
    case "ROUNDDOWN": {
      const val = toNumber(evalNode(args[0]));
      const digits = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const factor = Math.pow(10, digits);
      return val >= 0 ? Math.floor(val * factor) / factor : -Math.floor(-val * factor) / factor;
    }
    case "FACT": {
      let n = Math.floor(toNumber(evalNode(args[0])));
      if (n < 0) return "#NUM!";
      if (n > 170) return "#NUM!";
      let result = 1;
      for (let i = 2; i <= n; i++) result *= i;
      return result;
    }
    case "COMBIN": {
      const n = Math.floor(toNumber(evalNode(args[0])));
      const k = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || k < 0 || k > n) return "#NUM!";
      let result = 1;
      for (let i = 0; i < k; i++) result = result * (n - i) / (i + 1);
      return Math.round(result);
    }
    case "PERMUT": {
      const n = Math.floor(toNumber(evalNode(args[0])));
      const k = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || k < 0 || k > n) return "#NUM!";
      let result = 1;
      for (let i = 0; i < k; i++) result *= (n - i);
      return result;
    }
    case "RADIANS":
      return toNumber(evalNode(args[0])) * Math.PI / 180;
    case "DEGREES":
      return toNumber(evalNode(args[0])) * 180 / Math.PI;
    case "SIN":
      return Math.sin(toNumber(evalNode(args[0])));
    case "COS":
      return Math.cos(toNumber(evalNode(args[0])));
    case "TAN":
      return Math.tan(toNumber(evalNode(args[0])));
    case "ASIN":
      return Math.asin(toNumber(evalNode(args[0])));
    case "ACOS":
      return Math.acos(toNumber(evalNode(args[0])));
    case "ATAN":
      return Math.atan(toNumber(evalNode(args[0])));
    case "ATAN2":
      return Math.atan2(toNumber(evalNode(args[0])), toNumber(evalNode(args[1])));
    case "SIGN": {
      const v = toNumber(evalNode(args[0]));
      return v > 0 ? 1 : v < 0 ? -1 : 0;
    }
    case "TRUNC": {
      const v = toNumber(evalNode(args[0]));
      const d = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const f = Math.pow(10, d);
      return Math.trunc(v * f) / f;
    }
    case "EVEN": {
      const v = toNumber(evalNode(args[0]));
      const c = v >= 0 ? Math.ceil(v) : Math.floor(v);
      return c % 2 === 0 ? c : c + (v >= 0 ? 1 : -1);
    }
    case "ODD": {
      const v = toNumber(evalNode(args[0]));
      const c = v >= 0 ? Math.ceil(v) : Math.floor(v);
      return Math.abs(c) % 2 === 1 ? c : c + (v >= 0 ? 1 : -1);
    }
    case "GCD": {
      const vals = flattenArgs(args, getCell, evalNode).map(v => Math.abs(Math.floor(toNumber(v))));
      const gcd2 = (a: number, b: number): number => b === 0 ? a : gcd2(b, a % b);
      return vals.reduce((a, b) => gcd2(a, b));
    }
    case "LCM": {
      const vals = flattenArgs(args, getCell, evalNode).map(v => Math.abs(Math.floor(toNumber(v))));
      const gcd2 = (a: number, b: number): number => b === 0 ? a : gcd2(b, a % b);
      return vals.reduce((a, b) => a * b / gcd2(a, b));
    }

    // ─── Statistical functions ─────────────────────────
    case "COUNTBLANK": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.filter(v => v === null || v === "").length;
    }
    case "PRODUCT": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      return vals.length > 0 ? vals.reduce((a, b) => a * b, 1) : 0;
    }
    case "SUMPRODUCT": {
      // Each arg must be a range of same size
      if (args.length < 1) return 0;
      const arrays = args.map(arg => {
        if (arg.type === "range") return rangeValues(arg.start, arg.end, getCell).map(toNumber);
        return [toNumber(evalNode(arg))];
      });
      const len = arrays[0].length;
      let sum = 0;
      for (let i = 0; i < len; i++) {
        let prod = 1;
        for (const arr of arrays) prod *= arr[i] ?? 0;
        sum += prod;
      }
      return sum;
    }
    case "MEDIAN": {
      const nums = flattenArgs(args, getCell, evalNode)
        .filter(v => typeof v === "number")
        .map(v => v as number)
        .sort((a, b) => a - b);
      if (nums.length === 0) return "#NUM!";
      const mid = Math.floor(nums.length / 2);
      return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
    }
    case "MODE": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#N/A";
      const freq = new Map<number, number>();
      for (const n of nums) freq.set(n, (freq.get(n) ?? 0) + 1);
      let maxFreq = 0, mode = nums[0];
      for (const [val, count] of freq) { if (count > maxFreq) { maxFreq = count; mode = val; } }
      return maxFreq <= 1 ? "#N/A" : mode;
    }
    case "STDEV": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length < 2) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const variance = nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (nums.length - 1);
      return Math.sqrt(variance);
    }
    case "STDEVP": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const variance = nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / nums.length;
      return Math.sqrt(variance);
    }
    case "VAR": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length < 2) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (nums.length - 1);
    }
    case "VARP": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / nums.length;
    }
    case "LARGE": {
      const vals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell) : [evalNode(args[0])];
      const k = toNumber(evalNode(args[1]));
      const nums = vals.filter(v => typeof v === "number").map(v => v as number).sort((a, b) => b - a);
      return k >= 1 && k <= nums.length ? nums[Math.floor(k) - 1] : "#NUM!";
    }
    case "SMALL": {
      const vals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell) : [evalNode(args[0])];
      const k = toNumber(evalNode(args[1]));
      const nums = vals.filter(v => typeof v === "number").map(v => v as number).sort((a, b) => a - b);
      return k >= 1 && k <= nums.length ? nums[Math.floor(k) - 1] : "#NUM!";
    }
    case "RANK": {
      const val = toNumber(evalNode(args[0]));
      const vals = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell) : [evalNode(args[1])];
      const order = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const nums = vals.filter(v => typeof v === "number").map(v => v as number);
      const sorted = [...nums].sort((a, b) => order ? a - b : b - a);
      const idx = sorted.indexOf(val);
      return idx < 0 ? "#N/A" : idx + 1;
    }
    case "PERCENTILE": {
      const vals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell) : [evalNode(args[0])];
      const k = toNumber(evalNode(args[1]));
      if (k < 0 || k > 1) return "#NUM!";
      const nums = vals.filter(v => typeof v === "number").map(v => v as number).sort((a, b) => a - b);
      if (nums.length === 0) return "#NUM!";
      const idx = k * (nums.length - 1);
      const lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? nums[lo] : nums[lo] + (nums[hi] - nums[lo]) * (idx - lo);
    }

    // ─── Conditional aggregation ───────────────────────
    case "SUMIF": {
      const rangeArg = resolveArg(args[0]);
      const criteria = toString(evalNode(args[1]));
      const sumRange = args.length > 2 ? args[2] : args[0];
      if (rangeArg.type !== "range") return "#VALUE!";
      const testVals = rangeValues(rangeArg.start, rangeArg.end, getCell);
      const sumVals = sumRange.type === "range" ? rangeValues(sumRange.start, sumRange.end, getCell) : testVals;
      let sum = 0;
      for (let i = 0; i < testVals.length; i++) {
        if (matchCriteria(testVals[i], criteria)) sum += toNumber(sumVals[i] ?? 0);
      }
      return sum;
    }
    case "COUNTIF": {
      const rangeArg = resolveArg(args[0]);
      const criteria = toString(evalNode(args[1]));
      if (rangeArg.type !== "range") return "#VALUE!";
      const vals = rangeValues(rangeArg.start, rangeArg.end, getCell);
      return vals.filter(v => matchCriteria(v, criteria)).length;
    }
    case "AVERAGEIF": {
      const rangeArg = resolveArg(args[0]);
      const criteria = toString(evalNode(args[1]));
      const avgRange = args.length > 2 ? args[2] : args[0];
      if (rangeArg.type !== "range") return "#VALUE!";
      const testVals = rangeValues(rangeArg.start, rangeArg.end, getCell);
      const avgVals = avgRange.type === "range" ? rangeValues(avgRange.start, avgRange.end, getCell) : testVals;
      let sum = 0, count = 0;
      for (let i = 0; i < testVals.length; i++) {
        if (matchCriteria(testVals[i], criteria)) { sum += toNumber(avgVals[i] ?? 0); count++; }
      }
      return count === 0 ? "#DIV/0!" : sum / count;
    }

    case "SUMIFS": {
      // SUMIFS(sum_range, criteria_range1, criteria1, criteria_range2, criteria2, ...)
      if (args.length < 3 || args.length % 2 === 0) return "#VALUE!";
      const sumRangeArg = resolveArg(args[0]);
      if (sumRangeArg.type !== "range") return "#VALUE!";
      const sumValsArr = rangeValues(sumRangeArg.start, sumRangeArg.end, getCell);
      const pairCount = (args.length - 1) / 2;
      const criteriaRanges: CellValue[][] = [];
      const criteriaStrs: string[] = [];
      for (let p = 0; p < pairCount; p++) {
        const cr = resolveArg(args[1 + p * 2]);
        if (cr.type !== "range") return "#VALUE!";
        criteriaRanges.push(rangeValues(cr.start, cr.end, getCell));
        criteriaStrs.push(toString(evalNode(args[2 + p * 2])));
      }
      let sifsSum = 0;
      for (let i = 0; i < sumValsArr.length; i++) {
        let allMatch = true;
        for (let p = 0; p < pairCount; p++) {
          if (!matchCriteria(criteriaRanges[p][i], criteriaStrs[p])) { allMatch = false; break; }
        }
        if (allMatch) sifsSum += toNumber(sumValsArr[i] ?? 0);
      }
      return sifsSum;
    }
    case "COUNTIFS": {
      // COUNTIFS(criteria_range1, criteria1, criteria_range2, criteria2, ...)
      if (args.length < 2 || args.length % 2 !== 0) return "#VALUE!";
      const cifsPairCount = args.length / 2;
      const cifsRanges: CellValue[][] = [];
      const cifsCriteria: string[] = [];
      for (let p = 0; p < cifsPairCount; p++) {
        const cr = resolveArg(args[p * 2]);
        if (cr.type !== "range") return "#VALUE!";
        cifsRanges.push(rangeValues(cr.start, cr.end, getCell));
        cifsCriteria.push(toString(evalNode(args[p * 2 + 1])));
      }
      const len = cifsRanges[0]?.length ?? 0;
      let cifsCount = 0;
      for (let i = 0; i < len; i++) {
        let allMatch = true;
        for (let p = 0; p < cifsPairCount; p++) {
          if (!matchCriteria(cifsRanges[p][i], cifsCriteria[p])) { allMatch = false; break; }
        }
        if (allMatch) cifsCount++;
      }
      return cifsCount;
    }
    case "AVERAGEIFS": {
      // AVERAGEIFS(avg_range, criteria_range1, criteria1, ...)
      if (args.length < 3 || args.length % 2 === 0) return "#VALUE!";
      const aifsRangeArg = resolveArg(args[0]);
      if (aifsRangeArg.type !== "range") return "#VALUE!";
      const aifsVals = rangeValues(aifsRangeArg.start, aifsRangeArg.end, getCell);
      const aifsPairCount = (args.length - 1) / 2;
      const aifsRanges: CellValue[][] = [];
      const aifsCriteria: string[] = [];
      for (let p = 0; p < aifsPairCount; p++) {
        const cr = resolveArg(args[1 + p * 2]);
        if (cr.type !== "range") return "#VALUE!";
        aifsRanges.push(rangeValues(cr.start, cr.end, getCell));
        aifsCriteria.push(toString(evalNode(args[2 + p * 2])));
      }
      let aifsSum = 0, aifsCount = 0;
      for (let i = 0; i < aifsVals.length; i++) {
        let allMatch = true;
        for (let p = 0; p < aifsPairCount; p++) {
          if (!matchCriteria(aifsRanges[p][i], aifsCriteria[p])) { allMatch = false; break; }
        }
        if (allMatch) { aifsSum += toNumber(aifsVals[i] ?? 0); aifsCount++; }
      }
      return aifsCount === 0 ? "#DIV/0!" : aifsSum / aifsCount;
    }

    // ─── Financial functions ──────────────────────────────
    case "PMT": {
      // PMT(rate, nper, pv, [fv], [type])
      const rate = toNumber(evalNode(args[0]));
      const nper = toNumber(evalNode(args[1]));
      const pv = toNumber(evalNode(args[2]));
      const fv = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const pmtType = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      if (rate === 0) return -(pv + fv) / nper;
      const pvif = Math.pow(1 + rate, nper);
      let pmt = -(pv * pvif + fv) / ((1 + rate * pmtType) * (pvif - 1) / rate);
      return pmt;
    }
    case "FV": {
      // FV(rate, nper, pmt, [pv], [type])
      const rate = toNumber(evalNode(args[0]));
      const nper = toNumber(evalNode(args[1]));
      const pmt = toNumber(evalNode(args[2]));
      const pv = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const fvType = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      if (rate === 0) return -(pv + pmt * nper);
      const pvif = Math.pow(1 + rate, nper);
      return -(pv * pvif + pmt * (1 + rate * fvType) * (pvif - 1) / rate);
    }
    case "PV": {
      // PV(rate, nper, pmt, [fv], [type])
      const rate = toNumber(evalNode(args[0]));
      const nper = toNumber(evalNode(args[1]));
      const pmt = toNumber(evalNode(args[2]));
      const fv = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const pvType = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      if (rate === 0) return -(fv + pmt * nper);
      const pvif = Math.pow(1 + rate, nper);
      return -(fv + pmt * (1 + rate * pvType) * (pvif - 1) / rate) / pvif;
    }
    case "NPV": {
      // NPV(rate, value1, [value2], ...)
      const rate = toNumber(evalNode(args[0]));
      const cashFlows = flattenArgs(args.slice(1), getCell, evalNode).map(toNumber);
      let npv = 0;
      for (let i = 0; i < cashFlows.length; i++) {
        npv += cashFlows[i] / Math.pow(1 + rate, i + 1);
      }
      return npv;
    }
    case "IRR": {
      // IRR(values, [guess]) — Newton's method
      const vals = args[0].type === "range"
        ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber)
        : flattenArgs(args.slice(0, 1), getCell, evalNode).map(toNumber);
      let guess = args.length > 1 ? toNumber(evalNode(args[1])) : 0.1;
      for (let iter = 0; iter < 100; iter++) {
        let npv = 0, dnpv = 0;
        for (let i = 0; i < vals.length; i++) {
          const factor = Math.pow(1 + guess, i);
          npv += vals[i] / factor;
          dnpv -= i * vals[i] / (factor * (1 + guess));
        }
        if (Math.abs(dnpv) < 1e-15) break;
        const newGuess = guess - npv / dnpv;
        if (Math.abs(newGuess - guess) < 1e-10) return newGuess;
        guess = newGuess;
      }
      return "#NUM!"; // no convergence: an error, not the last guess
    }
    case "RATE": {
      // RATE(nper, pmt, pv, [fv], [type], [guess]) — Newton's method
      const nper = toNumber(evalNode(args[0]));
      const pmt = toNumber(evalNode(args[1]));
      const pv = toNumber(evalNode(args[2]));
      const fv = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const rateType = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      let rate = args.length > 5 ? toNumber(evalNode(args[5])) : 0.1;
      for (let iter = 0; iter < 100; iter++) {
        const pvif = Math.pow(1 + rate, nper);
        const y = pv * pvif + pmt * (1 + rate * rateType) * (pvif - 1) / rate + fv;
        const dy = nper * pv * Math.pow(1 + rate, nper - 1)
          + pmt * (1 + rate * rateType) * (nper * Math.pow(1 + rate, nper - 1) * rate - (pvif - 1)) / (rate * rate)
          + pmt * rateType * (pvif - 1) / rate;
        if (Math.abs(dy) < 1e-15) break;
        const newRate = rate - y / dy;
        if (Math.abs(newRate - rate) < 1e-10) return newRate;
        rate = newRate;
      }
      return rate;
    }
    case "NPER": {
      // NPER(rate, pmt, pv, [fv], [type])
      const rate = toNumber(evalNode(args[0]));
      const pmt = toNumber(evalNode(args[1]));
      const pv = toNumber(evalNode(args[2]));
      const fv = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const nperType = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      if (rate === 0) {
        if (pmt === 0) return "#DIV/0!";
        return -(pv + fv) / pmt;
      }
      const pmtAdj = pmt * (1 + rate * nperType);
      const num = pmtAdj - fv * rate;
      const den = pv * rate + pmtAdj;
      if (num / den <= 0) return "#NUM!";
      return Math.log(num / den) / Math.log(1 + rate);
    }
    case "DB": {
      // DB(cost, salvage, life, period, [month])
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[1]));
      const life = toNumber(evalNode(args[2]));
      const period = toNumber(evalNode(args[3]));
      const month = args.length > 4 ? toNumber(evalNode(args[4])) : 12;
      if (cost <= 0 || salvage < 0 || life <= 0 || period <= 0 || period > life + 1 || month < 1 || month > 12) return "#NUM!";
      // Fixed declining balance rate, rounded to 3 decimal places
      const rate = Math.round((1 - Math.pow(salvage / cost, 1 / life)) * 1000) / 1000;
      let totalDepreciation = 0;
      for (let p = 1; p <= period; p++) {
        let dep: number;
        if (p === 1) {
          dep = cost * rate * month / 12;
        } else if (p === Math.floor(life) + 1) {
          dep = (cost - totalDepreciation) * rate * (12 - month) / 12;
        } else {
          dep = (cost - totalDepreciation) * rate;
        }
        if (p === period) return dep;
        totalDepreciation += dep;
      }
      return 0;
    }
    case "DDB": {
      // DDB(cost, salvage, life, period, [factor])
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[1]));
      const life = toNumber(evalNode(args[2]));
      const period = toNumber(evalNode(args[3]));
      const factor = args.length > 4 ? toNumber(evalNode(args[4])) : 2;
      if (cost < 0 || salvage < 0 || life <= 0 || period <= 0 || period > life || factor <= 0) return "#NUM!";
      const rate = factor / life;
      let bookValue = cost;
      for (let p = 1; p <= period; p++) {
        let dep = bookValue * rate;
        // Cannot depreciate below salvage value
        if (bookValue - dep < salvage) dep = bookValue - salvage;
        if (dep < 0) dep = 0;
        if (p === period) return dep;
        bookValue -= dep;
      }
      return 0;
    }
    case "SLN": {
      // SLN(cost, salvage, life)
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[1]));
      const life = toNumber(evalNode(args[2]));
      if (life === 0) return "#DIV/0!";
      return (cost - salvage) / life;
    }
    case "SYD": {
      // SYD(cost, salvage, life, period)
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[1]));
      const life = toNumber(evalNode(args[2]));
      const period = toNumber(evalNode(args[3]));
      if (life <= 0 || period <= 0 || period > life) return "#NUM!";
      const sumOfYears = life * (life + 1) / 2;
      return (cost - salvage) * (life - period + 1) / sumOfYears;
    }

    // ─── Advanced Financial functions ─────────────────────
    case "IPMT": {
      // IPMT(rate, per, nper, pv, fv?, type?)
      const rate = toNumber(evalNode(args[0]));
      const per = toNumber(evalNode(args[1]));
      const nper = toNumber(evalNode(args[2]));
      const pv = toNumber(evalNode(args[3]));
      const fv = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      const tp = args.length > 5 ? toNumber(evalNode(args[5])) : 0;
      if (per < 1 || per > nper) return "#NUM!";
      if (rate === 0) return 0; // no interest when rate is zero
      const pvif = Math.pow(1 + rate, nper);
      const pmtVal = rate === 0 ? -(pv + fv) / nper : -((pv * pvif + fv) * rate) / ((1 + rate * tp) * (pvif - 1));
      // FV at period (per-1)
      const fvBefore = rate === 0
        ? pv + pmtVal * (per - 1)
        : pv * Math.pow(1 + rate, per - 1) + pmtVal * (Math.pow(1 + rate, per - 1) - 1) / rate;
      const ipmt = tp === 1 && per === 1 ? 0 : fvBefore * rate;
      return ipmt;
    }
    case "PPMT": {
      // PPMT(rate, per, nper, pv, fv?, type?)
      const rate = toNumber(evalNode(args[0]));
      const per = toNumber(evalNode(args[1]));
      const nper = toNumber(evalNode(args[2]));
      const pv = toNumber(evalNode(args[3]));
      const fv = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      const tp = args.length > 5 ? toNumber(evalNode(args[5])) : 0;
      if (per < 1 || per > nper) return "#NUM!";
      const pvif = Math.pow(1 + rate, nper);
      const pmtVal = rate === 0 ? -(pv + fv) / nper : -((pv * pvif + fv) * rate) / ((1 + rate * tp) * (pvif - 1));
      const fvBefore = rate === 0
        ? pv + pmtVal * (per - 1)
        : pv * Math.pow(1 + rate, per - 1) + pmtVal * (Math.pow(1 + rate, per - 1) - 1) / rate;
      const ipmt = tp === 1 && per === 1 ? 0 : fvBefore * rate;
      return pmtVal - ipmt;
    }
    case "CUMIPMT": {
      // CUMIPMT(rate, nper, pv, start_period, end_period, type)
      const rate = toNumber(evalNode(args[0]));
      const nper = toNumber(evalNode(args[1]));
      const pv = toNumber(evalNode(args[2]));
      const sp = toNumber(evalNode(args[3]));
      const ep = toNumber(evalNode(args[4]));
      const tp = toNumber(evalNode(args[5]));
      if (rate <= 0 || nper <= 0 || pv <= 0 || sp < 1 || ep < sp || ep > nper) return "#NUM!";
      const pvif = Math.pow(1 + rate, nper);
      const pmtVal = -((pv * pvif) * rate) / ((1 + rate * tp) * (pvif - 1));
      let cum = 0;
      for (let p = sp; p <= ep; p++) {
        const fvB = pv * Math.pow(1 + rate, p - 1) + pmtVal * (Math.pow(1 + rate, p - 1) - 1) / rate;
        cum += (tp === 1 && p === 1) ? 0 : fvB * rate;
      }
      return cum;
    }
    case "CUMPRINC": {
      // CUMPRINC(rate, nper, pv, start_period, end_period, type)
      const rate = toNumber(evalNode(args[0]));
      const nper = toNumber(evalNode(args[1]));
      const pv = toNumber(evalNode(args[2]));
      const sp = toNumber(evalNode(args[3]));
      const ep = toNumber(evalNode(args[4]));
      const tp = toNumber(evalNode(args[5]));
      if (rate <= 0 || nper <= 0 || pv <= 0 || sp < 1 || ep < sp || ep > nper) return "#NUM!";
      const pvif = Math.pow(1 + rate, nper);
      const pmtVal = -((pv * pvif) * rate) / ((1 + rate * tp) * (pvif - 1));
      let cum = 0;
      for (let p = sp; p <= ep; p++) {
        const fvB = pv * Math.pow(1 + rate, p - 1) + pmtVal * (Math.pow(1 + rate, p - 1) - 1) / rate;
        const ipmt = (tp === 1 && p === 1) ? 0 : fvB * rate;
        cum += pmtVal - ipmt;
      }
      return cum;
    }
    case "EFFECT": {
      // EFFECT(nominal_rate, npery) — effective annual interest rate
      const nominal = toNumber(evalNode(args[0]));
      const npery = Math.floor(toNumber(evalNode(args[1])));
      if (nominal <= 0 || npery < 1) return "#NUM!";
      return Math.pow(1 + nominal / npery, npery) - 1;
    }
    case "NOMINAL": {
      // NOMINAL(effect_rate, npery) — nominal annual interest rate
      const effect = toNumber(evalNode(args[0]));
      const npery = Math.floor(toNumber(evalNode(args[1])));
      if (effect <= 0 || npery < 1) return "#NUM!";
      return npery * (Math.pow(1 + effect, 1 / npery) - 1);
    }
    case "XNPV": {
      // XNPV(rate, values, dates)
      const rate = toNumber(evalNode(args[0]));
      if (rate <= -1) return "#NUM!";
      let values: number[] = [];
      let dates: number[] = [];
      if (args[1].type === "range") {
        values = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      } else {
        values = [toNumber(evalNode(args[1]))];
      }
      if (args[2].type === "range") {
        dates = rangeValues(args[2].start, args[2].end, getCell).map(v => dateSerialArg(v)).filter((v): v is number => typeof v === "number");
      } else {
        const date = dateSerialArg(evalNode(args[2]));
        if (date === "#VALUE!") return date;
        dates = [date];
      }
      if (values.length !== dates.length || values.length === 0) return "#NUM!";
      const d0 = dates[0];
      let npv = 0;
      for (let i = 0; i < values.length; i++) {
        const years = (dates[i] - d0) / 365;
        npv += values[i] / Math.pow(1 + rate, years);
      }
      return npv;
    }
    case "XIRR": {
      // XIRR(values, dates, guess?)
      let values: number[] = [];
      let dates: number[] = [];
      if (args[0].type === "range") {
        values = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      } else {
        values = [toNumber(evalNode(args[0]))];
      }
      if (args[1].type === "range") {
        dates = rangeValues(args[1].start, args[1].end, getCell).map(v => dateSerialArg(v)).filter((v): v is number => typeof v === "number");
      } else {
        const date = dateSerialArg(evalNode(args[1]));
        if (date === "#VALUE!") return date;
        dates = [date];
      }
      if (values.length !== dates.length || values.length === 0) return "#NUM!";
      let guess = args.length > 2 ? toNumber(evalNode(args[2])) : 0.1;
      const d0 = dates[0];
      for (let iter = 0; iter < 200; iter++) {
        let f = 0, df = 0;
        for (let i = 0; i < values.length; i++) {
          const years = (dates[i] - d0) / 365;
          const denom = Math.pow(1 + guess, years);
          f += values[i] / denom;
          df -= years * values[i] / (denom * (1 + guess));
        }
        if (Math.abs(df) < 1e-15) break;
        const next = guess - f / df;
        if (Math.abs(next - guess) < 1e-10) return next;
        guess = next;
      }
      return "#NUM!";
    }
    case "MIRR": {
      // MIRR(values, finance_rate, reinvest_rate)
      let values: number[] = [];
      if (args[0].type === "range") {
        values = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      } else {
        values = flattenArgs(args.slice(0, 1), getCell, evalNode).map(v => toNumber(v));
      }
      const fRate = toNumber(evalNode(args[1]));
      const rRate = toNumber(evalNode(args[2]));
      const n = values.length;
      if (n === 0) return "#NUM!";
      let pvNeg = 0, fvPos = 0;
      for (let i = 0; i < n; i++) {
        if (values[i] < 0) pvNeg += values[i] / Math.pow(1 + fRate, i);
        else fvPos += values[i] * Math.pow(1 + rRate, n - 1 - i);
      }
      if (pvNeg === 0) return "#DIV/0!";
      return Math.pow(-fvPos / pvNeg, 1 / (n - 1)) - 1;
    }
    case "FVSCHEDULE": {
      // FVSCHEDULE(principal, schedule_range)
      let principal = toNumber(evalNode(args[0]));
      let rates: number[] = [];
      if (args[1].type === "range") {
        rates = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      } else {
        rates = [toNumber(evalNode(args[1]))];
      }
      for (const r of rates) {
        principal *= (1 + r);
      }
      return principal;
    }
    case "PDURATION": {
      // PDURATION(rate, pv, fv) — periods to reach target value
      const rate = toNumber(evalNode(args[0]));
      const pv = toNumber(evalNode(args[1]));
      const fv = toNumber(evalNode(args[2]));
      if (rate <= 0 || pv <= 0 || fv <= 0) return "#NUM!";
      return (Math.log(fv) - Math.log(pv)) / Math.log(1 + rate);
    }
    case "RRI": {
      // RRI(nper, pv, fv) — equivalent interest rate
      const nper = toNumber(evalNode(args[0]));
      const pv = toNumber(evalNode(args[1]));
      const fv = toNumber(evalNode(args[2]));
      if (nper <= 0 || pv === 0) return "#NUM!";
      return Math.pow(fv / pv, 1 / nper) - 1;
    }
    case "DOLLARDE": {
      // DOLLARDE(fractional_dollar, fraction) — convert fractional to decimal
      const fd = toNumber(evalNode(args[0]));
      const frac = Math.floor(toNumber(evalNode(args[1])));
      if (frac <= 0) return "#NUM!";
      const intPart = Math.trunc(fd);
      const fracPart = fd - intPart;
      return intPart + fracPart * 10 / frac;
    }
    case "DOLLARFR": {
      // DOLLARFR(decimal_dollar, fraction) — convert decimal to fractional
      const dd = toNumber(evalNode(args[0]));
      const frac = Math.floor(toNumber(evalNode(args[1])));
      if (frac <= 0) return "#NUM!";
      const intPart = Math.trunc(dd);
      const fracPart = dd - intPart;
      return intPart + fracPart * frac / 10;
    }
    case "TBILLEQ": {
      // TBILLEQ(settlement, maturity, discount) — T-bill bond-equiv yield
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const disc = toNumber(evalNode(args[2]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const dsm = Math.floor(mat) - Math.floor(settle);
      if (dsm <= 0 || disc <= 0) return "#NUM!";
      return (365 * disc) / (360 - disc * dsm);
    }
    case "TBILLPRICE": {
      // TBILLPRICE(settlement, maturity, discount)
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const disc = toNumber(evalNode(args[2]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const dsm = Math.floor(mat) - Math.floor(settle);
      if (dsm <= 0) return "#NUM!";
      return 100 * (1 - disc * dsm / 360);
    }
    case "TBILLYIELD": {
      // TBILLYIELD(settlement, maturity, price)
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const price = toNumber(evalNode(args[2]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const dsm = Math.floor(mat) - Math.floor(settle);
      if (dsm <= 0 || price <= 0) return "#NUM!";
      return ((100 - price) / price) * (360 / dsm);
    }
    case "ACCRINT": {
      // ACCRINT(issue, first_interest, settlement, rate, par, frequency)
      const issue = dateSerialArg(evalNode(args[0]));
      const settlement = dateSerialArg(evalNode(args[2]));
      if (typeof issue !== "number" || typeof settlement !== "number") return "#VALUE!";
      const rate = toNumber(evalNode(args[3]));
      const par = args.length > 4 ? toNumber(evalNode(args[4])) : 1000;
      const freq = args.length > 5 ? toNumber(evalNode(args[5])) : 2;
      if (rate <= 0 || par <= 0 || freq <= 0) return "#NUM!";
      const years = (settlement - issue) / 365.25;
      return par * rate * years;
    }
    case "DISC": {
      // DISC(settlement, maturity, price, redemption, basis?)
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const price = toNumber(evalNode(args[2]));
      const redemption = toNumber(evalNode(args[3]));
      const dsm = mat - settle;
      if (dsm <= 0 || redemption <= 0) return "#NUM!";
      return ((redemption - price) / redemption) * (365 / dsm);
    }
    case "INTRATE": {
      // INTRATE(settlement, maturity, investment, redemption, basis?)
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (settle === "#VALUE!" || mat === "#VALUE!") return "#VALUE!";
      const invest = toNumber(evalNode(args[2]));
      const redemption = toNumber(evalNode(args[3]));
      const dsm = mat - settle;
      if (dsm <= 0 || invest <= 0) return "#NUM!";
      return ((redemption - invest) / invest) * (365 / dsm);
    }
    case "RECEIVED": {
      // RECEIVED(settlement, maturity, investment, discount, basis?)
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (settle === "#VALUE!" || mat === "#VALUE!") return "#VALUE!";
      const invest = toNumber(evalNode(args[2]));
      const disc = toNumber(evalNode(args[3]));
      const dsm = mat - settle;
      if (dsm <= 0) return "#NUM!";
      return invest / (1 - disc * dsm / 365);
    }
    case "ISPMT": {
      // ISPMT(rate, per, nper, pv) — interest for even-principal payments
      const rate = toNumber(evalNode(args[0]));
      const per = toNumber(evalNode(args[1]));
      const nper = toNumber(evalNode(args[2]));
      const pv = toNumber(evalNode(args[3]));
      if (nper === 0) return "#DIV/0!";
      return pv * rate * (per / nper - 1);
    }

    // ─── Engineering functions ─────────────────────
    case "BIN2DEC": {
      const s = toString(evalNode(args[0]));
      const v = parseInt(s, 2);
      return isNaN(v) ? "#NUM!" : v;
    }
    case "BIN2HEX": {
      const v = parseInt(toString(evalNode(args[0])), 2);
      if (isNaN(v)) return "#NUM!";
      const places = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const hex = (v < 0 ? (v + 0x10000000000).toString(16) : v.toString(16)).toUpperCase();
      return places > 0 ? hex.padStart(places, '0') : hex;
    }
    case "BIN2OCT": {
      const v = parseInt(toString(evalNode(args[0])), 2);
      if (isNaN(v)) return "#NUM!";
      return v.toString(8);
    }
    case "DEC2BIN": {
      const v = toNumber(evalNode(args[0]));
      if (v < -512 || v > 511) return "#NUM!";
      return v < 0 ? (v + 1024).toString(2) : v.toString(2);
    }
    case "DEC2HEX": {
      const v = toNumber(evalNode(args[0]));
      const places = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      const hex = (v < 0 ? (v + 0x10000000000).toString(16) : v.toString(16)).toUpperCase();
      return places > 0 ? hex.padStart(places, '0') : hex;
    }
    case "DEC2OCT": {
      const v = toNumber(evalNode(args[0]));
      return v < 0 ? (v + 0o10000000000).toString(8) : v.toString(8);
    }
    case "HEX2BIN": {
      const v = parseInt(toString(evalNode(args[0])), 16);
      if (isNaN(v)) return "#NUM!";
      return v < 0 ? (v + 1024).toString(2) : v.toString(2);
    }
    case "HEX2DEC": {
      const s = toString(evalNode(args[0]));
      const v = parseInt(s, 16);
      return isNaN(v) ? "#NUM!" : v;
    }
    case "HEX2OCT": {
      const v = parseInt(toString(evalNode(args[0])), 16);
      if (isNaN(v)) return "#NUM!";
      return v.toString(8);
    }
    case "OCT2BIN": {
      const v = parseInt(toString(evalNode(args[0])), 8);
      if (isNaN(v)) return "#NUM!";
      return v.toString(2);
    }
    case "OCT2DEC": {
      const v = parseInt(toString(evalNode(args[0])), 8);
      return isNaN(v) ? "#NUM!" : v;
    }
    case "OCT2HEX": {
      const v = parseInt(toString(evalNode(args[0])), 8);
      if (isNaN(v)) return "#NUM!";
      return v.toString(16).toUpperCase();
    }
    case "DELTA": {
      const a = toNumber(evalNode(args[0]));
      const b = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      return a === b ? 1 : 0;
    }
    case "GESTEP": {
      const a = toNumber(evalNode(args[0]));
      const step = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      return a >= step ? 1 : 0;
    }
    case "ERF": {
      const x = toNumber(evalNode(args[0]));
      // Abramowitz and Stegun approximation
      const t = 1 / (1 + 0.3275911 * Math.abs(x));
      const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
      const result = 1 - poly * Math.exp(-x * x);
      return x >= 0 ? result : -result;
    }
    case "ERFC": {
      const x = toNumber(evalNode(args[0]));
      const t = 1 / (1 + 0.3275911 * Math.abs(x));
      const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
      const erf = 1 - poly * Math.exp(-x * x);
      return x >= 0 ? 1 - erf : 1 + erf;
    }
    case "CONVERT": {
      // CONVERT(number, from_unit, to_unit) — unit conversion
      const num = toNumber(evalNode(args[0]));
      const from = toString(evalNode(args[1])).toLowerCase();
      const to = toString(evalNode(args[2])).toLowerCase();
      const units: Record<string, Record<string, number>> = {
        m: { m: 1, km: 0.001, cm: 100, mm: 1000, in: 39.3701, ft: 3.28084, yd: 1.09361, mi: 0.000621371 },
        kg: { kg: 1, g: 1000, mg: 1e6, lb: 2.20462, oz: 35.274, ton: 0.001 },
        c: { c: 1, f: 1, k: 1 }, // special handling
        l: { l: 1, ml: 1000, gal: 0.264172, qt: 1.05669, pt: 2.11338, cup: 4.22675, floz: 33.814 },
      };
      // Temperature special case
      if ((from === 'c' || from === 'f' || from === 'k') && (to === 'c' || to === 'f' || to === 'k')) {
        let celsius = from === 'c' ? num : from === 'f' ? (num - 32) * 5/9 : num - 273.15;
        return to === 'c' ? celsius : to === 'f' ? celsius * 9/5 + 32 : celsius + 273.15;
      }
      // Find conversion group
      for (const group of Object.values(units)) {
        if (from in group && to in group) {
          return num / group[from] * group[to];
        }
      }
      return "#N/A";
    }

    case "QUARTILE": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const q = toNumber(evalNode(args[1]));
      if (q < 0 || q > 4 || vals.length === 0) return "#NUM!";
      vals.sort((a, b) => a - b);
      const k = q / 4;
      const idx = k * (vals.length - 1);
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (idx - lo);
    }
    case "PERCENTRANK": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const x = toNumber(evalNode(args[1]));
      if (vals.length === 0) return "#NUM!";
      vals.sort((a, b) => a - b);
      if (x < vals[0] || x > vals[vals.length - 1]) return "#NUM!";
      if (vals.length === 1) return x === vals[0] ? 1 : "#NUM!";
      const below = vals.filter(v => v < x).length;
      const equal = vals.filter(v => v === x).length;
      return (below + 0.5 * (equal - 1)) / (vals.length - 1);
    }
    case "GEOMEAN": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number" && v > 0) as number[];
      if (vals.length === 0) return "#NUM!";
      const logSum = vals.reduce((s, v) => s + Math.log(v), 0);
      return Math.exp(logSum / vals.length);
    }
    case "HARMEAN": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number" && v > 0) as number[];
      if (vals.length === 0) return "#NUM!";
      const recipSum = vals.reduce((s, v) => s + 1 / v, 0);
      return vals.length / recipSum;
    }
    case "TRIMMEAN": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const pct = toNumber(evalNode(args[1]));
      if (pct < 0 || pct >= 1 || vals.length === 0) return "#NUM!";
      vals.sort((a, b) => a - b);
      const trim = Math.floor(vals.length * pct / 2);
      const trimmed = vals.slice(trim, vals.length - trim);
      return trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
    }
    case "DEVSQ": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (vals.length === 0) return 0;
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      return vals.reduce((s, v) => s + (v - mean) ** 2, 0);
    }
    case "AVEDEV": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (vals.length === 0) return 0;
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      return vals.reduce((s, v) => s + Math.abs(v - mean), 0) / vals.length;
    }
    case "KURT": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      const n = vals.length;
      if (n < 4) return "#NUM!";
      const mean = vals.reduce((s, v) => s + v, 0) / n;
      const s2 = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
      const s = Math.sqrt(s2);
      if (s === 0) return "#DIV/0!";
      const m4 = vals.reduce((sum, v) => sum + ((v - mean) / s) ** 4, 0);
      return (n * (n + 1) * m4) / ((n - 1) * (n - 2) * (n - 3)) - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
    }
    case "SKEW": {
      const vals = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      const n = vals.length;
      if (n < 3) return "#NUM!";
      const mean = vals.reduce((s, v) => s + v, 0) / n;
      const s2 = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
      const s = Math.sqrt(s2);
      if (s === 0) return "#DIV/0!";
      const m3 = vals.reduce((sum, v) => sum + ((v - mean) / s) ** 3, 0);
      return (n * m3) / ((n - 1) * (n - 2));
    }
    case "FISHER": {
      const x = toNumber(evalNode(args[0]));
      if (x <= -1 || x >= 1) return "#NUM!";
      return 0.5 * Math.log((1 + x) / (1 - x));
    }
    case "FISHERINV": {
      const y = toNumber(evalNode(args[0]));
      const e2y = Math.exp(2 * y);
      return (e2y - 1) / (e2y + 1);
    }
    case "CONFIDENCE": {
      // CONFIDENCE(alpha, standard_dev, size)
      const alpha = toNumber(evalNode(args[0]));
      const sd = toNumber(evalNode(args[1]));
      const n = toNumber(evalNode(args[2]));
      if (alpha <= 0 || alpha >= 1 || sd <= 0 || n < 1) return "#NUM!";
      // Approximate z using rational approximation
      const p = 1 - alpha / 2;
      const t = Math.sqrt(-2 * Math.log(1 - p));
      const z = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
      return z * sd / Math.sqrt(n);
    }
    case "CORREL": {
      let xvals: number[] = [];
      let yvals: number[] = [];
      if (args[0].type === "range") xvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") yvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 2) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < n; i++) {
        sxy += (xvals[i] - mx) * (yvals[i] - my);
        sxx += (xvals[i] - mx) ** 2;
        syy += (yvals[i] - my) ** 2;
      }
      const denom = Math.sqrt(sxx * syy);
      return denom === 0 ? "#DIV/0!" : sxy / denom;
    }
    case "COVAR": {
      let xvals: number[] = [];
      let yvals: number[] = [];
      if (args[0].type === "range") xvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") yvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n === 0) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let cov = 0;
      for (let i = 0; i < n; i++) cov += (xvals[i] - mx) * (yvals[i] - my);
      return cov / n;
    }
    case "SLOPE": {
      let xvals: number[] = [];
      let yvals: number[] = [];
      if (args[0].type === "range") yvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") xvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 2) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xvals[i] - mx) * (yvals[i] - my); sxx += (xvals[i] - mx) ** 2; }
      return sxx === 0 ? "#DIV/0!" : sxy / sxx;
    }
    case "INTERCEPT": {
      let xvals: number[] = [];
      let yvals: number[] = [];
      if (args[0].type === "range") yvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") xvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 2) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xvals[i] - mx) * (yvals[i] - my); sxx += (xvals[i] - mx) ** 2; }
      if (sxx === 0) return "#DIV/0!";
      return my - (sxy / sxx) * mx;
    }
    case "RSQ": {
      let xvals: number[] = [];
      let yvals: number[] = [];
      if (args[0].type === "range") yvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") xvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 2) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < n; i++) { sxy += (xvals[i] - mx) * (yvals[i] - my); sxx += (xvals[i] - mx) ** 2; syy += (yvals[i] - my) ** 2; }
      const denom = sxx * syy;
      return denom === 0 ? "#DIV/0!" : (sxy ** 2) / denom;
    }
    case "FORECAST": {
      const x = toNumber(evalNode(args[0]));
      let yvals: number[] = [];
      let xvals: number[] = [];
      if (args[1].type === "range") yvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[1]))];
      if (args[2].type === "range") xvals = rangeValues(args[2].start, args[2].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[2]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 2) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xvals[i] - mx) * (yvals[i] - my); sxx += (xvals[i] - mx) ** 2; }
      if (sxx === 0) return "#DIV/0!";
      const slope = sxy / sxx;
      return my + slope * (x - mx);
    }
    case "STEYX": {
      let yvals: number[] = [];
      let xvals: number[] = [];
      if (args[0].type === "range") yvals = rangeValues(args[0].start, args[0].end, getCell).map(v => toNumber(v));
      else yvals = [toNumber(evalNode(args[0]))];
      if (args[1].type === "range") xvals = rangeValues(args[1].start, args[1].end, getCell).map(v => toNumber(v));
      else xvals = [toNumber(evalNode(args[1]))];
      const n = Math.min(xvals.length, yvals.length);
      if (n < 3) return "#N/A";
      const mx = xvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yvals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < n; i++) { sxy += (xvals[i] - mx) * (yvals[i] - my); sxx += (xvals[i] - mx) ** 2; syy += (yvals[i] - my) ** 2; }
      if (sxx === 0) return "#DIV/0!";
      return Math.sqrt((syy - sxy ** 2 / sxx) / (n - 2));
    }
    case "COMBINA": {
      // Like Excel, fractional arguments are truncated.
      const n = Math.trunc(toNumber(evalNode(args[0])));
      const k = Math.trunc(toNumber(evalNode(args[1])));
      if (!Number.isFinite(n) || !Number.isFinite(k) || n < 0 || k < 0) return "#NUM!";
      let result = 1;
      const total = n + k - 1;
      for (let i = 0; i < Math.min(k, total - k); i++) {
        result = result * (total - i) / (i + 1);
        if (!Number.isFinite(result)) return "#NUM!"; // overflow: also bounds the loop for huge k
      }
      return Math.round(result);
    }
    case "MULTINOMIAL": {
      const vals = flattenArgs(args, getCell, evalNode).map(v => Math.round(toNumber(v)));
      if (vals.some(v => v < 0)) return "#NUM!";
      const total = vals.reduce((s, v) => s + v, 0);
      let num = 1;
      for (let i = 2; i <= total; i++) num *= i;
      for (const v of vals) { let d = 1; for (let i = 2; i <= v; i++) d *= i; num /= d; }
      return num;
    }
    case "SERIESSUM": {
      // SERIESSUM(x, n, m, coefficients)
      const x = toNumber(evalNode(args[0]));
      const n = toNumber(evalNode(args[1]));
      const m = toNumber(evalNode(args[2]));
      const coeffs = args[3].type === "range" ? rangeValues(args[3].start, args[3].end, getCell).map(v => toNumber(v)) : [toNumber(evalNode(args[3]))];
      let result = 0;
      for (let i = 0; i < coeffs.length; i++) {
        result += coeffs[i] * Math.pow(x, n + i * m);
      }
      return result;
    }
    case "SUBTOTAL": {
      const fn = toNumber(evalNode(args[0]));
      const vals = flattenArgs(args.slice(1), getCell, evalNode).filter(v => typeof v === "number") as number[];
      switch (fn) {
        case 1: case 101: return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
        case 2: case 102: return vals.length;
        case 3: case 103: return flattenArgs(args.slice(1), getCell, evalNode).filter(v => v !== null && v !== "").length;
        case 4: case 104: return vals.length ? Math.max(...vals) : 0;
        case 5: case 105: return vals.length ? Math.min(...vals) : 0;
        case 6: case 106: {
          const n = vals.length;
          if (n === 0) return 0;
          const mean = vals.reduce((s, v) => s + v, 0) / n;
          return Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
        }
        case 7: case 107: {
          const n = vals.length;
          if (n < 2) return 0;
          const mean = vals.reduce((s, v) => s + v, 0) / n;
          return Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
        }
        case 9: case 109: return vals.reduce((s, v) => s + v, 0);
        case 10: case 110: {
          const n = vals.length;
          if (n < 2) return "#DIV/0!";
          const mean = vals.reduce((s, v) => s + v, 0) / n;
          return vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
        }
        case 11: case 111: {
          const n = vals.length;
          if (n < 2) return "#DIV/0!";
          const mean = vals.reduce((s, v) => s + v, 0) / n;
          return Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
        }
        default: return "#VALUE!";
      }
    }
    case "AGGREGATE": {
      // Simplified AGGREGATE — same as SUBTOTAL
      const fn = toNumber(evalNode(args[0]));
      const options = toNumber(evalNode(args[1]));
      if (![0, 1, 2, 3, 4, 5, 6, 7].includes(options) || ![1, 4, 5, 9, 14].includes(fn)) return "#VALUE!";
      const vals = flattenArgs(args.slice(2), getCell, evalNode).filter(v => typeof v === "number") as number[];
      switch (fn) {
        case 1: return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
        case 4: return vals.length ? Math.max(...vals) : 0;
        case 5: return vals.length ? Math.min(...vals) : 0;
        case 9: return vals.reduce((s, v) => s + v, 0);
        case 14: {
          vals.sort((a, b) => a - b);
          return vals.length ? vals[Math.max(0, Math.min(vals.length - 1, Math.floor(toNumber(evalNode(args[3])) * (vals.length - 1))))] : 0;
        }
        default: return "#VALUE!";
      }
    }

    // ─── Date functions (additions) ─────────────────────
    case "NETWORKDAYS": {
      // NETWORKDAYS(start_date, end_date, [holidays])
      const startArg = dateSerialArg(evalNode(args[0]));
      const endArg = dateSerialArg(evalNode(args[1]));
      if (startArg === "#VALUE!" || endArg === "#VALUE!") return "#VALUE!";
      const start = Math.floor(startArg), end = Math.floor(endArg);
      if (!partsFromSerial(start) || !partsFromSerial(end)) return "#NUM!";
      const holidays = new Set(flattenArgs(args.slice(2), getCell, evalNode).filter((h): h is number => typeof h === "number").map(Math.floor));
      const dir = end >= start ? 1 : -1;
      let count = 0;
      for (let d = start; dir > 0 ? d <= end : d >= end; d += dir) {
        const weekday = ((d + 5) % 7 + 7) % 7; // Monday = 0
        if (weekday < 5 && !holidays.has(d)) count++;
      }
      return dir > 0 ? count : -count;
    }
    case "NETWORKDAYS.INTL": {
      const startArg = dateSerialArg(evalNode(args[0])), endArg = dateSerialArg(evalNode(args[1]));
      if (startArg === "#VALUE!" || endArg === "#VALUE!") return "#VALUE!";
      const start = Math.floor(startArg), end = Math.floor(endArg);
      if (!partsFromSerial(start) || !partsFromSerial(end)) return "#NUM!";
      const weekend = args.length > 2 ? evalNode(args[2]) : 1;
      const isWeekend = weekendDays(weekend);
      // Excel: an invalid weekend number is #NUM!, an invalid weekend string is #VALUE! (GF07 test).
      if (!isWeekend) return typeof weekend === "string" ? "#VALUE!" : "#NUM!";
      const holidayArg = args.length > 3 ? 3 : 2;
      const holidays = new Set(flattenArgs(args.slice(holidayArg), getCell, evalNode).filter((h): h is number => typeof h === "number").map(Math.floor));
      const dir = end >= start ? 1 : -1;
      let count = 0;
      for (let d = start; dir > 0 ? d <= end : d >= end; d += dir) {
        const weekday = ((d + 5) % 7 + 7) % 7;
        if (!isWeekend[weekday] && !holidays.has(d)) count++;
      }
      return dir > 0 ? count : -count;
    }
    case "WORKDAY": {
      // WORKDAY(start_date, days, [holidays])
      const startArg = dateSerialArg(evalNode(args[0]));
      if (startArg === "#VALUE!") return startArg;
      const days = toNumber(evalNode(args[1]));
      let d = Math.floor(startArg);
      if (!partsFromSerial(d) || !Number.isFinite(days)) return "#NUM!";
      const holidays = new Set(flattenArgs(args.slice(2), getCell, evalNode).filter((h): h is number => typeof h === "number").map(Math.floor));
      const dir = days >= 0 ? 1 : -1;
      let remaining = Math.abs(Math.trunc(days));
      while (remaining > 0) {
        d += dir;
        if (!partsFromSerial(d)) return "#NUM!";
        const weekday = ((d + 5) % 7 + 7) % 7;
        if (weekday < 5 && !holidays.has(d)) remaining--;
      }
      return d;
    }
    case "WORKDAY.INTL": {
      const startArg = dateSerialArg(evalNode(args[0]));
      if (startArg === "#VALUE!") return startArg;
      const days = toNumber(evalNode(args[1]));
      let d = Math.floor(startArg);
      if (!partsFromSerial(d) || !Number.isFinite(days)) return "#NUM!";
      const weekendArg = args.length > 2 ? evalNode(args[2]) : 1;
      const weekend = weekendDays(weekendArg);
      // Excel: an invalid weekend number is #NUM!, an invalid weekend string is #VALUE! (GF07 test).
      if (!weekend) return typeof weekendArg === "string" ? "#VALUE!" : "#NUM!";
      const holidayArg = args.length > 3 ? 3 : 2;
      const holidays = new Set(flattenArgs(args.slice(holidayArg), getCell, evalNode).filter((h): h is number => typeof h === "number").map(Math.floor));
      const dir = days >= 0 ? 1 : -1;
      let remaining = Math.abs(Math.trunc(days));
      while (remaining > 0) {
        d += dir;
        if (!partsFromSerial(d)) return "#NUM!";
        const weekday = ((d + 5) % 7 + 7) % 7;
        if (!weekend[weekday] && !holidays.has(d)) remaining--;
      }
      return d;
    }
    case "EDATE": {
      // EDATE(start_date, months)
      const start = dateSerialArg(evalNode(args[0]));
      if (start === "#VALUE!") return start;
      const parts = partsFromSerial(Math.floor(start));
      const months = Math.trunc(toNumber(evalNode(args[1])));
      if (!parts || !Number.isFinite(months)) return "#NUM!";
      const targetMonth = parts.month - 1 + months;
      const first = serialFromParts(parts.year, targetMonth + 1, 1);
      const next = serialFromParts(parts.year, targetMonth + 2, 1);
      if (first === null || next === null) return "#NUM!";
      const lastDay = Math.floor(next - first);
      return serialFromParts(parts.year, targetMonth + 1, Math.min(parts.day, lastDay)) ?? "#NUM!";
    }
    case "EOMONTH": {
      // EOMONTH(start_date, months)
      const start = dateSerialArg(evalNode(args[0]));
      if (start === "#VALUE!") return start;
      const parts = partsFromSerial(Math.floor(start));
      const months = Math.trunc(toNumber(evalNode(args[1])));
      if (!parts || !Number.isFinite(months)) return "#NUM!";
      const next = serialFromParts(parts.year, parts.month + months + 1, 1);
      return next === null ? "#NUM!" : next - 1;
    }
    case "DATEDIF": {
      const startSerial = dateSerialArg(evalNode(args[0]));
      const endSerial = dateSerialArg(evalNode(args[1]));
      const unit = toString(evalNode(args[2])).toUpperCase();
      if (startSerial === "#VALUE!" || endSerial === "#VALUE!") return "#VALUE!";
      const start = partsFromSerial(Math.floor(startSerial));
      const end = partsFromSerial(Math.floor(endSerial));
      if (!start || !end) return "#NUM!";
      if (endSerial < startSerial) return "#NUM!";
      const monthsApart = (end.year - start.year) * 12 + end.month - start.month;
      switch (unit) {
        case "Y": return end.year - start.year - (end.month < start.month || (end.month === start.month && end.day < start.day) ? 1 : 0);
        case "M": return monthsApart - (end.day < start.day ? 1 : 0);
        case "D": return Math.floor(endSerial) - Math.floor(startSerial);
        case "YM": return (monthsApart - (end.day < start.day ? 1 : 0) + 1200) % 12;
        case "YD": {
          const annual = serialFromParts(start.year, end.month, end.day) ?? 0;
          const nextAnnual = serialFromParts(start.year + 1, end.month, end.day) ?? annual;
          return Math.floor((annual < Math.floor(startSerial) ? nextAnnual : annual) - Math.floor(startSerial));
        }
        case "MD": return (end.day - start.day + 31) % 31;
        default: return "#VALUE!";
      }
    }

    // ─── Text functions (additions) ─────────────────────
    case "DOLLAR": {
      const val = toNumber(evalNode(args[0]));
      const decimals = args.length > 1 ? toNumber(evalNode(args[1])) : 2;
      if (!Number.isInteger(decimals) || decimals < -15 || decimals > 15) return "#VALUE!";
      return "$" + val.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    case "FIXED": {
      const val = toNumber(evalNode(args[0]));
      const decimals = args.length > 1 ? toNumber(evalNode(args[1])) : 2;
      if (!Number.isInteger(decimals) || decimals < -15 || decimals > 15) return "#VALUE!";
      const noCommas = args.length > 2 ? !!evalNode(args[2]) : false;
      if (noCommas) return val.toFixed(decimals);
      return val.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }

    // ─── Lookup functions (additions) ────────────────────
    case "INDIRECT": {
      // INDIRECT(ref_text) — evaluates a string as a cell reference
      const refText = toString(evalNode(args[0]));
      // Try to parse as A1 reference
      const m = refText.match(/^([A-Za-z]{1,3})(\d+)$/);
      if (m) {
        const col = letterToCol(m[1].toUpperCase());
        const row = parseInt(m[2], 10) - 1;
        return getCell(row, col);
      }
      // Try range A1:B2
      const rm = refText.match(/^([A-Za-z]{1,3})(\d+):([A-Za-z]{1,3})(\d+)$/);
      if (rm) {
        // For INDIRECT returning a range, we return the first cell value
        const col = letterToCol(rm[1].toUpperCase());
        const row = parseInt(rm[2], 10) - 1;
        return getCell(row, col);
      }
      return "#REF!";
    }
    case "OFFSET": {
      // OFFSET(reference, rows, cols, [height], [width])
      const refArg = args[0];
      let baseRow: number, baseCol: number;
      if (refArg.type === "cell") {
        baseRow = refArg.row;
        baseCol = refArg.col;
      } else if (refArg.type === "range") {
        baseRow = refArg.start.row;
        baseCol = refArg.start.col;
      } else {
        return "#VALUE!";
      }
      const rowOff = toNumber(evalNode(args[1]));
      const colOff = toNumber(evalNode(args[2]));
      const newRow = baseRow + rowOff;
      const newCol = baseCol + colOff;
      if (args.length > 3) {
        const height = toNumber(evalNode(args[3]));
        const width = args.length > 4 ? toNumber(evalNode(args[4])) : 1;
        if (height === 1 && width === 1) return getCell(newRow, newCol);
        // Multi-cell OFFSET returns sum (common spreadsheet behavior for single-value context)
        let sum = 0;
        for (let r = 0; r < height; r++) {
          for (let c = 0; c < width; c++) {
            sum += toNumber(getCell(newRow + r, newCol + c));
          }
        }
        return sum;
      }
      return getCell(newRow, newCol);
    }

    // ─── Math functions (additions) ─────────────────────
    case "MROUND": {
      const val = toNumber(evalNode(args[0]));
      const multiple = toNumber(evalNode(args[1]));
      if (multiple === 0) return 0;
      return Math.round(val / multiple) * multiple;
    }
    case "QUOTIENT": {
      const num = toNumber(evalNode(args[0]));
      const den = toNumber(evalNode(args[1]));
      if (den === 0) return "#DIV/0!";
      return Math.trunc(num / den);
    }

    // ─── Multi-criteria min/max (modern spreadsheet 2019+) ─────────
    case "MINIFS": {
      // MINIFS(min_range, criteria_range1, criteria1, ...)
      if (args.length < 3 || args.length % 2 === 0) return "#VALUE!";
      const minRangeArg = resolveArg(args[0]);
      if (minRangeArg.type !== "range") return "#VALUE!";
      const minValsArr = rangeValues(minRangeArg.start, minRangeArg.end, getCell);
      const minPairCount = (args.length - 1) / 2;
      const minRanges: CellValue[][] = [];
      const minCriteria: string[] = [];
      for (let p = 0; p < minPairCount; p++) {
        const cr = resolveArg(args[1 + p * 2]);
        if (cr.type !== "range") return "#VALUE!";
        minRanges.push(rangeValues(cr.start, cr.end, getCell));
        minCriteria.push(toString(evalNode(args[2 + p * 2])));
      }
      let minResult = Infinity;
      let minFound = false;
      for (let i = 0; i < minValsArr.length; i++) {
        let allMatch = true;
        for (let p = 0; p < minPairCount; p++) {
          if (!matchCriteria(minRanges[p][i], minCriteria[p])) { allMatch = false; break; }
        }
        if (allMatch) {
          const v = toNumber(minValsArr[i] ?? 0);
          if (v < minResult) minResult = v;
          minFound = true;
        }
      }
      return minFound ? minResult : 0;
    }
    case "MAXIFS": {
      // MAXIFS(max_range, criteria_range1, criteria1, ...)
      if (args.length < 3 || args.length % 2 === 0) return "#VALUE!";
      const maxRangeArg = resolveArg(args[0]);
      if (maxRangeArg.type !== "range") return "#VALUE!";
      const maxValsArr = rangeValues(maxRangeArg.start, maxRangeArg.end, getCell);
      const maxPairCount = (args.length - 1) / 2;
      const maxRanges: CellValue[][] = [];
      const maxCriteria: string[] = [];
      for (let p = 0; p < maxPairCount; p++) {
        const cr = resolveArg(args[1 + p * 2]);
        if (cr.type !== "range") return "#VALUE!";
        maxRanges.push(rangeValues(cr.start, cr.end, getCell));
        maxCriteria.push(toString(evalNode(args[2 + p * 2])));
      }
      let maxResult = -Infinity;
      let maxFound = false;
      for (let i = 0; i < maxValsArr.length; i++) {
        let allMatch = true;
        for (let p = 0; p < maxPairCount; p++) {
          if (!matchCriteria(maxRanges[p][i], maxCriteria[p])) { allMatch = false; break; }
        }
        if (allMatch) {
          const v = toNumber(maxValsArr[i] ?? 0);
          if (v > maxResult) maxResult = v;
          maxFound = true;
        }
      }
      return maxFound ? maxResult : 0;
    }

    // ─── Additional info functions ──────────────────────
    case "IFNA": {
      const val = evalNode(args[0]);
      return val === "#N/A" ? evalNode(args[1]) : val;
    }
    case "ISNA": {
      const v = evalNode(args[0]);
      return v === "#N/A";
    }
    case "ISLOGICAL": {
      const v = evalNode(args[0]);
      return typeof v === "boolean";
    }
    case "ISNONTEXT": {
      const v = evalNode(args[0]);
      return typeof v !== "string" || String(v).startsWith("#");
    }
    case "ISEVEN": {
      const v = toNumber(evalNode(args[0]));
      return Math.floor(v) % 2 === 0;
    }
    case "ISODD": {
      const v = toNumber(evalNode(args[0]));
      return Math.floor(v) % 2 !== 0;
    }

    // ─── Modern text functions (current-gen spreadsheet) ──────────────
    case "TEXTBEFORE": {
      const text = toString(evalNode(args[0]));
      const delimiter = toString(evalNode(args[1]));
      const instanceNum = args.length > 2 ? toNumber(evalNode(args[2])) : 1;
      if (!Number.isInteger(instanceNum) || instanceNum === 0) return "#VALUE!";
      let idx = -1;
      let searchFrom = 0;
      for (let i = 0; i < Math.abs(instanceNum); i++) {
        if (instanceNum > 0) {
          idx = text.indexOf(delimiter, searchFrom);
          if (idx < 0) return "#N/A";
          searchFrom = idx + delimiter.length;
        } else {
          idx = text.lastIndexOf(delimiter, searchFrom === 0 ? undefined : searchFrom);
          if (idx < 0) return "#N/A";
          searchFrom = idx - 1;
        }
      }
      return text.substring(0, idx);
    }
    case "TEXTAFTER": {
      const text = toString(evalNode(args[0]));
      const delimiter = toString(evalNode(args[1]));
      const instanceNum = args.length > 2 ? toNumber(evalNode(args[2])) : 1;
      if (!Number.isInteger(instanceNum) || instanceNum === 0) return "#VALUE!";
      let idx = -1;
      let searchFrom = 0;
      for (let i = 0; i < Math.abs(instanceNum); i++) {
        if (instanceNum > 0) {
          idx = text.indexOf(delimiter, searchFrom);
          if (idx < 0) return "#N/A";
          searchFrom = idx + delimiter.length;
        } else {
          idx = text.lastIndexOf(delimiter, searchFrom === 0 ? undefined : searchFrom);
          if (idx < 0) return "#N/A";
          searchFrom = idx - 1;
        }
      }
      return text.substring(idx + delimiter.length);
    }
    case "NUMBERVALUE": {
      const text = toString(evalNode(args[0]));
      const decSep = args.length > 1 ? toString(evalNode(args[1])) : ".";
      const grpSep = args.length > 2 ? toString(evalNode(args[2])) : ",";
      const cleaned = text.split(grpSep).join("").split(decSep).join(".");
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) return "#VALUE!";
      const n = Number(cleaned);
      return isNaN(n) ? "#VALUE!" : n;
    }
    case "ARRAYTOTEXT": {
      const vals = flattenArgs(args, getCell, evalNode);
      const format = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      if (format === 1) return "{" + vals.map(v => typeof v === "string" ? `"${v}"` : toString(v)).join(",") + "}";
      return vals.map(toString).join(", ");
    }
    case "VALUETOTEXT": {
      const val = evalNode(args[0]);
      const format = args.length > 1 ? toNumber(evalNode(args[1])) : 0;
      if (format === 1 && typeof val === "string") return `"${val}"`;
      return toString(val);
    }

    // ─── Modern match (current-gen spreadsheet) ────────────────────────
    case "XMATCH": {
      // XMATCH(lookup_value, lookup_array, [match_mode], [search_mode])
      const lookupVal = evalNode(args[0]);
      const lookupArr = resolveArg(args[1]);
      if (lookupArr.type !== "range") return "#VALUE!";
      // The lookup array as rows x columns (rangeToArray lives in the array-function evaluator).
      const lookupNode = args[1];
      const lookupValues: CellValue[][] = [];
      if (lookupNode.type === "range") {
        const { r1, c1, r2, c2 } = clampRange(lookupNode.start, lookupNode.end, lookupNode.sheetName);
        const flat = rangeValues(lookupNode.start, lookupNode.end, getCell, lookupNode.sheetName);
        const width = c2 - c1 + 1;
        for (let r = 0; r * width < flat.length && r <= r2 - r1; r++) lookupValues.push(flat.slice(r * width, (r + 1) * width));
      } else {
        lookupValues.push([evalNode(lookupNode)]);
      }
      const matchMode = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const searchMode = args.length > 3 ? toNumber(evalNode(args[3])) : 1;
      if (![-1, 0, 1, 2].includes(matchMode) || ![-2, -1, 1, 2].includes(searchMode)) return "#VALUE!";
      return evalXMATCHArray(lookupVal, lookupValues, matchMode, searchMode)[0]?.[0] ?? "#N/A";
    }

    // ─── Dynamic evaluation ─────────────────────────────
    case "EVALUATE": {
      // EVALUATE(expression_string) — evaluates a string as a formula expression
      const exprStr = toString(evalNode(args[0]));
      if (!exprStr || exprStr.startsWith("#")) return "#VALUE!";
      try {
        const innerAst = parseFormula(exprStr);
        return evaluate(innerAst, getCell);
      } catch {
        return "#VALUE!";
      }
    }

    // ─── Sparkline ─────────────────────────────────────
    case "SPARKLINE": {
      // SPARKLINE(data_range, [type]) — type: "line" (default), "bar", "area"
      const dataVals = args[0].type === "range"
        ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber)
        : [toNumber(evalNode(args[0]))];
      const sparkType = args.length > 1 ? toString(evalNode(args[1])) : "line";
      const color = args.length > 2 ? toString(evalNode(args[2])) : "#16a06d";
      return `__SPARK__${JSON.stringify({ values: dataVals, type: sparkType, color })}`;
    }

    // ── Row/Column info ──────────────────────────────────────
    case "ROW": {
      // ROW() returns current row (not available here, return 1)
      // ROW(ref) returns row of reference
      if (args.length === 0) return 1;
      if (args[0].type === "range") return args[0].start.row + 1;
      return 1;
    }
    case "ROWS": {
      if (args.length < 1 || args[0].type !== "range") return "#VALUE!";
      return Math.abs(args[0].end.row - args[0].start.row) + 1;
    }
    case "COLUMN": {
      if (args.length === 0) return 1;
      if (args[0].type === "range") return args[0].start.col + 1;
      return 1;
    }
    case "COLUMNS": {
      if (args.length < 1 || args[0].type !== "range") return "#VALUE!";
      return Math.abs(args[0].end.col - args[0].start.col) + 1;
    }

    // ── Date/Time functions ──────────────────────────────────
    case "TIME": {
      const h = toNumber(evalNode(args[0]));
      const m = toNumber(evalNode(args[1]));
      const s = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const total = h * 3600 + m * 60 + s;
      return total < 0 ? "#NUM!" : (total % 86400) / 86400;
    }
    case "TIMEVALUE": {
      const parsed = typeof evalNode(args[0]) === "string" ? parseDateText(evalNode(args[0]) as string) : null;
      return parsed === null ? "#VALUE!" : parsed - Math.floor(parsed);
    }
    case "WEEKDAY": {
      const serial = dateSerialArg(evalNode(args[0]));
      if (serial === "#VALUE!") return serial;
      if (serial < 0 || serial > MAX_SERIAL) return "#NUM!";
      const retType = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      const sundayZero = ((Math.floor(serial) - 1) % 7 + 7) % 7;
      if (retType === 1) return sundayZero + 1;
      if (retType === 2 || (retType >= 11 && retType <= 17)) return sundayZero === 0 ? 7 : sundayZero;
      if (retType === 3) return sundayZero === 0 ? 0 : sundayZero - 1;
      return "#NUM!";
    }
    case "WEEKNUM": {
      const serial = dateSerialArg(evalNode(args[0]));
      if (serial === "#VALUE!") return serial;
      const p = partsFromSerial(Math.floor(serial));
      if (!p) return "#NUM!";
      const jan1 = serialFromParts(p.year, 1, 1);
      if (jan1 === null) return "#NUM!";
      const type = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      if (type !== 1 && type !== 2 && !(type >= 11 && type <= 17)) return "#NUM!";
      const weekday = (Math.floor(serial) + 6) % 7;
      const janWeekday = (jan1 + 6) % 7;
      const monday = type === 2 || (type >= 11 && type <= 17);
      const firstDay = monday ? (janWeekday + 6) % 7 : janWeekday;
      const dayOfYear = Math.floor(serial) - jan1;
      return Math.floor((dayOfYear + firstDay) / 7) + 1;
    }
    case "ISOWEEKNUM": {
      const serial = dateSerialArg(evalNode(args[0]));
      if (serial === "#VALUE!") return serial;
      const day = Math.floor(serial);
      if (!partsFromSerial(day)) return "#NUM!";
      const isoDay = ((day + 6) % 7) || 7;
      const thursday = day + 4 - isoDay;
      const p = partsFromSerial(thursday);
      if (!p) return "#NUM!";
      const jan4 = serialFromParts(p.year, 1, 4)!;
      const week1 = jan4 - (((jan4 + 6) % 7) || 7) + 1;
      return Math.floor((thursday - week1) / 7) + 1;
    }

    // ── Trigonometric / Hyperbolic ───────────────────────────
    case "SINH": return Math.sinh(toNumber(evalNode(args[0])));
    case "COSH": return Math.cosh(toNumber(evalNode(args[0])));
    case "TANH": return Math.tanh(toNumber(evalNode(args[0])));
    case "ASINH": return Math.asinh(toNumber(evalNode(args[0])));
    case "ACOSH": {
      const av = toNumber(evalNode(args[0]));
      return av < 1 ? "#NUM!" : Math.acosh(av);
    }
    case "ATANH": {
      const atv = toNumber(evalNode(args[0]));
      return Math.abs(atv) >= 1 ? "#NUM!" : Math.atanh(atv);
    }
    case "COT": {
      const cv = toNumber(evalNode(args[0]));
      return cv === 0 ? "#DIV/0!" : 1 / Math.tan(cv);
    }
    case "CSC": {
      const csv = toNumber(evalNode(args[0]));
      return csv === 0 ? "#DIV/0!" : 1 / Math.sin(csv);
    }
    case "SEC": return 1 / Math.cos(toNumber(evalNode(args[0])));

    case "FORECAST.LINEAR": {
      if (args.length < 3) return "#VALUE!";
      const xF = toNumber(evalNode(args[0]));
      const yF = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const xFs = args[2].type === "range" ? rangeValues(args[2].start, args[2].end, getCell).map(toNumber) : [toNumber(evalNode(args[2]))];
      if (yF.length !== xFs.length || xFs.length < 2) return "#N/A";
      const nf = xFs.length;
      const mxF = xFs.reduce((a, b) => a + b, 0) / nf;
      const myF = yF.reduce((a, b) => a + b, 0) / nf;
      let nF = 0, dF = 0;
      for (let i = 0; i < nf; i++) { nF += (xFs[i] - mxF) * (yF[i] - myF); dF += (xFs[i] - mxF) ** 2; }
      if (dF === 0) return "#DIV/0!";
      const slope = nF / dF;
      return myF + slope * (xF - mxF);
    }
    case "AVERAGEA": {
      const aaVals: number[] = [];
      for (const a of args) {
        if (a.type === "range") {
          for (const v of rangeValues(a.start, a.end, getCell)) {
            if (v === null || v === undefined) continue;
            if (typeof v === "boolean") aaVals.push(v ? 1 : 0);
            else if (typeof v === "string") aaVals.push(0);
            else aaVals.push(toNumber(v));
          }
        } else {
          aaVals.push(toNumber(evalNode(a)));
        }
      }
      return aaVals.length === 0 ? "#DIV/0!" : aaVals.reduce((a, b) => a + b, 0) / aaVals.length;
    }
    case "MAXA": {
      const maVals: number[] = [];
      for (const a of args) {
        if (a.type === "range") {
          for (const v of rangeValues(a.start, a.end, getCell)) {
            if (v === null || v === undefined) continue;
            if (typeof v === "boolean") maVals.push(v ? 1 : 0);
            else if (typeof v === "string") maVals.push(0);
            else maVals.push(toNumber(v));
          }
        } else maVals.push(toNumber(evalNode(a)));
      }
      return maVals.length === 0 ? 0 : Math.max(...maVals);
    }
    case "MINA": {
      const miVals: number[] = [];
      for (const a of args) {
        if (a.type === "range") {
          for (const v of rangeValues(a.start, a.end, getCell)) {
            if (v === null || v === undefined) continue;
            if (typeof v === "boolean") miVals.push(v ? 1 : 0);
            else if (typeof v === "string") miVals.push(0);
            else miVals.push(toNumber(v));
          }
        } else miVals.push(toNumber(evalNode(a)));
      }
      return miVals.length === 0 ? 0 : Math.min(...miVals);
    }

    case "UNICHAR": return String.fromCodePoint(toNumber(evalNode(args[0])));
    case "UNICODE": {
      const us = toString(evalNode(args[0]));
      return us.length === 0 ? "#VALUE!" : us.codePointAt(0) ?? "#VALUE!";
    }
    case "BAHTTEXT": return toString(evalNode(args[0])); // simplified
    case "ROMAN": {
      let rn = Math.floor(toNumber(evalNode(args[0])));
      if (rn < 1 || rn > 3999) return "#VALUE!";
      const romanNumerals = [["M",1000],["CM",900],["D",500],["CD",400],["C",100],["XC",90],["L",50],["XL",40],["X",10],["IX",9],["V",5],["IV",4],["I",1]] as const;
      let rs = "";
      for (const [sym, val] of romanNumerals) { while (rn >= val) { rs += sym; rn -= val; } }
      return rs;
    }
    case "ARABIC": {
      const romanMap: Record<string, number> = { I:1, V:5, X:10, L:50, C:100, D:500, M:1000 };
      const rstr = toString(evalNode(args[0])).toUpperCase();
      let arResult = 0;
      for (let i = 0; i < rstr.length; i++) {
        const cur = romanMap[rstr[i]] ?? 0;
        const next = i + 1 < rstr.length ? (romanMap[rstr[i + 1]] ?? 0) : 0;
        arResult += cur < next ? -cur : cur;
      }
      return arResult;
    }

    case "NA": return "#N/A";
    case "SHEET": {
      // SHEET([value]) — returns 1-based index of a sheet by name, or active sheet index if no arg
      if (args.length === 0) {
        return (_sheetInfoResolver?.().activeIndex ?? 0) + 1;
      }
      const sheetName = toString(evalNode(args[0]));
      const info = _sheetInfoResolver?.();
      if (info) {
        const idx = info.names.findIndex(n => n.toLowerCase() === sheetName.toLowerCase());
        return idx >= 0 ? idx + 1 : "#N/A";
      }
      return 1;
    }
    case "SHEETS": {
      // SHEETS([reference]) — returns total number of sheets
      return _sheetInfoResolver?.().count ?? 1;
    }

    // ─── Complex Number Functions ────────────────────────
    case "COMPLEX": {
      const re = toNumber(evalNode(args[0]));
      const im = toNumber(evalNode(args[1]));
      const suffix = args.length > 2 ? toString(evalNode(args[2])) : "i";
      if (im === 0) return `${re}`;
      if (re === 0) return `${im}${suffix}`;
      return im > 0 ? `${re}+${im}${suffix}` : `${re}${im}${suffix}`;
    }
    case "IMREAL": {
      const cStr = toString(evalNode(args[0]));
      const reMatch = cStr.match(/^([+-]?\d+\.?\d*)/);
      return reMatch ? parseFloat(reMatch[1]) : 0;
    }
    case "IMAGINARY": {
      const cStr2 = toString(evalNode(args[0]));
      const imMatch = cStr2.match(/([+-]?\d+\.?\d*)[ij]$/);
      return imMatch ? parseFloat(imMatch[1]) : 0;
    }
    case "IMABS": {
      const cs = toString(evalNode(args[0]));
      const reM = cs.match(/^([+-]?\d+\.?\d*)/);
      const imM = cs.match(/([+-]?\d+\.?\d*)[ij]$/);
      const rr = reM ? parseFloat(reM[1]) : 0;
      const ii = imM ? parseFloat(imM[1]) : 0;
      return Math.sqrt(rr * rr + ii * ii);
    }
    case "IMSUM": {
      // Simplified: sum of two complex numbers as strings
      let totalRe = 0, totalIm = 0;
      for (const a of args) {
        const s = toString(evalNode(a));
        const rm = s.match(/^([+-]?\d+\.?\d*)/);
        const im2 = s.match(/([+-]?\d+\.?\d*)[ij]$/);
        totalRe += rm ? parseFloat(rm[1]) : 0;
        totalIm += im2 ? parseFloat(im2[1]) : 0;
      }
      if (totalIm === 0) return `${totalRe}`;
      if (totalRe === 0) return `${totalIm}i`;
      return totalIm > 0 ? `${totalRe}+${totalIm}i` : `${totalRe}${totalIm}i`;
    }

    // ─── Statistical Distribution Functions ──────────────
    case "NORM.DIST":
    case "NORMDIST": {
      const ndX = toNumber(evalNode(args[0]));
      const ndMean = toNumber(evalNode(args[1]));
      const ndStd = toNumber(evalNode(args[2]));
      const ndCum = args.length > 3 ? evalNode(args[3]) : true;
      if (ndStd <= 0) return "#NUM!";
      const z = (ndX - ndMean) / ndStd;
      if (ndCum) {
        // CDF using error function approximation
        return 0.5 * (1 + erf(z / Math.sqrt(2)));
      } else {
        // PDF
        return (1 / (ndStd * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * z * z);
      }
    }
    case "NORM.S.DIST":
    case "NORMSDIST": {
      const nsX = toNumber(evalNode(args[0]));
      const nsCum = args.length > 1 ? evalNode(args[1]) : true;
      if (nsCum) {
        return 0.5 * (1 + erf(nsX / Math.sqrt(2)));
      } else {
        return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * nsX * nsX);
      }
    }
    case "POISSON.DIST":
    case "POISSON": {
      const pX = Math.floor(toNumber(evalNode(args[0])));
      const pMean = toNumber(evalNode(args[1]));
      const pCum = args.length > 2 ? evalNode(args[2]) : true;
      if (pX < 0 || pMean < 0) return "#NUM!";
      if (pCum) {
        let sum = 0;
        for (let k = 0; k <= pX; k++) {
          sum += Math.pow(pMean, k) * Math.exp(-pMean) / factorial(k);
        }
        return sum;
      }
      return Math.pow(pMean, pX) * Math.exp(-pMean) / factorial(pX);
    }
    case "BINOM.DIST":
    case "BINOMDIST": {
      const bK = Math.floor(toNumber(evalNode(args[0])));
      const bN = Math.floor(toNumber(evalNode(args[1])));
      const bP = toNumber(evalNode(args[2]));
      const bCum = args.length > 3 ? evalNode(args[3]) : false;
      if (bK < 0 || bN < 0 || bP < 0 || bP > 1 || bK > bN) return "#NUM!";
      const binomPmf = (k: number, n: number, p: number) => {
        let coeff = 1;
        for (let i = 0; i < k; i++) coeff = coeff * (n - i) / (i + 1);
        return coeff * Math.pow(p, k) * Math.pow(1 - p, n - k);
      };
      if (bCum) {
        let sum = 0;
        for (let i = 0; i <= bK; i++) sum += binomPmf(i, bN, bP);
        return sum;
      }
      return binomPmf(bK, bN, bP);
    }
    case "CHISQ.DIST":
    case "CHIDIST": {
      const chiX = toNumber(evalNode(args[0]));
      const chiDf = Math.floor(toNumber(evalNode(args[1])));
      if (chiX < 0 || chiDf < 1) return "#NUM!";
      // Regularized lower incomplete gamma via series expansion: P(a, x)
      const a = chiDf / 2;
      const x = chiX / 2;
      if (x === 0) return 0;
      let sum = 0, term = 1 / a;
      sum = term;
      for (let n = 1; n < 200; n++) {
        term *= x / (a + n);
        sum += term;
        if (Math.abs(term) < 1e-14 * Math.abs(sum)) break;
      }
      return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - lnGamma(a)) * sum));
    }
    case "T.DIST": {
      const tX = toNumber(evalNode(args[0]));
      const tDf = Math.floor(toNumber(evalNode(args[1])));
      if (tDf < 1) return "#NUM!";
      return tDistCDF(tX, tDf);
    }
    case "CONFIDENCE.NORM": {
      const alpha = toNumber(evalNode(args[0]));
      const stdDev = toNumber(evalNode(args[1]));
      const size = toNumber(evalNode(args[2]));
      if (alpha <= 0 || alpha >= 1 || stdDev <= 0 || size < 1) return "#NUM!";
      // Inverse normal CDF via rational approximation (Abramowitz & Stegun 26.2.23)
      const p = 1 - alpha / 2;
      const t = Math.sqrt(-2 * Math.log(1 - p));
      const zVal = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
      return zVal * stdDev / Math.sqrt(size);
    }
    case "FREQUENCY": {
      // Returns array of frequency counts
      const dataArr = args[0].type === "range"
        ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber).filter(v => !isNaN(v))
        : [toNumber(evalNode(args[0]))];
      const binsArr = args[1].type === "range"
        ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber).filter(v => !isNaN(v)).sort((a, b) => a - b)
        : [toNumber(evalNode(args[1]))];
      const freqs: number[] = new Array(binsArr.length + 1).fill(0);
      for (const v of dataArr) {
        let placed = false;
        for (let i = 0; i < binsArr.length; i++) {
          if (v <= binsArr[i]) { freqs[i]++; placed = true; break; }
        }
        if (!placed) freqs[binsArr.length]++;
      }
      return freqs[0]; // Return first bin count (simplified for single-cell output)
    }

    // ─── Additional Math Functions ───────────────────────
    case "MDETERM": {
      // Matrix determinant — LU decomposition (full NxN)
      if (args[0].type !== "range") return "#VALUE!";
      const mVals = rangeValues(args[0].start, args[0].end, getCell).map(toNumber);
      const n = Math.abs(args[0].end.row - args[0].start.row) + 1;
      const cols = Math.abs(args[0].end.col - args[0].start.col) + 1;
      if (n !== cols) return "#VALUE!";
      if (n === 1) return mVals[0];
      // Build mutable matrix copy
      const A: number[][] = [];
      for (let r = 0; r < n; r++) {
        A.push(mVals.slice(r * n, (r + 1) * n));
      }
      // LU decomposition with partial pivoting (Doolittle method)
      let det = 1;
      for (let k = 0; k < n; k++) {
        // Find pivot
        let maxVal = Math.abs(A[k][k]), maxRow = k;
        for (let i = k + 1; i < n; i++) {
          if (Math.abs(A[i][k]) > maxVal) { maxVal = Math.abs(A[i][k]); maxRow = i; }
        }
        if (maxVal < 1e-15) return 0; // Singular
        if (maxRow !== k) {
          [A[k], A[maxRow]] = [A[maxRow], A[k]];
          det *= -1; // Row swap flips sign
        }
        det *= A[k][k];
        for (let i = k + 1; i < n; i++) {
          const factor = A[i][k] / A[k][k];
          for (let j = k; j < n; j++) {
            A[i][j] -= factor * A[k][j];
          }
        }
      }
      return det;
    }
    case "MMULT": {
      // Matrix multiplication — returns first element (scalar context); array context handled in evalArrayBuiltin
      if (args[0].type !== "range" || args[1].type !== "range") return "#VALUE!";
      const m1 = rangeValues(args[0].start, args[0].end, getCell).map(toNumber);
      const m2 = rangeValues(args[1].start, args[1].end, getCell).map(toNumber);
      const r1 = Math.abs(args[0].end.row - args[0].start.row) + 1;
      const c1 = Math.abs(args[0].end.col - args[0].start.col) + 1;
      const r2 = Math.abs(args[1].end.row - args[1].start.row) + 1;
      const c2 = Math.abs(args[1].end.col - args[1].start.col) + 1;
      void r1; void r2; // dimensions used in array context
      if (c1 !== r2) return "#VALUE!"; // dimension mismatch
      let sum = 0;
      for (let k = 0; k < c1; k++) sum += m1[k] * m2[k * c2];
      return sum;
    }
    case "SUMX2MY2": {
      if (args[0].type !== "range" || args[1].type !== "range") return "#VALUE!";
      const x2 = rangeValues(args[0].start, args[0].end, getCell).map(toNumber);
      const y2 = rangeValues(args[1].start, args[1].end, getCell).map(toNumber);
      const len = Math.min(x2.length, y2.length);
      let s = 0;
      for (let i = 0; i < len; i++) s += x2[i] * x2[i] - y2[i] * y2[i];
      return s;
    }
    case "SUMX2PY2": {
      if (args[0].type !== "range" || args[1].type !== "range") return "#VALUE!";
      const xp = rangeValues(args[0].start, args[0].end, getCell).map(toNumber);
      const yp = rangeValues(args[1].start, args[1].end, getCell).map(toNumber);
      const lenp = Math.min(xp.length, yp.length);
      let sp = 0;
      for (let i = 0; i < lenp; i++) sp += xp[i] * xp[i] + yp[i] * yp[i];
      return sp;
    }
    case "SUMXMY2": {
      if (args[0].type !== "range" || args[1].type !== "range") return "#VALUE!";
      const xm = rangeValues(args[0].start, args[0].end, getCell).map(toNumber);
      const ym = rangeValues(args[1].start, args[1].end, getCell).map(toNumber);
      const lenm = Math.min(xm.length, ym.length);
      let sm = 0;
      for (let i = 0; i < lenm; i++) sm += (xm[i] - ym[i]) * (xm[i] - ym[i]);
      return sm;
    }
    case "FACTDOUBLE": {
      const fdn = Math.floor(toNumber(evalNode(args[0])));
      if (fdn < -1) return "#NUM!";
      if (fdn <= 0) return 1;
      let result = 1;
      for (let i = fdn; i > 0; i -= 2) result *= i;
      return result;
    }
    case "BASE": {
      const baseVal = Math.floor(toNumber(evalNode(args[0])));
      const baseRadix = Math.floor(toNumber(evalNode(args[1])));
      if (baseRadix < 2 || baseRadix > 36 || baseVal < 0) return "#NUM!";
      const minLen = args.length > 2 ? Math.floor(toNumber(evalNode(args[2]))) : 0;
      const baseStr = baseVal.toString(baseRadix).toUpperCase();
      return baseStr.padStart(minLen, "0");
    }
    case "DECIMAL": {
      const decStr = toString(evalNode(args[0]));
      const decRadix = Math.floor(toNumber(evalNode(args[1])));
      if (decRadix < 2 || decRadix > 36) return "#NUM!";
      const decResult = parseInt(decStr, decRadix);
      return isNaN(decResult) ? "#NUM!" : decResult;
    }

    // ============ DATABASE FUNCTIONS ============
    case "DSUM":
    case "DCOUNT":
    case "DCOUNTA":
    case "DAVERAGE":
    case "DMAX":
    case "DMIN":
    case "DGET":
    case "DPRODUCT":
    case "DSTDEV":
    case "DSTDEVP":
    case "DVAR":
    case "DVARP": {
      // Database functions: DSUM(database, field, criteria)
      // database = range, field = column name or number, criteria = range
      if (args.length < 3) return "#VALUE!";
      // Get database range values as 2D grid
      const dbRange = args[0];
      if (dbRange.type !== "range") return "#VALUE!";
      const dbRows: CellValue[][] = [];
      for (let r = dbRange.start.row; r <= dbRange.end.row; r++) {
        const row: CellValue[] = [];
        for (let c = dbRange.start.col; c <= dbRange.end.col; c++) {
          row.push(getCell(r, c));
        }
        dbRows.push(row);
      }
      if (dbRows.length < 2) return "#VALUE!";
      const headers = dbRows[0].map(v => String(v ?? "").toLowerCase());
      // Determine field index
      const fieldArg = evalNode(args[1]);
      let fieldIdx: number;
      if (typeof fieldArg === "number") {
        fieldIdx = fieldArg - 1;
      } else {
        fieldIdx = headers.indexOf(String(fieldArg).toLowerCase());
      }
      if (fieldIdx < 0 || fieldIdx >= headers.length) return "#VALUE!";
      // Get criteria range
      const critRange = args[2];
      if (critRange.type !== "range") return "#VALUE!";
      const critRows: CellValue[][] = [];
      for (let r = critRange.start.row; r <= critRange.end.row; r++) {
        const row: CellValue[] = [];
        for (let c = critRange.start.col; c <= critRange.end.col; c++) {
          row.push(getCell(r, c));
        }
        critRows.push(row);
      }
      if (critRows.length < 2) return "#VALUE!";
      const critHeaders = critRows[0].map(v => String(v ?? "").toLowerCase());
      // Filter data rows by criteria
      const dataRows = dbRows.slice(1);
      const matchingValues: number[] = [];
      const matchingRaw: CellValue[] = [];
      for (const dRow of dataRows) {
        let rowMatches = false;
        // Each criteria row is OR'd; within a row, columns are AND'd
        for (let cr = 1; cr < critRows.length; cr++) {
          let allMatch = true;
          for (let cc = 0; cc < critHeaders.length; cc++) {
            const crit = critRows[cr][cc];
            if (crit === null || crit === undefined || crit === "") continue;
            const colIdx = headers.indexOf(critHeaders[cc]);
            if (colIdx < 0) continue;
            const cellVal = dRow[colIdx];
            const critStr = String(crit);
            // Handle comparison operators
            if (critStr.startsWith(">=")) { if (!(toNumber(cellVal) >= toNumber(critStr.slice(2)))) allMatch = false; }
            else if (critStr.startsWith("<=")) { if (!(toNumber(cellVal) <= toNumber(critStr.slice(2)))) allMatch = false; }
            else if (critStr.startsWith("<>") || critStr.startsWith("!=")) { if (String(cellVal) === critStr.slice(2)) allMatch = false; }
            else if (critStr.startsWith(">")) { if (!(toNumber(cellVal) > toNumber(critStr.slice(1)))) allMatch = false; }
            else if (critStr.startsWith("<")) { if (!(toNumber(cellVal) < toNumber(critStr.slice(1)))) allMatch = false; }
            else if (critStr.startsWith("=")) { if (String(cellVal).toLowerCase() !== critStr.slice(1).toLowerCase()) allMatch = false; }
            else { if (String(cellVal).toLowerCase() !== critStr.toLowerCase()) allMatch = false; }
          }
          if (allMatch) { rowMatches = true; break; }
        }
        if (rowMatches) {
          const fieldValue = dRow[fieldIdx];
          if (typeof fieldValue === "number") matchingValues.push(fieldValue);
          matchingRaw.push(dRow[fieldIdx]);
        }
      }
      switch (name) {
        case "DSUM": return matchingValues.reduce((a, b) => a + b, 0);
        case "DCOUNT": return matchingValues.filter(v => !isNaN(v)).length;
        case "DCOUNTA": return matchingRaw.filter(v => v !== null && v !== undefined && v !== "").length;
        case "DAVERAGE": return matchingValues.length > 0 ? matchingValues.reduce((a, b) => a + b, 0) / matchingValues.length : "#DIV/0!";
        case "DMAX": return matchingValues.length > 0 ? Math.max(...matchingValues) : 0;
        case "DMIN": return matchingValues.length > 0 ? Math.min(...matchingValues) : 0;
        case "DGET": return matchingRaw.length === 1 ? (matchingRaw[0] ?? 0) : matchingRaw.length === 0 ? "#VALUE!" : "#NUM!";
        case "DPRODUCT": return matchingValues.reduce((a, b) => a * b, 1);
        case "DSTDEV": {
          if (matchingValues.length < 2) return "#DIV/0!";
          const mean = matchingValues.reduce((a, b) => a + b, 0) / matchingValues.length;
          return Math.sqrt(matchingValues.reduce((s, v) => s + (v - mean) ** 2, 0) / (matchingValues.length - 1));
        }
        case "DSTDEVP": {
          if (matchingValues.length === 0) return "#DIV/0!";
          const meanP = matchingValues.reduce((a, b) => a + b, 0) / matchingValues.length;
          return Math.sqrt(matchingValues.reduce((s, v) => s + (v - meanP) ** 2, 0) / matchingValues.length);
        }
        case "DVAR": {
          if (matchingValues.length < 2) return "#DIV/0!";
          const meanV = matchingValues.reduce((a, b) => a + b, 0) / matchingValues.length;
          return matchingValues.reduce((s, v) => s + (v - meanV) ** 2, 0) / (matchingValues.length - 1);
        }
        case "DVARP": {
          if (matchingValues.length === 0) return "#DIV/0!";
          const meanVP = matchingValues.reduce((a, b) => a + b, 0) / matchingValues.length;
          return matchingValues.reduce((s, v) => s + (v - meanVP) ** 2, 0) / matchingValues.length;
        }
        default: return "#VALUE!";
      }
    }

    // ============ ADDITIONAL INFO FUNCTIONS ============
    case "CELL": {
      // CELL(info_type, reference) - simplified subset
      const infoType = toString(evalNode(args[0])).toLowerCase();
      if (args.length < 2 || args[1].type !== "cell") return "#VALUE!";
      const cellVal = getCell(args[1].row, args[1].col);
      switch (infoType) {
        case "type": return typeof cellVal === "number" ? "v" : typeof cellVal === "string" ? (cellVal === "" ? "b" : "l") : "b";
        case "contents": return cellVal ?? "";
        case "col": return args[1].col + 1;
        case "row": return args[1].row + 1;
        case "address": return "$" + colToLetter(args[1].col) + "$" + (args[1].row + 1);
        default: return "#VALUE!";
      }
    }

    // SHEET and SHEETS are handled in the primary block above (with resolver)
    // These fallthrough cases are no-ops to avoid duplicate switch warnings:

    case "INFO": {
      const infoTypeStr = toString(evalNode(args[0])).toLowerCase();
      switch (infoTypeStr) {
        case "osversion": return `FluxSheets ${APP_VERSION}`;
        case "system": return "FluxSheets";
        case "release": return APP_VERSION;
        default: return "#VALUE!";
      }
    }

    case "ERROR.TYPE": {
      const errVal = evalNode(args[0]);
      if (typeof errVal !== "string") return "#N/A";
      switch (errVal) {
        case "#NULL!": return 1;
        case "#DIV/0!": return 2;
        case "#VALUE!": return 3;
        case "#REF!": return 4;
        case "#NAME?": return 5;
        case "#NUM!": return 6;
        case "#N/A": return 7;
        default: return "#N/A";
      }
    }

    case "SUMSQ": {
      let sumSq = 0;
      for (const a of args) {
        if (a.type === "range") {
          rangeValues(a.start, a.end, getCell).forEach(v => { const n = toNumber(v); sumSq += n * n; });
        } else { const n = toNumber(evalNode(a)); sumSq += n * n; }
      }
      return sumSq;
    }

    case "SQRTPI": {
      return Math.sqrt(toNumber(evalNode(args[0])) * Math.PI);
    }

    // ─── Additional commonly-used functions ────────────

    case "ADDRESS": {
      const row = Math.floor(toNumber(evalNode(args[0])));
      const col = Math.floor(toNumber(evalNode(args[1])));
      const absType = args.length > 2 ? Math.floor(toNumber(evalNode(args[2]))) : 1;
      const a1 = args.length > 3 ? toNumber(evalNode(args[3])) !== 0 : true;
      if (row < 1 || col < 1) return "#VALUE!";
      const colStr = colToLetterFormula(col);
      if (a1) {
        switch (absType) {
          case 1: return `$${colStr}$${row}`;
          case 2: return `${colStr}$${row}`;
          case 3: return `$${colStr}${row}`;
          case 4: return `${colStr}${row}`;
          default: return `$${colStr}$${row}`;
        }
      }
      return `R${row}C${col}`;
    }

    case "ACOT": {
      const v = toNumber(evalNode(args[0]));
      return Math.atan(1 / v);
    }
    case "ACOTH": {
      const v = toNumber(evalNode(args[0]));
      if (Math.abs(v) <= 1) return "#NUM!";
      return 0.5 * Math.log((v + 1) / (v - 1));
    }
    case "COTH": {
      const v = toNumber(evalNode(args[0]));
      if (v === 0) return "#DIV/0!";
      return (Math.exp(v) + Math.exp(-v)) / (Math.exp(v) - Math.exp(-v));
    }
    case "CSCH": {
      const v = toNumber(evalNode(args[0]));
      if (v === 0) return "#DIV/0!";
      return 2 / (Math.exp(v) - Math.exp(-v));
    }

    case "DAYS": {
      const endDate = dateSerialArg(evalNode(args[0]));
      const startDate = dateSerialArg(evalNode(args[1]));
      if (endDate === "#VALUE!" || startDate === "#VALUE!") return "#VALUE!";
      if (!partsFromSerial(endDate) || !partsFromSerial(startDate)) return "#NUM!";
      return Math.floor(endDate) - Math.floor(startDate);
    }
    case "DAYS360": {
      const sdSerial = dateSerialArg(evalNode(args[0]));
      const edSerial = dateSerialArg(evalNode(args[1]));
      if (sdSerial === "#VALUE!" || edSerial === "#VALUE!") return "#VALUE!";
      const sd = partsFromSerial(Math.floor(sdSerial)), ed = partsFromSerial(Math.floor(edSerial));
      if (!sd || !ed) return "#NUM!";
      let d1 = sd.day, m1 = sd.month, y1 = sd.year;
      let d2 = ed.day, m2 = ed.month, y2 = ed.year;
      if (d1 === 31) d1 = 30;
      if (d2 === 31 && d1 >= 30) d2 = 30;
      return (y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1);
    }

    case "BITAND":
    case "BITOR":
    case "BITXOR":
    case "BITLSHIFT":
    case "BITRSHIFT": {
      const BIT_MAX = 281474976710655;
      const av = evalNode(args[0]);
      const bv = evalNode(args[1]);
      if (typeof av === "string" && av.startsWith("#")) return av;
      if (typeof bv === "string" && bv.startsWith("#")) return bv;
      const a = toNumber(av);
      const b = toNumber(bv);
      if (!Number.isInteger(a) || a < 0 || a > BIT_MAX) return "#NUM!";
      if (name === "BITLSHIFT" || name === "BITRSHIFT") {
        if (!Number.isInteger(b) || Math.abs(b) > 53) return "#NUM!";
        const left = name === "BITLSHIFT" ? b >= 0 : b < 0;
        const n = BigInt(Math.abs(b));
        const r = left ? BigInt(a) << n : BigInt(a) >> n;
        return r > BigInt(BIT_MAX) ? "#NUM!" : Number(r);
      }
      if (!Number.isInteger(b) || b < 0 || b > BIT_MAX) return "#NUM!";
      const x = BigInt(a), y = BigInt(b);
      return Number(name === "BITAND" ? x & y : name === "BITOR" ? x | y : x ^ y);
    }

    case "CEILING.MATH": {
      const num = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      const mode = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      if (sig === 0) return 0;
      if (mode !== 0 && num < 0) return -Math.ceil(Math.abs(num) / Math.abs(sig)) * Math.abs(sig);
      return Math.ceil(num / sig) * sig;
    }
    case "CEILING.PRECISE": {
      const num = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? Math.abs(toNumber(evalNode(args[1]))) : 1;
      if (sig === 0) return 0;
      return Math.ceil(num / sig) * sig;
    }
    case "FLOOR.MATH": {
      const num = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? toNumber(evalNode(args[1])) : 1;
      const mode = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      if (sig === 0) return 0;
      if (mode !== 0 && num < 0) return -Math.floor(Math.abs(num) / Math.abs(sig)) * Math.abs(sig);
      return Math.floor(num / sig) * sig;
    }
    case "FLOOR.PRECISE": {
      const num = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? Math.abs(toNumber(evalNode(args[1]))) : 1;
      if (sig === 0) return 0;
      return Math.floor(num / sig) * sig;
    }

    case "FORMULATEXT": {
      const ref = args[0];
      if (!ref || ref.type !== "cell" || !getCell.getFormula) return "#N/A";
      return getCell.getFormula(ref.row, ref.col, ref.sheetName) ?? "#N/A";
    }
    case "GAMMA": {
      const x = toNumber(evalNode(args[0]));
      if (x <= 0 && Number.isInteger(x)) return "#NUM!";
      // Stirling's approximation for gamma function
      return gammaFn(x);
    }
    case "GAMMALN":
    case "GAMMALN.PRECISE": {
      const x = toNumber(evalNode(args[0]));
      if (x <= 0) return "#NUM!";
      return lnGamma(x);
    }

    case "GAUSS": {
      const z = toNumber(evalNode(args[0]));
      // Gauss function: probability between 0 and z in standard normal
      return normalCDF(z) - 0.5;
    }

    case "COUNTUNIQUE": {
      const vals = flattenArgs(args, getCell, evalNode);
      const unique = new Set(vals.map(v => String(v)));
      return unique.size;
    }

    case "DIVIDE": {
      const a = toNumber(evalNode(args[0]));
      const b = toNumber(evalNode(args[1]));
      if (b === 0) return "#DIV/0!";
      return a / b;
    }
    case "ADD": {
      return toNumber(evalNode(args[0])) + toNumber(evalNode(args[1]));
    }
    case "EQ": {
      const a = evalNode(args[0]);
      const b = evalNode(args[1]);
      return toString(a).toLowerCase() === toString(b).toLowerCase();
    }

    case "FALSE": return false;

    case "ENCODEURL": {
      return encodeURIComponent(toString(evalNode(args[0])));
    }

    case "ISFORMULA": {
      if (args.length > 0 && _formulaChecker) {
        const arg = args[0];
        if (arg.type === "cell") return _formulaChecker(arg.row, arg.col, arg.sheetName);
        if (arg.type === "range") return _formulaChecker(arg.start.row, arg.start.col);
      }
      return false;
    }

    case "MUNIT": {
      const dim = Math.floor(toNumber(evalNode(args[0])));
      if (dim < 1) return "#VALUE!";
      // Return identity matrix as a flattened value (first cell)
      return 1;
    }

    case "UNIQUE": {
      const vals = flattenArgs(args, getCell, evalNode);
      const seen = new Set<string>();
      const result: CellValue[] = [];
      for (const v of vals) {
        const key = String(v);
        if (!seen.has(key)) {
          seen.add(key);
          result.push(v);
        }
      }
      return result.length > 0 ? result[0] : "";
    }

    case "SEQUENCE": {
      // SEQUENCE(rows, cols, start, step) — evaluate all args for side effects, return start
      void Math.floor(toNumber(evalNode(args[0])));
      if (args.length > 1) void Math.floor(toNumber(evalNode(args[1])));
      const start = args.length > 2 ? toNumber(evalNode(args[2])) : 1;
      if (args.length > 3) void toNumber(evalNode(args[3]));
      // Return first value (spill handled elsewhere)
      return start;
    }

    case "SORT": {
      const vals = flattenArgs(args, getCell, evalNode);
      const sorted = [...vals].sort((a, b) => toNumber(a) - toNumber(b));
      return sorted.length > 0 ? sorted[0] : "";
    }

    case "SORTBY": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }

    case "LET": {
      // LET(name1, value1, name2, value2, ..., expression)
      // Creates named variables within formula scope
      if (args.length < 3 || args.length % 2 === 0) return "#VALUE!";

      // Build scope: evaluate value expressions (with earlier bindings visible) and bind to names.
      const scope = new Map<string, ASTNode | (() => CellValue)>();
      for (let i = 0; i < args.length - 1; i += 2) {
        const nameNode = args[i];
        const varName = nameNode.type === "namedRange" ? nameNode.name : null;
        if (!varName) return "#NAME?";
        bindLetLazy(scope, varName.toUpperCase(), args[i + 1], getCell, evalNode);
      }
      // Evaluate final expression with scope (arithmetic over bound names included).
      return evalNodeWithScope(args[args.length - 1], scope, getCell, evalNode);
    }

    case "LAMBDA": {
      // LAMBDA(param1, param2, ..., body) — returns a placeholder
      // LAMBDAs are typically used inside MAP/REDUCE/BYROW/BYCOL
      // Standalone LAMBDA returns #CALC! since it needs to be called
      if (args.length < 1) return "#VALUE!";
      return "#CALC!";
    }

    case "MAP": {
      // MAP(array, lambda) — apply lambda element-wise; in scalar context return first mapped value
      const vals = flattenArgs([args[0]], getCell, evalNode);
      if (vals.length === 0) return "";
      const lambdaNode = args.length > 1 ? args[args.length - 1] : null;
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return "#CALC!";
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const paramNames = lambdaParams.map((param, index) => (param.type === "namedRange" ? param.name.toUpperCase() : `X${index + 1}`));
      const firsts = args.slice(0, -1).map((a) => flattenArgs([a], getCell, evalNode)[0] ?? null);
      // Apply lambda to the first value of each array (scalar context returns the first result)
      const scopedEval = (n: ASTNode): CellValue => {
        if (n.type === "namedRange") {
          const index = paramNames.indexOf(n.name.toUpperCase());
          if (index >= 0) return firsts[index];
        }
        if (n.type === "binop") {
          const l = scopedEval(n.left); const r = scopedEval(n.right);
          switch (n.op) {
            case "+": return toNumber(l) + toNumber(r);
            case "-": return toNumber(l) - toNumber(r);
            case "*": return toNumber(l) * toNumber(r);
            case "/": { const d = toNumber(r); return d === 0 ? "#DIV/0!" : toNumber(l) / d; }
            default: return evaluate(n, getCell);
          }
        }
        if (n.type === "unary" && n.op === "-") return -toNumber(scopedEval(n.operand));
        if (n.type === "paren") return scopedEval(n.expr);
        if (n.type === "function") return evalBuiltin(n.name, n.args, getCell, scopedEval);
        return evalNode(n);
      };
      return scopedEval(lambdaBody);
    }

    case "REDUCE": {
      // REDUCE(initial, array, lambda) — accumulate over array; return final value
      const initial = evalNode(args[0]);
      const vals = args.length > 1 ? flattenArgs([args[1]], getCell, evalNode) : [];
      if (vals.length === 0) return initial;
      const lambdaNode = args.length > 2 ? args[2] : null;
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return initial;
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const accName = lambdaParams[0]?.type === "namedRange" ? lambdaParams[0].name.toUpperCase() : "ACC";
      const valName = lambdaParams[1]?.type === "namedRange" ? lambdaParams[1].name.toUpperCase() : "VAL";
      let accumulator: CellValue = initial;
      for (const cellVal of vals) {
        const scopedEval = (n: ASTNode): CellValue => {
          if (n.type === "namedRange") {
            if (n.name.toUpperCase() === accName) return accumulator;
            if (n.name.toUpperCase() === valName) return cellVal;
          }
          if (n.type === "binop") {
            const l = scopedEval(n.left); const r = scopedEval(n.right);
            switch (n.op) {
              case "+": return toNumber(l) + toNumber(r);
              case "-": return toNumber(l) - toNumber(r);
              case "*": return toNumber(l) * toNumber(r);
              case "/": { const d = toNumber(r); return d === 0 ? "#DIV/0!" : toNumber(l) / d; }
              default: return evaluate(n, getCell);
            }
          }
          if (n.type === "unary" && n.op === "-") return -toNumber(scopedEval(n.operand));
          if (n.type === "paren") return scopedEval(n.expr);
          if (n.type === "function") return evalBuiltin(n.name, n.args, getCell, scopedEval);
          return evalNode(n);
        };
        accumulator = scopedEval(lambdaBody);
      }
      return accumulator;
    }

    case "HSTACK": {
      // HSTACK in scalar context: return first value (arrays handled by evalArrayBuiltin)
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }
    case "VSTACK": {
      const vals = flattenArgs(args, getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }

    case "TOCOL": {
      // In scalar context, return first non-blank if ignoring blanks/errors requested
      const vals = flattenArgs([args[0]], getCell, evalNode);
      const ignore = args.length > 1 ? Math.floor(toNumber(evalNode(args[1]))) : 0;
      const filtered = vals.filter(v => {
        if (ignore === 1 || ignore === 3) { if (v === null || v === "") return false; }
        if (ignore === 2 || ignore === 3) { if (typeof v === "string" && v.startsWith("#")) return false; }
        return true;
      });
      return filtered.length > 0 ? filtered[0] : "";
    }
    case "TOROW": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      const ignore = args.length > 1 ? Math.floor(toNumber(evalNode(args[1]))) : 0;
      const filtered = vals.filter(v => {
        if (ignore === 1 || ignore === 3) { if (v === null || v === "") return false; }
        if (ignore === 2 || ignore === 3) { if (typeof v === "string" && v.startsWith("#")) return false; }
        return true;
      });
      return filtered.length > 0 ? filtered[0] : "";
    }

    case "TAKE": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      const n = args.length > 1 ? Math.floor(toNumber(evalNode(args[1]))) : 1;
      if (n > 0 && vals.length > 0) return vals[0];
      if (n < 0 && vals.length > 0) return vals[vals.length + n] ?? vals[0];
      return "#VALUE!";
    }

    case "DROP": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      const n = args.length > 1 ? Math.floor(toNumber(evalNode(args[1]))) : 1;
      if (n >= 0 && n < vals.length) return vals[n];
      return "#VALUE!";
    }

    case "WRAPCOLS": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }
    case "WRAPROWS": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }

    case "CHOOSECOLS": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }
    case "CHOOSEROWS": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }

    case "EXPAND": {
      const vals = flattenArgs([args[0]], getCell, evalNode);
      return vals.length > 0 ? vals[0] : "";
    }

    // ============ 50 NEW FORMULAS ============

    // ─── Date/Time: YEARFRAC ─────────────────────────────
    case "YEARFRAC": {
      const startSerial = dateSerialArg(evalNode(args[0]));
      const endSerial = dateSerialArg(evalNode(args[1]));
      const basis = args.length > 2 ? Math.floor(toNumber(evalNode(args[2]))) : 0;
      if (startSerial === "#VALUE!" || endSerial === "#VALUE!") return "#VALUE!";
      const sd = partsFromSerial(Math.floor(startSerial)), ed = partsFromSerial(Math.floor(endSerial));
      if (!sd || !ed) return "#NUM!";
      const actualDays = Math.abs(Math.floor(endSerial) - Math.floor(startSerial));
      switch (basis) {
        case 0: {
          let d1 = sd.day, d2 = ed.day;
          if (d1 === 31) d1 = 30;
          if (d2 === 31 && d1 >= 30) d2 = 30;
          return ((ed.year - sd.year) * 360 + (ed.month - sd.month) * 30 + d2 - d1) / 360;
        }
        case 1: {
          if (sd.year === ed.year) {
            const yearStart = serialFromParts(sd.year, 1, 1)!;
            const yearEnd = serialFromParts(sd.year + 1, 1, 1) ?? MAX_SERIAL + 1;
            return actualDays / (yearEnd - yearStart);
          }
          let years = 0;
          for (let y = sd.year; y <= ed.year; y++) {
            const a = y === sd.year ? Math.floor(startSerial) : serialFromParts(y, 1, 1)!;
            const b = y === ed.year ? Math.floor(endSerial) : serialFromParts(y + 1, 1, 1)!;
            const length = (serialFromParts(y + 1, 1, 1) ?? MAX_SERIAL + 1) - serialFromParts(y, 1, 1)!;
            years += (b - a) / length;
          }
          return years;
        }
        case 2: return actualDays / 360;
        case 3: return actualDays / 365;
        case 4: {
          const d1 = Math.min(sd.day, 30), d2 = Math.min(ed.day, 30);
          return ((ed.year - sd.year) * 360 + (ed.month - sd.month) * 30 + d2 - d1) / 360;
        }
        default: return "#NUM!";
      }
    }
    // ─── Date/Time: NETWORKDAYS.INTL ─────────────────────
    // ─── Statistical: NORM.INV / NORMINV ─────────────────
    case "NORM.INV":
    case "NORMINV": {
      // NORM.INV(probability, mean, standard_dev)
      const p = toNumber(evalNode(args[0]));
      const mean = toNumber(evalNode(args[1]));
      const sd = toNumber(evalNode(args[2]));
      if (p <= 0 || p >= 1 || sd <= 0) return "#NUM!";
      // Rational approximation (Abramowitz & Stegun 26.2.23)
      const t = p < 0.5 ? Math.sqrt(-2 * Math.log(p)) : Math.sqrt(-2 * Math.log(1 - p));
      const c0 = 2.515517, c1 = 0.802853, c2 = 0.010328;
      const d1 = 1.432788, d2 = 0.189269, d3 = 0.001308;
      let z = t - (c0 + t * (c1 + t * c2)) / (1 + t * (d1 + t * (d2 + t * d3)));
      if (p < 0.5) z = -z;
      return mean + z * sd;
    }

    // ─── Statistical: NORM.S.INV / NORMSINV ──────────────
    case "NORM.S.INV":
    case "NORMSINV": {
      const p = toNumber(evalNode(args[0]));
      if (p <= 0 || p >= 1) return "#NUM!";
      const t = p < 0.5 ? Math.sqrt(-2 * Math.log(p)) : Math.sqrt(-2 * Math.log(1 - p));
      let z = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
      if (p < 0.5) z = -z;
      return z;
    }

    // ─── Statistical: T.INV ──────────────────────────────
    case "T.INV": {
      // T.INV(probability, degrees_freedom) — left-tail inverse t-distribution
      const p = toNumber(evalNode(args[0]));
      const df = Math.floor(toNumber(evalNode(args[1])));
      if (p <= 0 || p >= 1 || df < 1) return "#NUM!";
      // Approximate via normal for large df, or Hill's algorithm for small
      if (df > 100) {
        const t = p < 0.5 ? Math.sqrt(-2 * Math.log(p)) : Math.sqrt(-2 * Math.log(1 - p));
        let z = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
        if (p < 0.5) z = -z;
        return z;
      }
      // Newton-Raphson refinement starting from normal approx
      const tn = p < 0.5 ? Math.sqrt(-2 * Math.log(p)) : Math.sqrt(-2 * Math.log(1 - p));
      let x = tn - (2.515517 + tn * (0.802853 + tn * 0.010328)) / (1 + tn * (1.432788 + tn * (0.189269 + tn * 0.001308)));
      if (p < 0.5) x = -x;
      // Scale approximation for t-distribution
      const g1 = (x * x * x + x) / (4 * df);
      const g2 = (5 * x * x * x * x * x + 16 * x * x * x + 3 * x) / (96 * df * df);
      return x + g1 + g2;
    }

    // ─── Statistical: CHISQ.INV ──────────────────────────
    case "CHISQ.INV": {
      // CHISQ.INV(probability, degrees_freedom) — Wilson-Hilferty approximation
      const p = toNumber(evalNode(args[0]));
      const df = Math.floor(toNumber(evalNode(args[1])));
      if (p < 0 || p >= 1 || df < 1) return "#NUM!";
      if (p === 0) return 0;
      // Approx inverse normal
      const tp = p < 0.5 ? Math.sqrt(-2 * Math.log(p)) : Math.sqrt(-2 * Math.log(1 - p));
      let zp = tp - (2.515517 + tp * (0.802853 + tp * 0.010328)) / (1 + tp * (1.432788 + tp * (0.189269 + tp * 0.001308)));
      if (p < 0.5) zp = -zp;
      // Wilson-Hilferty
      const term = 1 - 2 / (9 * df) + zp * Math.sqrt(2 / (9 * df));
      return df * term * term * term;
    }

    // ─── Statistical: F.DIST ─────────────────────────────
    case "F.DIST": {
      // F.DIST(x, deg_freedom1, deg_freedom2, cumulative)
      const x = toNumber(evalNode(args[0]));
      const d1 = Math.floor(toNumber(evalNode(args[1])));
      const d2 = Math.floor(toNumber(evalNode(args[2])));
      const cum = args.length > 3 ? !!evalNode(args[3]) : true;
      if (x < 0 || d1 < 1 || d2 < 1) return "#NUM!";
      if (!cum) {
        // PDF: f(x) = sqrt( (d1*x)^d1 * d2^d2 / (d1*x+d2)^(d1+d2) ) / (x * B(d1/2, d2/2))
        const lnPdf = (d1/2) * Math.log(d1) + (d2/2) * Math.log(d2)
          + (d1/2 - 1) * Math.log(x) - ((d1 + d2) / 2) * Math.log(d1 * x + d2)
          - lnGamma(d1/2) - lnGamma(d2/2) + lnGamma((d1 + d2) / 2);
        return Math.exp(lnPdf);
      }
      // CDF via regularized incomplete beta
      const z = d1 * x / (d1 * x + d2);
      const a = d1 / 2, b = d2 / 2;
      // Series expansion for regularized incomplete beta I_z(a,b)
      let sum = 0, term = 1;
      const prefix = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(z) + b * Math.log(1 - z)) / a;
      sum = 1;
      for (let n = 0; n < 200; n++) {
        term *= (n + 1 - b) * z / (n + 1);
        sum += term / (a + n + 1);
        if (Math.abs(term / (a + n + 1)) < 1e-14) break;
      }
      return Math.min(1, Math.max(0, prefix * sum));
    }

    // ─── Statistical: EXPON.DIST / EXPONDIST ─────────────
    case "EXPON.DIST":
    case "EXPONDIST": {
      const x = toNumber(evalNode(args[0]));
      const lambda = toNumber(evalNode(args[1]));
      const cum = args.length > 2 ? !!evalNode(args[2]) : true;
      if (x < 0 || lambda <= 0) return "#NUM!";
      return cum ? 1 - Math.exp(-lambda * x) : lambda * Math.exp(-lambda * x);
    }

    // ─── Statistical: WEIBULL.DIST / WEIBULL ─────────────
    case "WEIBULL.DIST":
    case "WEIBULL": {
      const x = toNumber(evalNode(args[0]));
      const alpha = toNumber(evalNode(args[1])); // shape
      const beta = toNumber(evalNode(args[2]));  // scale
      const cum = args.length > 3 ? !!evalNode(args[3]) : true;
      if (x < 0 || alpha <= 0 || beta <= 0) return "#NUM!";
      if (cum) return 1 - Math.exp(-Math.pow(x / beta, alpha));
      return (alpha / beta) * Math.pow(x / beta, alpha - 1) * Math.exp(-Math.pow(x / beta, alpha));
    }

    // ─── Statistical: LOGNORM.DIST / LOGNORMDIST ─────────
    case "LOGNORM.DIST":
    case "LOGNORMDIST": {
      const x = toNumber(evalNode(args[0]));
      const mean = toNumber(evalNode(args[1]));
      const sd = toNumber(evalNode(args[2]));
      const cum = args.length > 3 ? !!evalNode(args[3]) : true;
      if (x <= 0 || sd <= 0) return "#NUM!";
      if (cum) return 0.5 * (1 + erf((Math.log(x) - mean) / (sd * Math.sqrt(2))));
      return (1 / (x * sd * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((Math.log(x) - mean) / sd, 2));
    }

    // ─── Statistical: BETA.DIST / BETADIST ───────────────
    case "BETA.DIST":
    case "BETADIST": {
      // BETA.DIST(x, alpha, beta, cumulative, [A], [B])
      const x = toNumber(evalNode(args[0]));
      const alpha = toNumber(evalNode(args[1]));
      const beta = toNumber(evalNode(args[2]));
      const cum = args.length > 3 ? !!evalNode(args[3]) : true;
      const A = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      const B = args.length > 5 ? toNumber(evalNode(args[5])) : 1;
      if (alpha <= 0 || beta <= 0 || x < A || x > B) return "#NUM!";
      const z = (x - A) / (B - A);
      if (cum && z === 0) return 0;
      if (cum && z === 1) return 1;
      if (!cum) {
        // PDF
        const lnPdf = (alpha - 1) * Math.log(z) + (beta - 1) * Math.log(1 - z)
          + lnGamma(alpha + beta) - lnGamma(alpha) - lnGamma(beta) - Math.log(B - A);
        return Math.exp(lnPdf);
      }
      // CDF: regularized incomplete beta I_z(alpha, beta)
      let sum = 0, term = 1;
      const prefix = Math.exp(lnGamma(alpha + beta) - lnGamma(alpha) - lnGamma(beta) + alpha * Math.log(z) + beta * Math.log(1 - z)) / alpha;
      sum = 1;
      for (let n = 0; n < 200; n++) {
        term *= (n + 1 - beta) * z / (n + 1);
        sum += term / (alpha + n + 1);
        if (Math.abs(term / (alpha + n + 1)) < 1e-14) break;
      }
      return Math.min(1, Math.max(0, prefix * sum));
    }

    // ─── Statistical: GAMMA.DIST / GAMMADIST ─────────────
    case "GAMMA.DIST":
    case "GAMMADIST": {
      const x = toNumber(evalNode(args[0]));
      const alpha = toNumber(evalNode(args[1]));
      const beta = toNumber(evalNode(args[2]));
      const cum = args.length > 3 ? !!evalNode(args[3]) : true;
      if (x < 0 || alpha <= 0 || beta <= 0) return "#NUM!";
      if (cum && x === 0) return 0;
      if (!cum) {
        // PDF
        return Math.exp((alpha - 1) * Math.log(x) - x / beta - alpha * Math.log(beta) - lnGamma(alpha));
      }
      // CDF: regularized lower incomplete gamma P(alpha, x/beta)
      const z = x / beta;
      let sum = 0, term = 1 / alpha;
      sum = term;
      for (let n = 1; n < 200; n++) {
        term *= z / (alpha + n);
        sum += term;
        if (Math.abs(term) < 1e-14 * Math.abs(sum)) break;
      }
      return Math.min(1, Math.max(0, Math.exp(-z + alpha * Math.log(z) - lnGamma(alpha)) * sum));
    }

    // ─── Statistical: HYPGEOM.DIST / HYPGEOMDIST ─────────
    case "HYPGEOM.DIST":
    case "HYPGEOMDIST": {
      // HYPGEOM.DIST(sample_s, number_sample, population_s, number_pop, cumulative)
      const sampleS = Math.floor(toNumber(evalNode(args[0])));
      const numSample = Math.floor(toNumber(evalNode(args[1])));
      const popS = Math.floor(toNumber(evalNode(args[2])));
      const numPop = Math.floor(toNumber(evalNode(args[3])));
      const cum = args.length > 4 ? !!evalNode(args[4]) : false;
      if (sampleS < 0 || numSample < 0 || popS < 0 || numPop < 0 ||
          numSample > numPop || popS > numPop || sampleS > Math.min(numSample, popS)) return "#NUM!";
      const lnCombin = (n: number, k: number) => lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);
      const pmf = (k: number) => Math.exp(lnCombin(popS, k) + lnCombin(numPop - popS, numSample - k) - lnCombin(numPop, numSample));
      if (!cum) return pmf(sampleS);
      let sum = 0;
      for (let k = 0; k <= sampleS; k++) sum += pmf(k);
      return Math.min(1, sum);
    }

    // ─── Statistical: NEGBINOM.DIST / NEGBINOMDIST ───────
    case "NEGBINOM.DIST":
    case "NEGBINOMDIST": {
      // NEGBINOM.DIST(number_f, number_s, probability_s, cumulative)
      const numF = Math.floor(toNumber(evalNode(args[0])));
      const numS = Math.floor(toNumber(evalNode(args[1])));
      const probS = toNumber(evalNode(args[2]));
      const cum = args.length > 3 ? !!evalNode(args[3]) : false;
      if (numF < 0 || numS < 1 || probS <= 0 || probS >= 1) return "#NUM!";
      const lnCombin = (n: number, k: number) => lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);
      const pmf = (f: number) => Math.exp(lnCombin(f + numS - 1, f) + numS * Math.log(probS) + f * Math.log(1 - probS));
      if (!cum) return pmf(numF);
      let sum = 0;
      for (let f = 0; f <= numF; f++) sum += pmf(f);
      return Math.min(1, sum);
    }

    // ─── Statistical: PERCENTILE.INC ─────────────────────
    case "PERCENTILE.INC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const k = toNumber(evalNode(args[1]));
      if (k < 0 || k > 1 || vals.length === 0) return "#NUM!";
      vals.sort((a, b) => a - b);
      const idx = k * (vals.length - 1);
      const lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (idx - lo);
    }

    // ─── Statistical: PERCENTILE.EXC ─────────────────────
    case "PERCENTILE.EXC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const k = toNumber(evalNode(args[1]));
      const n = vals.length;
      if (n === 0 || k <= 1 / (n + 1) || k >= n / (n + 1)) return "#NUM!";
      vals.sort((a, b) => a - b);
      const idx = k * (n + 1) - 1;
      const lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (idx - lo);
    }

    // ─── Statistical: QUARTILE.INC ───────────────────────
    case "QUARTILE.INC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const q = toNumber(evalNode(args[1]));
      if (q < 0 || q > 4 || vals.length === 0) return "#NUM!";
      vals.sort((a, b) => a - b);
      const k = q / 4;
      const idx = k * (vals.length - 1);
      const lo = Math.floor(idx), hi = Math.ceil(idx);
      return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (idx - lo);
    }

    // ─── Statistical: QUARTILE.EXC ───────────────────────
    case "QUARTILE.EXC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const q = toNumber(evalNode(args[1]));
      const n = vals.length;
      if (q < 1 || q > 3 || n < 2) return "#NUM!";
      vals.sort((a, b) => a - b);
      const k = q / 4;
      const idx = k * (n + 1) - 1;
      const lo = Math.max(0, Math.floor(idx)), hi = Math.min(n - 1, Math.ceil(idx));
      return lo === hi ? vals[lo] : vals[lo] + (vals[hi] - vals[lo]) * (idx - lo);
    }

    // ─── Statistical: RANK.AVG ───────────────────────────
    case "RANK.AVG": {
      const val = toNumber(evalNode(args[0]));
      const rangeArg = resolveArg(args[1]);
      if (rangeArg.type !== "range") return "#VALUE!";
      const nums = rangeValues(rangeArg.start, rangeArg.end, getCell).filter(v => typeof v === "number").map(v => v as number);
      const order = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const sorted = [...nums].sort((a, b) => order ? a - b : b - a);
      const firstIdx = sorted.indexOf(val);
      if (firstIdx < 0) return "#N/A";
      let count = 0;
      for (const n of sorted) if (n === val) count++;
      return firstIdx + 1 + (count - 1) / 2;
    }

    // ─── Statistical: RANK.EQ ────────────────────────────
    case "RANK.EQ": {
      const val = toNumber(evalNode(args[0]));
      const rangeArg = resolveArg(args[1]);
      if (rangeArg.type !== "range") return "#VALUE!";
      const nums = rangeValues(rangeArg.start, rangeArg.end, getCell).filter(v => typeof v === "number").map(v => v as number);
      const order = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const sorted = [...nums].sort((a, b) => order ? a - b : b - a);
      const idx = sorted.indexOf(val);
      return idx < 0 ? "#N/A" : idx + 1;
    }

    // ─── Statistical: STDEV.S ────────────────────────────
    case "STDEV.S": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length < 2) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / (nums.length - 1));
    }

    // ─── Statistical: STDEV.P ────────────────────────────
    case "STDEV.P": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
    }

    // ─── Statistical: VAR.S ──────────────────────────────
    case "VAR.S": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length < 2) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((s, v) => s + (v - mean) ** 2, 0) / (nums.length - 1);
    }

    // ─── Statistical: VAR.P ──────────────────────────────
    case "VAR.P": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#DIV/0!";
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length;
    }

    // ─── Statistical: COVARIANCE.P ───────────────────────
    case "COVARIANCE.P": {
      const xv = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const yv = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const n = Math.min(xv.length, yv.length);
      if (n === 0) return "#N/A";
      const mx = xv.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yv.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let cov = 0;
      for (let i = 0; i < n; i++) cov += (xv[i] - mx) * (yv[i] - my);
      return cov / n;
    }

    // ─── Statistical: COVARIANCE.S ───────────────────────
    case "COVARIANCE.S": {
      const xv = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const yv = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const n = Math.min(xv.length, yv.length);
      if (n < 2) return "#DIV/0!";
      const mx = xv.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yv.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let cov = 0;
      for (let i = 0; i < n; i++) cov += (xv[i] - mx) * (yv[i] - my);
      return cov / (n - 1);
    }

    // ─── Statistical: STANDARDIZE ────────────────────────
    case "STANDARDIZE": {
      const x = toNumber(evalNode(args[0]));
      const mean = toNumber(evalNode(args[1]));
      const sd = toNumber(evalNode(args[2]));
      if (sd <= 0) return "#NUM!";
      return (x - mean) / sd;
    }

    // ─── Statistical: PHI ────────────────────────────────
    case "PHI": {
      const x = toNumber(evalNode(args[0]));
      return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
    }

    // ─── Statistical: BINOM.INV / CRITBINOM ──────────────
    case "BINOM.INV":
    case "CRITBINOM": {
      // BINOM.INV(trials, probability_s, alpha)
      const trials = Math.floor(toNumber(evalNode(args[0])));
      const pS = toNumber(evalNode(args[1]));
      const alpha = toNumber(evalNode(args[2]));
      if (trials < 0 || pS < 0 || pS > 1 || alpha < 0 || alpha > 1) return "#NUM!";
      // Sum binomial PMFs until cumulative >= alpha
      let cum = 0;
      for (let k = 0; k <= trials; k++) {
        let coeff = 1;
        for (let i = 0; i < k; i++) coeff = coeff * (trials - i) / (i + 1);
        cum += coeff * Math.pow(pS, k) * Math.pow(1 - pS, trials - k);
        if (cum >= alpha) return k;
      }
      return trials;
    }

    // ─── Statistical: PERMUTATIONSA ──────────────────────
    case "PERMUTATIONSA": {
      // Permutations with repetition: n^k
      const n = Math.floor(toNumber(evalNode(args[0])));
      const k = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || k < 0) return "#NUM!";
      return Math.pow(n, k);
    }

    // ─── Statistical: PROB ───────────────────────────────
    case "PROB": {
      // PROB(x_range, prob_range, lower_limit, [upper_limit])
      const xVals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const pVals = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const lower = toNumber(evalNode(args[2]));
      const upper = args.length > 3 ? toNumber(evalNode(args[3])) : lower;
      if (xVals.length !== pVals.length) return "#N/A";
      let result = 0;
      for (let i = 0; i < xVals.length; i++) {
        if (xVals[i] >= lower && xVals[i] <= upper) result += pVals[i];
      }
      return result;
    }

    // ─── Statistical: TREND ──────────────────────────────
    case "TREND": {
      // TREND(known_y, known_x, new_x) — returns first predicted value
      const yVals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const xVals = args.length > 1 && args[1].type === "range"
        ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber)
        : yVals.map((_, i) => i + 1);
      const newX = args.length > 2
        ? (args[2].type === "range" ? rangeValues(args[2].start, args[2].end, getCell).map(toNumber) : [toNumber(evalNode(args[2]))])
        : xVals;
      const n = Math.min(xVals.length, yVals.length);
      if (n < 2) return "#N/A";
      const mx = xVals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yVals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xVals[i] - mx) * (yVals[i] - my); sxx += (xVals[i] - mx) ** 2; }
      if (sxx === 0) return "#DIV/0!";
      const slope = sxy / sxx;
      const intercept = my - slope * mx;
      return intercept + slope * newX[0];
    }

    // ─── Statistical: LINEST ─────────────────────────────
    case "LINEST": {
      // LINEST(known_y, known_x) — returns slope (first element)
      const yVals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const xVals = args.length > 1 && args[1].type === "range"
        ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber)
        : yVals.map((_, i) => i + 1);
      const n = Math.min(xVals.length, yVals.length);
      if (n < 2) return "#N/A";
      const mx = xVals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yVals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xVals[i] - mx) * (yVals[i] - my); sxx += (xVals[i] - mx) ** 2; }
      return sxx === 0 ? "#DIV/0!" : sxy / sxx;
    }

    // ─── Statistical: GROWTH ─────────────────────────────
    case "GROWTH": {
      // GROWTH(known_y, known_x, new_x) — exponential growth prediction
      const yVals = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const xVals = args.length > 1 && args[1].type === "range"
        ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber)
        : yVals.map((_, i) => i + 1);
      const newX = args.length > 2
        ? (args[2].type === "range" ? rangeValues(args[2].start, args[2].end, getCell).map(toNumber) : [toNumber(evalNode(args[2]))])
        : xVals;
      const n = Math.min(xVals.length, yVals.length);
      if (n < 2) return "#N/A";
      if (yVals.slice(0, n).some(v => v <= 0)) return "#NUM!";
      // Log-transform y values for linear regression
      const lnY = yVals.slice(0, n).map(v => Math.log(v));
      const mx = xVals.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = lnY.reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xVals[i] - mx) * (lnY[i] - my); sxx += (xVals[i] - mx) ** 2; }
      if (sxx === 0) return "#NUM!";
      const slope = sxy / sxx;
      const intercept = my - slope * mx;
      return Math.exp(intercept + slope * newX[0]);
    }

    // ─── Lookup: LOOKUP ──────────────────────────────────
    case "LOOKUP": {
      // LOOKUP(lookup_value, lookup_vector, [result_vector])
      const lookupVal = evalNode(args[0]);
      const lookupRange = resolveArg(args[1]);
      const resultRange = args.length > 2 ? resolveArg(args[2]) : lookupRange;
      if (lookupRange.type !== "range") return "#VALUE!";
      const lookupVals = rangeValues(lookupRange.start, lookupRange.end, getCell);
      const resultVals = resultRange.type === "range" ? rangeValues(resultRange.start, resultRange.end, getCell) : lookupVals;
      // Approximate match via binary search: largest value <= lookup (data must be sorted ascending).
      const bestIdx = binarySearchApprox((i) => lookupVals[i], lookupVals.length, lookupVal, 1);
      return bestIdx >= 0 ? (resultVals[bestIdx] ?? "#N/A") : "#N/A";
    }

    // ─── Financial: DURATION ─────────────────────────────
    case "DURATION": {
      // DURATION(settlement, maturity, coupon, yld, frequency, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const coupon = toNumber(evalNode(args[2]));
      const yld = toNumber(evalNode(args[3]));
      const freq = toNumber(evalNode(args[4]));
      if (freq <= 0 || yld < 0 || coupon < 0) return "#NUM!";
      const years = (mat - settle) / 365.25;
      const periods = Math.ceil(years * freq);
      if (periods <= 0) return "#NUM!";
      const c = coupon / freq;
      const y = yld / freq;
      let pvCashflows = 0, pvWeighted = 0;
      for (let i = 1; i <= periods; i++) {
        const pv = c / Math.pow(1 + y, i);
        pvCashflows += pv;
        pvWeighted += (i / freq) * pv;
      }
      const pvPrincipal = 1 / Math.pow(1 + y, periods);
      pvCashflows += pvPrincipal;
      pvWeighted += (periods / freq) * pvPrincipal;
      return pvWeighted / pvCashflows;
    }

    // ─── Financial: MDURATION ────────────────────────────
    case "MDURATION": {
      // MDURATION(settlement, maturity, coupon, yld, frequency, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const coupon = toNumber(evalNode(args[2]));
      const yld = toNumber(evalNode(args[3]));
      const freq = toNumber(evalNode(args[4]));
      if (freq <= 0 || yld < 0 || coupon < 0) return "#NUM!";
      const years = (mat - settle) / 365.25;
      const periods = Math.ceil(years * freq);
      if (periods <= 0) return "#NUM!";
      const c = coupon / freq;
      const y = yld / freq;
      let pvCF = 0, pvW = 0;
      for (let i = 1; i <= periods; i++) {
        const pv = c / Math.pow(1 + y, i);
        pvCF += pv;
        pvW += (i / freq) * pv;
      }
      const pvP = 1 / Math.pow(1 + y, periods);
      pvCF += pvP;
      pvW += (periods / freq) * pvP;
      const macDur = pvW / pvCF;
      return macDur / (1 + yld / freq);
    }

    // ─── Financial: PRICE ────────────────────────────────
    case "PRICE": {
      // PRICE(settlement, maturity, rate, yld, redemption, frequency, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const rate = toNumber(evalNode(args[2]));
      const yld = toNumber(evalNode(args[3]));
      const redemption = toNumber(evalNode(args[4]));
      const freq = toNumber(evalNode(args[5]));
      if (freq <= 0 || yld < 0 || rate < 0 || redemption <= 0) return "#NUM!";
      const years = (mat - settle) / 365.25;
      const periods = Math.ceil(years * freq);
      if (periods <= 0) return "#NUM!";
      const c = rate * 100 / freq;
      const y = yld / freq;
      let price = 0;
      for (let i = 1; i <= periods; i++) {
        price += c / Math.pow(1 + y, i);
      }
      price += redemption / Math.pow(1 + y, periods);
      return price;
    }

    // ─── Financial: YIELD ────────────────────────────────
    case "YIELD": {
      // YIELD(settlement, maturity, rate, pr, redemption, frequency, [basis])
      // Newton-Raphson to find yield that matches price
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const rate = toNumber(evalNode(args[2]));
      const pr = toNumber(evalNode(args[3]));
      const redemption = toNumber(evalNode(args[4]));
      const freq = toNumber(evalNode(args[5]));
      if (freq <= 0 || rate < 0 || pr <= 0 || redemption <= 0) return "#NUM!";
      const years = (mat - settle) / 365.25;
      const periods = Math.ceil(years * freq);
      if (periods <= 0) return "#NUM!";
      const c = rate * 100 / freq;
      let guess = rate; // initial guess
      for (let iter = 0; iter < 100; iter++) {
        const y = guess / freq;
        let price = 0, dprice = 0;
        for (let i = 1; i <= periods; i++) {
          const denom = Math.pow(1 + y, i);
          price += c / denom;
          dprice -= i * c / (denom * (1 + y) * freq);
        }
        const denom = Math.pow(1 + y, periods);
        price += redemption / denom;
        dprice -= periods * redemption / (denom * (1 + y) * freq);
        const err = price - pr;
        if (Math.abs(err) < 1e-10) return guess;
        if (Math.abs(dprice) < 1e-15) break;
        guess -= err / dprice;
      }
      return "#NUM!"; // no convergence: an error, not the last guess
    }

    // ─── Financial: COUPDAYBS ────────────────────────────
    case "COUPDAYBS": {
      // COUPDAYBS(settlement, maturity, frequency, [basis]) — days from beginning of coupon period to settlement
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      if (typeof settle !== "number" || typeof maturity !== "number") return "#VALUE!";
      if (freq <= 0) return "#NUM!";
      const mat = partsFromSerial(maturity), monthsPerPeriod = 12 / freq;
      if (!mat) return "#NUM!";
      const coupon = (back: number): number | null => {
        const month = mat.month - 1 - back * monthsPerPeriod;
        const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
        const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
        return end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      };
      let back = 0, prev = coupon(back);
      while (prev !== null && prev > settle) prev = coupon(++back);
      return prev === null ? "#NUM!" : Math.floor(settle) - prev;
    }

    // ─── Financial: COUPDAYS ─────────────────────────────
    case "COUPDAYS": {
      // COUPDAYS(settlement, maturity, frequency, [basis]) — days in coupon period
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      const basis = args.length > 3 ? Math.floor(toNumber(evalNode(args[3]))) : 0;
      if (typeof settle !== "number" || typeof maturity !== "number") return "#VALUE!";
      if (freq <= 0) return "#NUM!";
      if (basis < 0 || basis > 4) return "#NUM!";
      if (basis === 0 || basis === 2 || basis === 4) return 360 / freq;
      if (basis === 3) return 365 / freq;
      const mat = partsFromSerial(maturity);
      if (!mat) return "#NUM!";
      const month = mat.month - 1 - 12 / freq;
      const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
      const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
      const previous = end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      if (previous === null) return "#NUM!";
      const priorMonth = monthInYear - 12 / freq;
      const priorYear = year + Math.floor(priorMonth / 12), priorMonthInYear = ((priorMonth % 12) + 12) % 12;
      const priorEnd = partsFromSerial(serialFromParts(priorYear, priorMonthInYear + 2, 0) ?? NaN);
      const periodStart = priorEnd ? serialFromParts(priorYear, priorMonthInYear + 1, Math.min(mat.day, priorEnd.day)) : null;
      return periodStart === null ? "#NUM!" : previous - periodStart;
    }

    // ─── Financial: COUPNUM ──────────────────────────────
    case "COUPNUM": {
      // COUPNUM(settlement, maturity, frequency, [basis]) — number of remaining coupons
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      if (typeof settle !== "number" || typeof maturity !== "number" || freq <= 0) return "#NUM!";
      const mat = partsFromSerial(maturity), monthsPerPeriod = 12 / freq;
      if (!mat) return "#NUM!";
      const coupon = (back: number): number | null => {
        const month = mat.month - 1 - back * monthsPerPeriod;
        const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
        const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
        return end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      };
      let back = 0, current = coupon(back), count = 0;
      while (current !== null && current >= Math.floor(settle)) { count++; current = coupon(++back); }
      return count;
    }

    // ─── Lookup: FORMULATEXT alias improvements ──────────
    case "SECH": {
      const v = toNumber(evalNode(args[0]));
      return 1 / Math.cosh(v);
    }

    // ─── Math: ISO.CEILING ───────────────────────────────
    case "ISO.CEILING": {
      const num = toNumber(evalNode(args[0]));
      const sig = args.length > 1 ? Math.abs(toNumber(evalNode(args[1]))) : 1;
      if (sig === 0) return 0;
      return Math.ceil(num / sig) * sig;
    }

    // ─── Statistical: PERCENTRANK.INC ────────────────────
    case "PERCENTRANK.INC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const x = toNumber(evalNode(args[1]));
      if (vals.length === 0) return "#NUM!";
      if (vals.length === 1) return x === vals[0] ? 1 : "#NUM!";
      vals.sort((a, b) => a - b);
      if (x < vals[0] || x > vals[vals.length - 1]) return "#NUM!";
      const below = vals.filter(v => v < x).length;
      const equal = vals.filter(v => v === x).length;
      return (below + 0.5 * (equal - 1)) / (vals.length - 1);
    }

    // ─── Statistical: PERCENTRANK.EXC ────────────────────
    case "PERCENTRANK.EXC": {
      const vals = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const x = toNumber(evalNode(args[1]));
      if (vals.length < 2) return "#NUM!";
      vals.sort((a, b) => a - b);
      if (x < vals[0] || x > vals[vals.length - 1]) return "#NUM!";
      const below = vals.filter(v => v < x).length;
      const equal = vals.filter(v => v === x).length;
      return (below + 0.5 * (equal - 1) + 1) / (vals.length + 1);
    }

    // ─── Statistical: MODE.SNGL ──────────────────────────
    case "MODE.SNGL": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#N/A";
      const freq = new Map<number, number>();
      for (const n of nums) freq.set(n, (freq.get(n) ?? 0) + 1);
      let maxFreq = 0, mode = nums[0];
      for (const [val, count] of freq) { if (count > maxFreq) { maxFreq = count; mode = val; } }
      return maxFreq <= 1 ? "#N/A" : mode;
    }

    // ─── Statistical: RSQ alias R.SQUARED ────────────────
    case "R.SQUARED": {
      if (args.length < 2) return "#VALUE!";
      const yV = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const xV = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const n = Math.min(xV.length, yV.length);
      if (n < 2) return "#N/A";
      const mx = xV.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = yV.slice(0, n).reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < n; i++) { sxy += (xV[i] - mx) * (yV[i] - my); sxx += (xV[i] - mx) ** 2; syy += (yV[i] - my) ** 2; }
      return sxx * syy === 0 ? "#DIV/0!" : (sxy ** 2) / (sxx * syy);
    }

    // ─── Financial: PRICEDISC ────────────────────────────
    case "PRICEDISC": {
      // PRICEDISC(settlement, maturity, discount, redemption, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const disc = toNumber(evalNode(args[2]));
      const redemption = toNumber(evalNode(args[3]));
      if (typeof settle === "string" || typeof mat === "string") return "#VALUE!";
      const dsm = mat - settle;
      if (dsm <= 0 || disc < 0 || redemption <= 0) return "#NUM!";
      return redemption * (1 - disc * dsm / 365);
    }

    // ─── Financial: YIELDDISC ────────────────────────────
    case "YIELDDISC": {
      // YIELDDISC(settlement, maturity, pr, redemption, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const pr = toNumber(evalNode(args[2]));
      const redemption = toNumber(evalNode(args[3]));
      if (typeof settle === "string" || typeof mat === "string") return "#VALUE!";
      const dsm = mat - settle;
      if (dsm <= 0 || pr <= 0 || redemption <= 0) return "#NUM!";
      return ((redemption - pr) / pr) * (365 / dsm);
    }

    // ─── Financial: PRICEMAT ─────────────────────────────
    case "PRICEMAT": {
      // PRICEMAT(settlement, maturity, issue, rate, yld, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const issue = dateSerialArg(evalNode(args[2]));
      const rate = toNumber(evalNode(args[3]));
      const yld = toNumber(evalNode(args[4]));
      if (typeof settle === "string" || typeof mat === "string" || typeof issue === "string") return "#VALUE!";
      const dsm = (mat - settle) / 365;
      const dim = (mat - issue) / 365;
      const dis = (settle - issue) / 365;
      if (dsm <= 0 || dim <= 0) return "#NUM!";
      return (100 + dim * rate * 100) / (1 + dsm * yld) - dis * rate * 100;
    }

    // ─── Financial: YIELDMAT ─────────────────────────────
    case "YIELDMAT": {
      // YIELDMAT(settlement, maturity, issue, rate, pr, [basis])
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      const issue = dateSerialArg(evalNode(args[2]));
      const rate = toNumber(evalNode(args[3]));
      const pr = toNumber(evalNode(args[4]));
      if (typeof settle === "string" || typeof mat === "string" || typeof issue === "string") return "#VALUE!";
      const dsm = (mat - settle) / 365;
      const dim = (mat - issue) / 365;
      const dis = (settle - issue) / 365;
      if (dsm <= 0 || pr <= 0) return "#NUM!";
      return ((100 + dim * rate * 100) / (pr + dis * rate * 100) - 1) / dsm;
    }

    // ─── Statistical: MODE.MULT ──────────────────────────
    case "MODE.MULT": {
      const nums = flattenArgs(args, getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (nums.length === 0) return "#N/A";
      const freq = new Map<number, number>();
      for (const n of nums) freq.set(n, (freq.get(n) ?? 0) + 1);
      let maxFreq = 0;
      for (const count of freq.values()) { if (count > maxFreq) maxFreq = count; }
      if (maxFreq <= 1) return "#N/A";
      const modes: number[] = [];
      for (const [val, count] of freq) { if (count === maxFreq) modes.push(val); }
      return modes.sort((a, b) => a - b)[0]; // Return first mode (scalar context)
    }

    // ─── Statistical: LOGEST ─────────────────────────────
    case "LOGEST": {
      if (args.length < 2) return "#VALUE!";
      const yV = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const xV = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      const n = Math.min(xV.length, yV.length);
      if (n < 2) return "#N/A";
      const lnY = yV.slice(0, n).map(v => v > 0 ? Math.log(v) : NaN);
      if (lnY.some(isNaN)) return "#NUM!";
      const mx = xV.slice(0, n).reduce((s, v) => s + v, 0) / n;
      const my = lnY.reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xV[i] - mx) * (lnY[i] - my); sxx += (xV[i] - mx) ** 2; }
      if (sxx === 0) return "#DIV/0!";
      const b = sxy / sxx;
      const _a = my - b * mx; void _a;
      return Math.exp(b); // m coefficient (base)
    }

    // ─── Statistical: F.INV ──────────────────────────────
    case "F.INV": {
      const prob = toNumber(evalNode(args[0]));
      const df1 = toNumber(evalNode(args[1]));
      const df2 = toNumber(evalNode(args[2]));
      if (prob < 0 || prob >= 1 || df1 < 1 || df2 < 1) return "#NUM!";
      // Newton's method approximation for F inverse
      let x = 1.0;
      for (let iter = 0; iter < 100; iter++) {
        const cdf = regularizedBetaInc(df1 * x / (df1 * x + df2), df1 / 2, df2 / 2);
        if (Math.abs(cdf - prob) < 1e-10) break;
        const pdf = Math.exp((df1 / 2 - 1) * Math.log(x) - ((df1 + df2) / 2) * Math.log(1 + df1 * x / df2) + lnGamma((df1 + df2) / 2) - lnGamma(df1 / 2) - lnGamma(df2 / 2) + (df1 / 2) * Math.log(df1 / df2));
        if (Math.abs(pdf) < 1e-15) break;
        x = Math.max(1e-10, x - (cdf - prob) / pdf);
      }
      return x;
    }

    // ─── Statistical: BETA.INV ───────────────────────────
    case "BETA.INV":
    case "BETAINV": {
      const prob = toNumber(evalNode(args[0]));
      const alpha = toNumber(evalNode(args[1]));
      const beta = toNumber(evalNode(args[2]));
      const A = args.length > 3 ? toNumber(evalNode(args[3])) : 0;
      const B = args.length > 4 ? toNumber(evalNode(args[4])) : 1;
      if (prob < 0 || prob > 1 || alpha <= 0 || beta <= 0) return "#NUM!";
      // Bisection method for beta inverse
      let lo = 0, hi = 1;
      for (let i = 0; i < 100; i++) {
        const mid = (lo + hi) / 2;
        const cdf = regularizedBetaInc(mid, alpha, beta);
        if (Math.abs(cdf - prob) < 1e-10) { lo = mid; break; }
        if (cdf < prob) lo = mid; else hi = mid;
      }
      return A + lo * (B - A);
    }

    // ─── Statistical: GAMMA.INV ──────────────────────────
    case "GAMMA.INV":
    case "GAMMAINV": {
      const prob = toNumber(evalNode(args[0]));
      const alpha = toNumber(evalNode(args[1]));
      const beta = toNumber(evalNode(args[2]));
      if (prob < 0 || prob >= 1 || alpha <= 0 || beta <= 0) return "#NUM!";
      // Bisection method
      let lo = 0, hi = alpha * beta * 10;
      for (let i = 0; i < 200; i++) {
        const mid = (lo + hi) / 2;
        const cdf = regularizedGammaInc(alpha, mid / beta);
        if (Math.abs(cdf - prob) < 1e-10) { lo = mid; break; }
        if (cdf < prob) lo = mid; else hi = mid;
      }
      return lo;
    }

    // ─── Statistical: LOGNORM.INV ────────────────────────
    case "LOGNORM.INV":
    case "LOGINV": {
      const prob = toNumber(evalNode(args[0]));
      const mean = toNumber(evalNode(args[1]));
      const stddev = toNumber(evalNode(args[2]));
      if (prob <= 0 || prob >= 1 || stddev <= 0) return "#NUM!";
      // Use inverse normal then transform
      const z = normalInv(prob);
      return Math.exp(mean + stddev * z);
    }

    // ─── Statistical: T.TEST ─────────────────────────────
    case "T.TEST":
    case "TTEST": {
      if (args.length < 4) return "#VALUE!";
      const arr1 = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).filter(v => typeof v === "number").map(toNumber) : [toNumber(evalNode(args[0]))];
      const arr2 = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).filter(v => typeof v === "number").map(toNumber) : [toNumber(evalNode(args[1]))];
      const tails = toNumber(evalNode(args[2]));
      const type = toNumber(evalNode(args[3]));
      if (tails !== 1 && tails !== 2) return "#NUM!";
      if (type < 1 || type > 3) return "#NUM!";
      const n1 = arr1.length, n2 = arr2.length;
      if (n1 < 2 || n2 < 2) return "#N/A";
      const m1 = arr1.reduce((s, v) => s + v, 0) / n1;
      const m2 = arr2.reduce((s, v) => s + v, 0) / n2;
      const v1 = arr1.reduce((s, v) => s + (v - m1) ** 2, 0) / (n1 - 1);
      const v2 = arr2.reduce((s, v) => s + (v - m2) ** 2, 0) / (n2 - 1);
      let tStat: number, df: number;
      if (type === 1) { // Paired
        if (n1 !== n2) return "#N/A";
        const diffs = arr1.map((v, i) => v - arr2[i]);
        const md = diffs.reduce((s, v) => s + v, 0) / n1;
        const sd = Math.sqrt(diffs.reduce((s, v) => s + (v - md) ** 2, 0) / (n1 - 1));
        const se = sd / Math.sqrt(n1);
        if (se === 0) return "#DIV/0!";
        tStat = md / se;
        df = n1 - 1;
      } else if (type === 2) { // Equal variance
        const sp = Math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2));
        const se = sp * Math.sqrt(1 / n1 + 1 / n2);
        if (se === 0) return "#DIV/0!";
        tStat = (m1 - m2) / se;
        df = n1 + n2 - 2;
      } else { // Unequal variance (Welch)
        const se = Math.sqrt(v1 / n1 + v2 / n2);
        if (se === 0) return "#DIV/0!";
        tStat = (m1 - m2) / se;
        df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
      }
      // p-value using t-distribution CDF approximation
      const p = 1 - tDistCDF(Math.abs(tStat), df);
      return tails === 2 ? 2 * p : p;
    }

    // ─── Statistical: CHISQ.TEST ─────────────────────────
    case "CHISQ.TEST":
    case "CHITEST": {
      if (args.length < 2) return "#VALUE!";
      const observed = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).map(toNumber) : [toNumber(evalNode(args[0]))];
      const expected = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).map(toNumber) : [toNumber(evalNode(args[1]))];
      if (observed.length !== expected.length || observed.length === 0) return "#N/A";
      let chiSq = 0;
      for (let i = 0; i < observed.length; i++) {
        if (expected[i] === 0) return "#DIV/0!";
        chiSq += (observed[i] - expected[i]) ** 2 / expected[i];
      }
      const df = observed.length - 1;
      if (df <= 0) return "#N/A";
      return 1 - regularizedGammaInc(df / 2, chiSq / 2);
    }

    // ─── Statistical: F.TEST ─────────────────────────────
    case "F.TEST":
    case "FTEST": {
      if (args.length < 2) return "#VALUE!";
      const arr1 = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).filter(v => typeof v === "number").map(toNumber) : [toNumber(evalNode(args[0]))];
      const arr2 = args[1].type === "range" ? rangeValues(args[1].start, args[1].end, getCell).filter(v => typeof v === "number").map(toNumber) : [toNumber(evalNode(args[1]))];
      const n1 = arr1.length, n2 = arr2.length;
      if (n1 < 2 || n2 < 2) return "#N/A";
      const m1 = arr1.reduce((s, v) => s + v, 0) / n1;
      const m2 = arr2.reduce((s, v) => s + v, 0) / n2;
      const v1 = arr1.reduce((s, v) => s + (v - m1) ** 2, 0) / (n1 - 1);
      const v2 = arr2.reduce((s, v) => s + (v - m2) ** 2, 0) / (n2 - 1);
      if (v2 === 0) return "#DIV/0!";
      const f = v1 / v2;
      const df1 = n1 - 1, df2 = n2 - 1;
      const p = 1 - regularizedBetaInc(df1 * f / (df1 * f + df2), df1 / 2, df2 / 2);
      return 2 * Math.min(p, 1 - p); // Two-tailed
    }

    // ─── Statistical: Z.TEST ─────────────────────────────
    case "Z.TEST":
    case "ZTEST": {
      if (args.length < 2) return "#VALUE!";
      const data = args[0].type === "range" ? rangeValues(args[0].start, args[0].end, getCell).filter(v => typeof v === "number").map(toNumber) : [toNumber(evalNode(args[0]))];
      const mu = toNumber(evalNode(args[1]));
      const n = data.length;
      if (n < 1) return "#N/A";
      const mean = data.reduce((s, v) => s + v, 0) / n;
      const sigma = args.length > 2 ? toNumber(evalNode(args[2])) : Math.sqrt(data.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
      if (sigma <= 0) return "#DIV/0!";
      const z = (mean - mu) / (sigma / Math.sqrt(n));
      return 1 - normalCDF(z);
    }

    // ─── Statistical: BINOM.INV (already exists above) duplicate guard
    // Already handled above via case "BINOM.INV"

    // ─── Information: ISERR ──────────────────────────────
    case "ISERR": {
      const v = evalNode(args[0]);
      const s = String(v);
      return s.startsWith("#") && s !== "#N/A";
    }

    // ─── Information: ISREF ──────────────────────────────
    case "ISREF": {
      // Check if argument is a cell or range reference
      if (args.length === 0) return false;
      const arg = args[0];
      return arg.type === "cell" || arg.type === "range";
    }

    // ─── Information: NA ──────────────────────────────────
    // Already handled above

    // ─── Complex number functions ────────────────────────
    case "IMSUB": {
      const s1 = toString(evalNode(args[0]));
      const s2 = toString(evalNode(args[1]));
      const [r1, i1] = parseComplex(s1);
      const [r2, i2] = parseComplex(s2);
      return formatComplex(r1 - r2, i1 - i2);
    }
    case "IMPRODUCT": {
      let rr = 1, ri = 0;
      for (const a of args) {
        const s = toString(evalNode(a));
        const [r, i] = parseComplex(s);
        const nr = rr * r - ri * i;
        const ni = rr * i + ri * r;
        rr = nr; ri = ni;
      }
      return formatComplex(rr, ri);
    }
    case "IMDIV": {
      const s1 = toString(evalNode(args[0]));
      const s2 = toString(evalNode(args[1]));
      const [r1, i1] = parseComplex(s1);
      const [r2, i2] = parseComplex(s2);
      const denom = r2 * r2 + i2 * i2;
      if (denom === 0) return "#NUM!";
      return formatComplex((r1 * r2 + i1 * i2) / denom, (i1 * r2 - r1 * i2) / denom);
    }
    case "IMPOWER": {
      const s = toString(evalNode(args[0]));
      const n = toNumber(evalNode(args[1]));
      const [r, i] = parseComplex(s);
      const mod = Math.sqrt(r * r + i * i);
      const arg = Math.atan2(i, r);
      const newMod = Math.pow(mod, n);
      const newArg = arg * n;
      return formatComplex(newMod * Math.cos(newArg), newMod * Math.sin(newArg));
    }
    case "IMSQRT": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      const mod = Math.sqrt(r * r + i * i);
      const re = Math.sqrt((mod + r) / 2);
      const im = (i >= 0 ? 1 : -1) * Math.sqrt((mod - r) / 2);
      return formatComplex(re, im);
    }
    case "IMCONJUGATE": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      return formatComplex(r, -i);
    }
    case "IMARGUMENT": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      if (r === 0 && i === 0) return "#NUM!";
      return Math.atan2(i, r);
    }
    case "IMCOS": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      return formatComplex(Math.cos(r) * Math.cosh(i), -Math.sin(r) * Math.sinh(i));
    }
    case "IMSIN": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      return formatComplex(Math.sin(r) * Math.cosh(i), Math.cos(r) * Math.sinh(i));
    }
    case "IMEXP": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      const er = Math.exp(r);
      return formatComplex(er * Math.cos(i), er * Math.sin(i));
    }
    case "IMLN": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      const mod = Math.sqrt(r * r + i * i);
      if (mod === 0) return "#NUM!";
      return formatComplex(Math.log(mod), Math.atan2(i, r));
    }
    case "IMLOG2": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      const mod = Math.sqrt(r * r + i * i);
      if (mod === 0) return "#NUM!";
      return formatComplex(Math.log(mod) / Math.LN2, Math.atan2(i, r) / Math.LN2);
    }
    case "IMLOG10": {
      const s = toString(evalNode(args[0]));
      const [r, i] = parseComplex(s);
      const mod = Math.sqrt(r * r + i * i);
      if (mod === 0) return "#NUM!";
      return formatComplex(Math.log(mod) / Math.LN10, Math.atan2(i, r) / Math.LN10);
    }

    // ─── Engineering: Bessel Functions ───────────────────
    case "BESSELI": {
      const x = toNumber(evalNode(args[0]));
      const n = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0) return "#NUM!";
      return besselI(x, n);
    }
    case "BESSELJ": {
      const x = toNumber(evalNode(args[0]));
      const n = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0) return "#NUM!";
      return besselJ(x, n);
    }
    case "BESSELK": {
      const x = toNumber(evalNode(args[0]));
      const n = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || x <= 0) return "#NUM!";
      return besselK(x, n);
    }
    case "BESSELY": {
      const x = toNumber(evalNode(args[0]));
      const n = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || x <= 0) return "#NUM!";
      return besselY(x, n);
    }

    // ─── Engineering: ERF.PRECISE ────────────────────────
    case "ERF.PRECISE": {
      return erf(toNumber(evalNode(args[0])));
    }

    // ─── Financial: VDB ──────────────────────────────────
    case "VDB": {
      // VDB(cost, salvage, life, start_period, end_period, [factor], [no_switch])
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[1]));
      const life = toNumber(evalNode(args[2]));
      const startP = toNumber(evalNode(args[3]));
      const endP = toNumber(evalNode(args[4]));
      const factor = args.length > 5 ? toNumber(evalNode(args[5])) : 2;
      if (life <= 0 || cost < 0 || salvage < 0) return "#NUM!";
      let totalDep = 0;
      let bookValue = cost;
      for (let p = 0; p < endP; p++) {
        const ddb = Math.max(0, bookValue * (factor / life));
        const sln = Math.max(0, (bookValue - salvage) / (life - p));
        const dep = Math.min(Math.max(ddb, sln), bookValue - salvage);
        if (p >= startP) totalDep += dep;
        bookValue -= dep;
      }
      return totalDep;
    }

    // ─── Financial: ACCRINTM ─────────────────────────────
    case "ACCRINTM": {
      // ACCRINTM(issue, settlement, rate, par, [basis])
      const issue = dateSerialArg(evalNode(args[0]));
      const settle = dateSerialArg(evalNode(args[1]));
      if (typeof issue !== "number" || typeof settle !== "number") return "#VALUE!";
      const rate = toNumber(evalNode(args[2]));
      const par = args.length > 3 ? toNumber(evalNode(args[3])) : 1000;
      if (rate <= 0 || par <= 0) return "#NUM!";
      const days = settle - issue;
      return par * rate * days / 365;
    }

    // ─── Lookup: AREAS ───────────────────────────────────
    case "AREAS": {
      // Returns the number of areas in a reference (simplified: always 1 for single range)
      return 1;
    }

    // ─── Lambda: ISOMITTED ───────────────────────────────
    case "ISOMITTED": {
      const v = evalNode(args[0]);
      return v === null || v === undefined;
    }

    // ─── Text: REGEXMATCH ────────────────────────────────
    case "REGEXMATCH": {
      const text = toString(evalNode(args[0]));
      const pattern = toString(evalNode(args[1]));
      try { return new RegExp(pattern).test(text); }
      catch { return "#VALUE!"; }
    }

    // ─── Text: REGEXEXTRACT ──────────────────────────────
    case "REGEXEXTRACT": {
      const text = toString(evalNode(args[0]));
      const pattern = toString(evalNode(args[1]));
      try {
        const m = text.match(new RegExp(pattern));
        return m ? (m[1] ?? m[0]) : "#N/A";
      } catch { return "#VALUE!"; }
    }

    // ─── Text: REGEXREPLACE ──────────────────────────────
    case "REGEXREPLACE": {
      const text = toString(evalNode(args[0]));
      const pattern = toString(evalNode(args[1]));
      const replacement = toString(evalNode(args[2]));
      try { return text.replace(new RegExp(pattern, "g"), replacement); }
      catch { return "#VALUE!"; }
    }

    // ─── Date: YEARFRAC already handled above ────────────

    // ─── Date: WEEKDAY already handled above ─────────────

    // ─── Date: WEEKNUM already handled above ─────────────

    // ─── Financial: COUPDAYSNC ────────────────────────────
    case "COUPDAYSNC": {
      // COUPDAYSNC(settlement, maturity, frequency, [basis]) — days from settlement to next coupon
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      if (typeof settle !== "number" || typeof maturity !== "number") return "#VALUE!";
      if (freq <= 0) return "#NUM!";
      const mat = partsFromSerial(maturity), monthsPerPeriod = 12 / freq;
      if (!mat) return "#NUM!";
      const coupon = (back: number): number | null => {
        const month = mat.month - 1 - back * monthsPerPeriod;
        const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
        const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
        return end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      };
      let back = 0, next = coupon(back);
      while (next !== null && next > settle) next = coupon(++back);
      next = coupon(Math.max(0, back - 1));
      return next === null ? "#NUM!" : Math.max(0, Math.floor(next) - Math.floor(settle));
    }

    // ─── Financial: COUPNCD ──────────────────────────────
    case "COUPNCD": {
      // COUPNCD(settlement, maturity, frequency, [basis]) — next coupon date after settlement
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      if (typeof settle !== "number" || typeof maturity !== "number") return "#VALUE!";
      if (freq <= 0) return "#NUM!";
      const mat = partsFromSerial(maturity), monthsPerPeriod = 12 / freq;
      if (!mat) return "#NUM!";
      const coupon = (back: number): number | null => {
        const month = mat.month - 1 - back * monthsPerPeriod;
        const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
        const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
        return end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      };
      let back = 0, previous = coupon(back);
      while (previous !== null && previous > settle) previous = coupon(++back);
      const next = coupon(Math.max(0, back - 1));
      return next === null ? "#NUM!" : next;
    }

    // ─── Financial: COUPPCD ──────────────────────────────
    case "COUPPCD": {
      // COUPPCD(settlement, maturity, frequency, [basis]) — previous coupon date before settlement
      const settle = dateSerialArg(evalNode(args[0]));
      const maturity = dateSerialArg(evalNode(args[1]));
      const freq = Math.floor(toNumber(evalNode(args[2])));
      if (typeof settle !== "number" || typeof maturity !== "number") return "#VALUE!";
      if (freq <= 0) return "#NUM!";
      const mat = partsFromSerial(maturity), monthsPerPeriod = 12 / freq;
      if (!mat) return "#NUM!";
      const coupon = (back: number): number | null => {
        const month = mat.month - 1 - back * monthsPerPeriod;
        const year = mat.year + Math.floor(month / 12), monthInYear = ((month % 12) + 12) % 12;
        const end = partsFromSerial(serialFromParts(year, monthInYear + 2, 0) ?? NaN);
        return end ? serialFromParts(year, monthInYear + 1, Math.min(mat.day, end.day)) : null;
      };
      let back = 0, previous = coupon(back);
      while (previous !== null && previous > settle) previous = coupon(++back);
      return previous === null ? "#NUM!" : previous;
    }

    // ─── Financial: AMORLINC ─────────────────────────────
    case "AMORLINC": {
      // AMORLINC(cost, purchase, firstPeriod, salvage, period, rate, [basis])
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[3]));
      const period = Math.floor(toNumber(evalNode(args[4])));
      const rate = toNumber(evalNode(args[5]));
      if (rate <= 0 || cost <= 0) return "#NUM!";
      const depPerPeriod = cost * rate;
      // First period is prorated
      if (period === 0) {
        return cost * rate * 0.5; // half-period
      }
      const totalDep = cost - salvage;
      const fullPeriods = Math.ceil(totalDep / depPerPeriod);
      if (period > fullPeriods) return 0;
      if (period === fullPeriods) {
        // Last period gets remainder
        return totalDep - depPerPeriod * 0.5 - depPerPeriod * (fullPeriods - 1);
      }
      return depPerPeriod;
    }

    // ─── Financial: AMORDEGRC ────────────────────────────
    case "AMORDEGRC": {
      // AMORDEGRC(cost, purchase, firstPeriod, salvage, period, rate, [basis])
      const cost = toNumber(evalNode(args[0]));
      const salvage = toNumber(evalNode(args[3]));
      const period = Math.floor(toNumber(evalNode(args[4])));
      let rate = toNumber(evalNode(args[5]));
      if (rate <= 0 || cost <= 0) return "#NUM!";
      // Apply coefficient based on rate
      if (rate < 0.04) rate *= 1.0;
      else if (rate < 0.08) rate *= 1.5;
      else if (rate < 0.2) rate *= 2.0;
      else rate *= 2.5;
      let value = cost;
      for (let i = 0; i <= period; i++) {
        const dep = Math.round(value * rate);
        if (value - dep < salvage) return Math.max(0, value - salvage);
        if (i === period) return dep;
        value -= dep;
      }
      return 0;
    }

    // ─── Financial: ODDFPRICE ────────────────────────────
    case "ODDFPRICE": {
      // Simplified: ODDFPRICE(settlement, maturity, issue, firstCoupon, rate, yield, redemption, frequency, [basis])
      const rate = toNumber(evalNode(args[4]));
      const yld = toNumber(evalNode(args[5]));
      const redemption = toNumber(evalNode(args[6]));
      const freq = Math.floor(toNumber(evalNode(args[7])));
      if (freq <= 0) return "#NUM!";
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (typeof settle !== "number" || typeof mat !== "number") return "#VALUE!";
      const n = Math.ceil((mat - settle) / 365.25 * freq);
      let price = 0;
      for (let i = 1; i <= n; i++) price += (rate * 100 / freq) / Math.pow(1 + yld / freq, i);
      price += redemption / Math.pow(1 + yld / freq, n);
      return price;
    }

    // ─── Financial: ODDFYIELD ────────────────────────────
    case "ODDFYIELD": {
      // Simplified Newton's method for yield given odd first period price
      const rate = toNumber(evalNode(args[4]));
      const pr = toNumber(evalNode(args[5]));
      const redemption = toNumber(evalNode(args[6]));
      const freq = Math.floor(toNumber(evalNode(args[7])));
      if (freq <= 0) return "#NUM!";
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (settle === "#VALUE!" || mat === "#VALUE!") return "#VALUE!";
      const n = Math.ceil((mat - settle) / 365.25 * freq);
      let guess = rate;
      for (let iter = 0; iter < 100; iter++) {
        let price = 0, dprice = 0;
        for (let i = 1; i <= n; i++) {
          const d = Math.pow(1 + guess / freq, i);
          price += (rate * 100 / freq) / d;
          dprice -= i * (rate * 100 / freq) / (d * (1 + guess / freq) * freq);
        }
        const d = Math.pow(1 + guess / freq, n);
        price += redemption / d;
        dprice -= n * redemption / (d * (1 + guess / freq) * freq);
        const err = price - pr;
        if (Math.abs(err) < 1e-10) return guess;
        if (Math.abs(dprice) < 1e-15) break;
        guess -= err / dprice;
      }
      return guess;
    }

    // ─── Financial: ODDLPRICE ────────────────────────────
    case "ODDLPRICE": {
      // Simplified: similar to ODDFPRICE but for odd last period
      const rate = toNumber(evalNode(args[4]));
      const yld = toNumber(evalNode(args[5]));
      const redemption = toNumber(evalNode(args[6]));
      const freq = Math.floor(toNumber(evalNode(args[7])));
      if (freq <= 0) return "#NUM!";
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (settle === "#VALUE!" || mat === "#VALUE!") return "#VALUE!";
      const n = Math.ceil((mat - settle) / 365.25 * freq);
      let price = 0;
      for (let i = 1; i <= n; i++) price += (rate * 100 / freq) / Math.pow(1 + yld / freq, i);
      price += redemption / Math.pow(1 + yld / freq, n);
      return price;
    }

    // ─── Financial: ODDLYIELD ────────────────────────────
    case "ODDLYIELD": {
      const rate = toNumber(evalNode(args[4]));
      const pr = toNumber(evalNode(args[5]));
      const redemption = toNumber(evalNode(args[6]));
      const freq = Math.floor(toNumber(evalNode(args[7])));
      if (freq <= 0) return "#NUM!";
      const settle = dateSerialArg(evalNode(args[0]));
      const mat = dateSerialArg(evalNode(args[1]));
      if (settle === "#VALUE!" || mat === "#VALUE!") return "#VALUE!";
      const n = Math.ceil((mat - settle) / 365.25 * freq);
      let guess = rate;
      for (let iter = 0; iter < 100; iter++) {
        let price = 0, dprice = 0;
        for (let i = 1; i <= n; i++) {
          const d = Math.pow(1 + guess / freq, i);
          price += (rate * 100 / freq) / d;
          dprice -= i * (rate * 100 / freq) / (d * (1 + guess / freq) * freq);
        }
        const d = Math.pow(1 + guess / freq, n);
        price += redemption / d;
        dprice -= n * redemption / (d * (1 + guess / freq) * freq);
        const err = price - pr;
        if (Math.abs(err) < 1e-10) return guess;
        if (Math.abs(dprice) < 1e-15) break;
        guess -= err / dprice;
      }
      return guess;
    }

    // ─── Statistical: FORECAST.ETS ───────────────────────
    case "FORECAST.ETS": {
      // FORECAST.ETS(target_date, values, timeline, [seasonality], [data_completion], [aggregation])
      // Simple exponential smoothing forecast
      const target = toNumber(evalNode(args[0]));
      const values = flattenArgs([args[1]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const timeline = flattenArgs([args[2]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (values.length < 2 || timeline.length < 2) return "#VALUE!";
      const n = Math.min(values.length, timeline.length);
      // Simple linear extrapolation via least squares
      let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
      for (let i = 0; i < n; i++) {
        sumX += timeline[i]; sumY += values[i];
        sumXY += timeline[i] * values[i]; sumX2 += timeline[i] * timeline[i];
      }
      const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      return slope * target + intercept;
    }

    // ─── Statistical: FORECAST.ETS.CONFINT ───────────────
    case "FORECAST.ETS.CONFINT": {
      // FORECAST.ETS.CONFINT(target_date, values, timeline, [confidence_level], ...)
      const target = toNumber(evalNode(args[0]));
      const values = flattenArgs([args[1]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const timeline = flattenArgs([args[2]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const confidence = args.length > 3 ? toNumber(evalNode(args[3])) : 0.95;
      if (values.length < 3 || timeline.length < 3) return "#VALUE!";
      const n = Math.min(values.length, timeline.length);
      let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
      for (let i = 0; i < n; i++) {
        sumX += timeline[i]; sumY += values[i];
        sumXY += timeline[i] * values[i]; sumX2 += timeline[i] * timeline[i];
      }
      const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      // Calculate standard error
      let sse = 0;
      for (let i = 0; i < n; i++) {
        const predicted = slope * timeline[i] + intercept;
        sse += (values[i] - predicted) ** 2;
      }
      const se = Math.sqrt(sse / (n - 2));
      // z-score for confidence (simplified for common values)
      const z = confidence >= 0.99 ? 2.576 : confidence >= 0.95 ? 1.96 : confidence >= 0.90 ? 1.645 : 1.28;
      const meanX = sumX / n;
      const factor = Math.sqrt(1 + 1/n + (target - meanX) ** 2 / (sumX2 - sumX * sumX / n));
      return z * se * factor;
    }

    // ─── Statistical: FORECAST.ETS.SEASONALITY ───────────
    case "FORECAST.ETS.SEASONALITY": {
      // FORECAST.ETS.SEASONALITY(values, timeline, [data_completion], [aggregation])
      // Detect seasonality period via autocorrelation
      const values = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      if (values.length < 4) return 1;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const maxLag = Math.floor(values.length / 2);
      let bestLag = 1, bestCorr = -1;
      for (let lag = 1; lag <= maxLag; lag++) {
        let num = 0, den1 = 0, den2 = 0;
        for (let i = 0; i < values.length - lag; i++) {
          num += (values[i] - mean) * (values[i + lag] - mean);
          den1 += (values[i] - mean) ** 2;
          den2 += (values[i + lag] - mean) ** 2;
        }
        const corr = den1 > 0 && den2 > 0 ? num / Math.sqrt(den1 * den2) : 0;
        if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
      }
      return bestCorr > 0.3 ? bestLag : 1;
    }

    // ─── Statistical: FORECAST.ETS.STAT ──────────────────
    case "FORECAST.ETS.STAT": {
      // FORECAST.ETS.STAT(values, timeline, statistic_type, ...)
      const values = flattenArgs([args[0]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const timeline = flattenArgs([args[1]], getCell, evalNode).filter(v => typeof v === "number") as number[];
      const statType = args.length > 2 ? Math.floor(toNumber(evalNode(args[2]))) : 1;
      if (values.length < 2 || timeline.length < 2) return "#VALUE!";
      const n = Math.min(values.length, timeline.length);
      let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
      for (let i = 0; i < n; i++) {
        sumX += timeline[i]; sumY += values[i];
        sumXY += timeline[i] * values[i]; sumX2 += timeline[i] * timeline[i];
      }
      const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      // Stat types: 1=Alpha, 2=Beta, 3=Gamma, 4=MASE, 5=SMAPE, 6=MAE, 7=RMSE, 8=step
      if (statType === 1) return 0.5; // Alpha smoothing parameter (simplified)
      if (statType === 2) return slope; // Beta (trend)
      if (statType === 3) return 0; // Gamma (seasonal, simplified)
      let sse = 0, sae = 0, smape = 0;
      for (let i = 0; i < n; i++) {
        const pred = slope * timeline[i] + intercept;
        const err = values[i] - pred;
        sse += err ** 2;
        sae += Math.abs(err);
        const denom = Math.abs(values[i]) + Math.abs(pred);
        if (denom > 0) smape += 2 * Math.abs(err) / denom;
      }
      if (statType === 4) return sae / n; // MASE (simplified)
      if (statType === 5) return smape / n; // SMAPE
      if (statType === 6) return sae / n; // MAE
      if (statType === 7) return Math.sqrt(sse / n); // RMSE
      if (statType === 8) return timeline.length > 1 ? timeline[1] - timeline[0] : 1; // Step size
      return "#VALUE!";
    }

    // ─── Lookup: GETPIVOTDATA ────────────────────────────
    case "GETPIVOTDATA": {
      // GETPIVOTDATA(data_field, pivot_table, [field1, item1, ...])
      // Simplified: returns #REF! since pivot data is computed separately
      return "#REF!";
    }

    // ─── Web: WEBSERVICE ─────────────────────────────────
    case "WEBSERVICE": {
      // WEBSERVICE(url) — fetch raw text content from a URL via the import data handler
      const url = toString(evalNode(args[0]));
      if (!url) return "#VALUE!";
      if (_importDataHandler) {
        const result = _importDataHandler(url, "text");
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── Web: FILTERXML ──────────────────────────────────
    case "FILTERXML": {
      // FILTERXML(xml, xpath) — parse XML with XPath (simplified)
      const xml = toString(evalNode(args[0]));
      const xpath = toString(evalNode(args[1]));
      // Simple extraction for common XPath patterns like //element
      const tagMatch = xpath.match(/\/\/(\w+)/);
      if (!tagMatch) return "#VALUE!";
      const tag = tagMatch[1];
      const regex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i");
      const match = xml.match(regex);
      return match ? match[1] : "#VALUE!";
    }

    // ─── Text: PHONETIC ──────────────────────────────────
    case "PHONETIC": {
      // Returns the phonetic (furigana) string — not applicable outside Japanese IME, return original
      return toString(evalNode(args[0]));
    }

    // ─── Text: ASC ───────────────────────────────────────
    case "ASC": {
      // Convert full-width to half-width characters
      const text = toString(evalNode(args[0]));
      return text.replace(/[\uff01-\uff5e]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
    }

    // ─── Text: DBCS (JIS alias) ──────────────────────────
    case "DBCS":
    case "JIS": {
      // Convert half-width to full-width characters
      const text = toString(evalNode(args[0]));
      return text.replace(/[!-~]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xfee0));
    }

    // ─── Text: REGEXTEST ─────────────────────────────────
    case "REGEXTEST": {
      // REGEXTEST(text, pattern) — returns TRUE if pattern matches anywhere in text
      const text = toString(evalNode(args[0]));
      const pattern = toString(evalNode(args[1]));
      try { return new RegExp(pattern).test(text); }
      catch { return "#VALUE!"; }
    }

    // ─── Text: SPLIT — array-spill, handled in evalArrayBuiltin ──
    // case "SPLIT" is in ARRAY_FUNCTIONS; handled there

    // ─── Text: JOIN ──────────────────────
    case "JOIN": {
      // JOIN(delimiter, value_or_array1, [value_or_array2, ...])
      const delim = toString(evalNode(args[0]));
      const allVals: string[] = [];
      for (let i = 1; i < args.length; i++) {
        const v = evalNode(args[i]);
        if (Array.isArray(v)) {
          (v as CellValue[][]).forEach(row => row.forEach(c => allVals.push(toString(c))));
        } else {
          allVals.push(toString(v));
        }
      }
      return allVals.join(delim);
    }

    // ─── Statistical: SKEW.P ─────────────────────────────
    case "SKEW.P": {
      // Population skewness (unlike SKEW which is sample skewness)
      const vals: number[] = [];
      for (const arg of args) {
        const v = evalNode(arg);
        if (Array.isArray(v)) (v as CellValue[][]).forEach(r => r.forEach(c => { if (typeof c === "number") vals.push(c); }));
        else if (typeof v === "number") vals.push(v);
      }
      const n = vals.length;
      if (n < 3) return "#DIV/0!";
      const mean = vals.reduce((a, b) => a + b, 0) / n;
      const m2 = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
      const m3 = vals.reduce((a, b) => a + (b - mean) ** 3, 0) / n;
      const sigma = Math.sqrt(m2);
      if (sigma === 0) return "#DIV/0!";
      return m3 / sigma ** 3;
    }

    // ─── Statistical: PERMUTATIONA ───────────────────────
    case "PERMUTATIONA": {
      // PERMUTATIONA(number, number_chosen) — permutations with repetition = number^number_chosen
      const n = Math.floor(toNumber(evalNode(args[0])));
      const k = Math.floor(toNumber(evalNode(args[1])));
      if (n < 0 || k < 0) return "#NUM!";
      return Math.pow(n, k);
    }

    // ─── Statistical: BINOM.DIST.RANGE ───────────────────
    case "BINOM.DIST.RANGE": {
      // BINOM.DIST.RANGE(trials, probability_s, number_s, [number_s2])
      // Returns probability of trial result or range of results for binomial distribution
      const trials = Math.floor(toNumber(evalNode(args[0])));
      const p = toNumber(evalNode(args[1]));
      const k1 = Math.floor(toNumber(evalNode(args[2])));
      const k2 = args[3] !== undefined ? Math.floor(toNumber(evalNode(args[3]))) : k1;
      if (trials < 0 || p < 0 || p > 1 || k1 < 0 || k2 > trials || k1 > k2) return "#NUM!";
      // Compute binomial PMF with log-factorials for stability
      function logFactorial(n: number): number {
        let r = 0;
        for (let i = 2; i <= n; i++) r += Math.log(i);
        return r;
      }
      function binomPMF(n: number, k: number, prob: number): number {
        const lc = logFactorial(n) - logFactorial(k) - logFactorial(n - k);
        return Math.exp(lc + k * Math.log(prob) + (n - k) * Math.log(1 - prob));
      }
      let total = 0;
      for (let k = k1; k <= k2; k++) {
        total += binomPMF(trials, k, p);
      }
      return total;
    }

    // ─── Dynamic Array: GROUPBY / PIVOTBY ─────────────────
    // These are in ARRAY_FUNCTIONS and handled in evalArrayBuiltin

    // ─── Web: IMPORTDATA ──────────────────────────────────
    case "IMPORTDATA": {
      // IMPORTDATA(url) — fetches CSV/TSV from URL.
      // In the formula engine (synchronous context) we cannot perform async HTTP calls.
      // Return a pending marker; the sheet store watches these and triggers a background fetch
      // via Tauri's HTTP plugin, then writes the result back to the spill range.
      const url = toString(evalNode(args[0]));
      if (!url) return "#VALUE!";
      // Register fetch intent on a global callback if wired (set from sheetStore)
      if (_importDataHandler) {
        const result = _importDataHandler(url, "csv");
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── Web: IMPORTTEXT ──────────────────────────────────
    case "IMPORTTEXT": {
      // IMPORTTEXT(url) — refreshable dynamic-array text/TSV import (web spreadsheet, 2025-2026).
      // Routes through the same async handler as IMPORTDATA/IMPORTHTML; returns a 2-D array
      // of rows split on newlines × tabs (or spread to a single column when there is no tab).
      const url = toString(evalNode(args[0]));
      if (!url) return "#VALUE!";
      if (_importDataHandler) {
        const result = _importDataHandler(url, "text");
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── Web: IMPORTCSV ───────────────────────────────────
    case "IMPORTCSV": {
      // IMPORTCSV(url) — refreshable dynamic-array CSV import (web spreadsheet, 2025-2026).
      // Distinct from IMPORTDATA only in that it always uses comma as the delimiter; routed
      // through the import data handler with the explicit "csv" type so the wiring layer can
      // refresh the spill on a schedule once async refresh lands.
      const url = toString(evalNode(args[0]));
      if (!url) return "#VALUE!";
      if (_importDataHandler) {
        const result = _importDataHandler(url, "csv");
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── Web: IMPORTHTML ──────────────────────────────────
    case "IMPORTHTML": {
      // IMPORTHTML(url, query, index) — imports an HTML table or list from a URL.
      // query: "table" or "list"; index: 1-based index of the table/list on the page.
      const url = toString(evalNode(args[0]));
      const query = args[1] ? toString(evalNode(args[1])).toLowerCase() : "table";
      const index = args[2] ? (toNumber(evalNode(args[2])) || 1) : 1;
      if (!url) return "#VALUE!";
      if (_importDataHandler) {
        const result = _importDataHandler(url, query === "list" ? "list" : "table", index);
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── AI: =AI() cell function ──────────────────────────
    case "AI": {
      // AI(prompt, [context_range]) — send a prompt to the configured AI provider.
      // Returns #GETTING_DATA until the async result is written back by the AI cell engine.
      // The _aiCellHandler is set by the sheetStore/appStore after configuration.
      const prompt = toString(evalNode(args[0]));
      if (!prompt) return "#VALUE!";
      let context = "";
      if (args[1]) {
        const ctx = evalNode(args[1]);
        if (Array.isArray(ctx)) {
          context = (ctx as CellValue[][]).map(row => row.map(c => c !== null && c !== undefined ? String(c) : "").join("\t")).join("\n");
        } else {
          context = toString(ctx);
        }
      }
      if (_aiCellHandler) {
        const result = _aiCellHandler(prompt, context);
        if (result !== null) return result;
      }
      return "#GETTING_DATA";
    }

    // ─── JS: =JS() sandboxed cell function ───────────────────
    case "JS": {
      // JS(code_string, arg1, arg2, ...) — evaluate code in a sandboxed Web Worker.
      // Returns #COMPUTING until the async result is written back by the JS cell engine.
      if (!args[0]) return "#VALUE!";
      const code = toString(evalNode(args[0]));
      if (!code) return "#VALUE!";
      const jsArgs = args.slice(1).map((a) => {
        const v = evalNode(a);
        return v ?? null;
      }) as CellValue[];
      if (_jsCellHandler) {
        const result = _jsCellHandler(code, jsArgs);
        if (result !== null) return result;
      }
      return "#COMPUTING";
    }

    default: {
      const namedResult = invokeNamedLambda(name, args, getCell, evalNode);
      return namedResult ?? `#NAME?`;
    }
  }
}

function formatNumber(val: number, fmt: string): string {
  if (fmt === "0%") return (val * 100).toFixed(0) + "%";
  if (fmt === "0.00%") return (val * 100).toFixed(2) + "%";
  if (fmt.includes("#,##0")) {
    const decimals = fmt.includes(".") ? (fmt.split(".")[1]?.replace(/[^0#]/g, "").length ?? 0) : 0;
    return val.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  if (fmt.includes("0.")) {
    const decimals = fmt.split(".")[1]?.length ?? 0;
    return val.toFixed(decimals);
  }
  return val.toFixed(0);
}

/** Resolve a named range AST node to a range AST node for use in functions */
function resolveNamedRange(name: string): ASTNode {
  const resolved = _namedRangeResolver?.(name);
  if (!resolved) return { type: "string", value: "#NAME?" };
  if (resolved.formula) {
    try {
      const lambdaAst = parseFormula(resolved.formula);
      if (lambdaAst.type === "function" && lambdaAst.name === "LAMBDA") {
        return lambdaAst;
      }
    } catch {
      return { type: "string", value: "#NAME?" };
    }
    return { type: "string", value: "#NAME?" };
  }
  const { range, sheetName } = resolved;
  // If single cell, return cell node
  if (range.start.row === range.end.row && range.start.col === range.end.col) {
    return { type: "cell", row: range.start.row, col: range.start.col, sheetName };
  }
  return { type: "range", start: { row: range.start.row, col: range.start.col }, end: { row: range.end.row, col: range.end.col }, sheetName };
}

function invokeNamedLambda(
  name: string,
  args: ASTNode[],
  getCell: CellGetter,
  evalNode: (node: ASTNode) => CellValue,
): CellValue | null {
  const resolved = _namedRangeResolver?.(name);
  if (!resolved?.formula) return null;
  let lambdaAst: ASTNode;
  try {
    lambdaAst = parseFormula(resolved.formula);
  } catch {
    return "#NAME?";
  }
  if (lambdaAst.type !== "function" || lambdaAst.name !== "LAMBDA" || lambdaAst.args.length === 0) {
    return "#NAME?";
  }
  const lambdaParams = lambdaAst.args.slice(0, -1);
  const lambdaBody = lambdaAst.args[lambdaAst.args.length - 1];
  const bindings = new Map<string, CellValue>();
  lambdaParams.forEach((param, index) => {
    if (param.type === "namedRange") bindings.set(param.name.toUpperCase(), evalNode(args[index] ?? { type: "string", value: "" }));
  });
  const scopedEval = (node: ASTNode): CellValue => {
    if (node.type === "namedRange") {
      const bound = bindings.get(node.name.toUpperCase());
      if (bound !== undefined) return bound;
      const resolvedNode = resolveNamedRange(node.name);
      return scopedEval(resolvedNode);
    }
    if (node.type === "function") {
      if (bindings.has(node.name.toUpperCase())) return bindings.get(node.name.toUpperCase()) ?? null;
      return evalBuiltin(node.name, node.args, getCell, scopedEval);
    }
    if (node.type === "binop") {
      const l = scopedEval(node.left);
      if (typeof l === "string" && l.startsWith("#")) return l;
      const r = scopedEval(node.right);
      if (typeof r === "string" && r.startsWith("#")) return r;
      if (node.op === "&") return toString(l) + toString(r);
      const ln = toNumber(l);
      const rn = toNumber(r);
      switch (node.op) {
        case "+": return ln + rn;
        case "-": return ln - rn;
        case "*": return ln * rn;
        case "/": return rn === 0 ? "#DIV/0!" : ln / rn;
        case "^": return Math.pow(ln, rn);
        case "=": return l === r || ln === rn;
        case "<>": return l !== r && ln !== rn;
        case "<": return ln < rn;
        case ">": return ln > rn;
        case "<=": return ln <= rn;
        case ">=": return ln >= rn;
        default: return "#ERROR!";
      }
    }
    if (node.type === "unary") {
      const value = scopedEval(node.operand);
      // Propagate error values like the binop branch above (a bound var may be an error).
      if (typeof value === "string" && value.startsWith("#")) return value;
      if (node.op === "-") return -toNumber(value);
      if (node.op === "%") return toNumber(value) / 100;
      return value;
    }
    if (node.type === "paren") return scopedEval(node.expr);
    return evaluate(node, getCell);
  };
  return scopedEval(lambdaBody);
}

// ===== Array Formula Support =====

const ARRAY_FUNCTIONS = new Set(["SORT", "SORTBY", "FILTER", "UNIQUE", "SEQUENCE", "FLATTEN", "TRANSPOSE", "QUERY", "LET", "LAMBDA", "MAP", "REDUCE", "SCAN", "MAKEARRAY", "BYROW", "BYCOL", "TEXTSPLIT", "RANDARRAY", "TAKE", "DROP", "VSTACK", "HSTACK", "WRAPROWS", "WRAPCOLS", "TOCOL", "TOROW", "CHOOSECOLS", "CHOOSEROWS", "EXPAND", "XLOOKUP", "XMATCH", "ARRAYFORMULA", "SPLIT", "GROUPBY", "PIVOTBY", "MMULT", "MINVERSE", "FREQUENCY", "IMPORTRANGE"]);

/**
 * Aggregate a numeric list for GROUPBY/PIVOTBY using a spreadsheet aggregation name.
 * Delegates to pivotEngine.aggregate() for the shared set; MEDIAN and sample
 * STDEV/VAR (n-1 denominator) are handled locally since pivotEngine only exposes
 * population variants and has no median.
 */
function aggregateByName(nums: number[], aggName: string): number {
  if (nums.length === 0) return 0;
  const name = aggName.toUpperCase();
  switch (name) {
    case "MEDIAN": {
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = sorted.length >> 1;
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    case "STDEV":
    case "VAR": {
      // Sample (n-1) variants; pivotEngine's stddev/variance are population (n).
      if (nums.length < 2) return 0;
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      const ss = nums.reduce((a, b) => a + (b - avg) ** 2, 0) / (nums.length - 1);
      return name === "VAR" ? ss : Math.sqrt(ss);
    }
    default: {
      const map: Record<string, PivotAggregation> = {
        SUM: "sum",
        COUNT: "count",
        AVERAGE: "average",
        MIN: "min",
        MAX: "max",
        PRODUCT: "product",
        COUNTUNIQUE: "countDistinct",
        COUNTDISTINCT: "countDistinct",
        STDEVP: "stddev",
        VARP: "variance",
      };
      const agg = map[name];
      // Unknown aggregation → default to SUM (matches previous behavior).
      return pivotAggregate(nums, agg ?? "sum");
    }
  }
}

/** Evaluate array-returning functions. Returns 2D CellValue[][] */
function evalArrayBuiltin(
  name: string, args: ASTNode[], getCell: CellGetter, evalNode: (n: ASTNode) => CellValue
): CellValue[][] {
  // Helper: extract 2D array from a range
  function rangeToArray(node: ASTNode): CellValue[][] {
    if (node.type === "range") {
      const rows: CellValue[][] = [];
      const b = clampRange(node.start, node.end, node.sheetName);
      for (let r = b.r1; r <= b.r2; r++) {
        const row: CellValue[] = [];
        for (let c = b.c1; c <= b.c2; c++) {
          row.push(getCell(r, c, node.sheetName));
        }
        rows.push(row);
      }
      return rows;
    }
    // Named range
    if (node.type === "namedRange") {
      const resolved = _namedRangeResolver?.(node.name);
      if (!resolved) return [];
      const { range, sheetName } = resolved;
      const rows: CellValue[][] = [];
      const b = clampRange(range.start, range.end, sheetName);
      for (let r = b.r1; r <= b.r2; r++) {
        const row: CellValue[] = [];
        for (let c = b.c1; c <= b.c2; c++) {
          row.push(getCell(r, c, sheetName));
        }
        rows.push(row);
      }
      return rows;
    }
    // Single value
    return [[evalNode(node)]];
  }

  switch (name) {
    case "SORT": {
      // SORT(array, [sort_index], [sort_order], [by_col])
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      const sortIndex = args.length > 1 ? toNumber(evalNode(args[1])) - 1 : 0;
      const sortOrder = args.length > 2 ? toNumber(evalNode(args[2])) : 1; // 1=asc, -1=desc
      const sorted = [...data].sort((a, b) => {
        const av = a[sortIndex] ?? null;
        const bv = b[sortIndex] ?? null;
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        const an = typeof av === "number" ? av : NaN;
        const bn = typeof bv === "number" ? bv : NaN;
        if (!isNaN(an) && !isNaN(bn)) return (an - bn) * sortOrder;
        return String(av).localeCompare(String(bv)) * sortOrder;
      });
      return sorted;
    }

    case "SORTBY": {
      // SORTBY(array, by_array1, [sort_order1], [by_array2], [sort_order2], ...)
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      // Collect sort keys: pairs of (by_array, sort_order)
      const sortKeys: { by: CellValue[][]; order: number }[] = [];
      for (let i = 1; i < args.length; i += 2) {
        const byArr = rangeToArray(args[i]);
        const order = i + 1 < args.length ? toNumber(evalNode(args[i + 1])) : 1;
        sortKeys.push({ by: byArr, order });
      }
      const indices = data.map((_, i) => i);
      indices.sort((a, b) => {
        for (const key of sortKeys) {
          const av = key.by[a]?.[0] ?? null;
          const bv = key.by[b]?.[0] ?? null;
          if (av === null && bv === null) continue;
          if (av === null) return 1;
          if (bv === null) return -1;
          const an = typeof av === "number" ? av : NaN;
          const bn = typeof bv === "number" ? bv : NaN;
          let cmp: number;
          if (!isNaN(an) && !isNaN(bn)) {
            cmp = (an - bn) * key.order;
          } else {
            cmp = String(av).localeCompare(String(bv)) * key.order;
          }
          if (cmp !== 0) return cmp;
        }
        return 0;
      });
      return indices.map(i => data[i]);
    }

    case "FILTER": {
      // FILTER(array, include, [if_empty])
      const data = rangeToArray(args[0]);
      const include = rangeToArray(args[1]);
      const ifEmpty = args.length > 2 ? evalNode(args[2]) : "#CALC!";
      const filtered = data.filter((_, i) => {
        const val = include[i]?.[0];
        return val === true || (typeof val === "number" && val !== 0);
      });
      if (filtered.length === 0) return [[ifEmpty]];
      return filtered;
    }

    case "UNIQUE": {
      // UNIQUE(array, [by_col], [exactly_once])
      const data = rangeToArray(args[0]);
      const exactlyOnce = args.length > 2 ? !!evalNode(args[2]) : false;
      const seen = new Map<string, { row: CellValue[]; count: number }>();
      for (const row of data) {
        const key = JSON.stringify(row);
        const entry = seen.get(key);
        if (entry) {
          entry.count++;
        } else {
          seen.set(key, { row, count: 1 });
        }
      }
      const result: CellValue[][] = [];
      for (const [, entry] of seen) {
        if (exactlyOnce && entry.count > 1) continue;
        result.push(entry.row);
      }
      return result.length > 0 ? result : [[null]];
    }

    case "SEQUENCE": {
      // SEQUENCE(rows, [cols], [start], [step])
      const rows = Math.max(1, toNumber(evalNode(args[0])));
      const cols = args.length > 1 ? Math.max(1, toNumber(evalNode(args[1]))) : 1;
      const start = args.length > 2 ? toNumber(evalNode(args[2])) : 1;
      const step = args.length > 3 ? toNumber(evalNode(args[3])) : 1;
      const result: CellValue[][] = [];
      let val = start;
      for (let r = 0; r < rows; r++) {
        const row: CellValue[] = [];
        for (let c = 0; c < cols; c++) {
          row.push(val);
          val += step;
        }
        result.push(row);
      }
      return result;
    }

    case "FLATTEN": {
      // FLATTEN(array) — flatten to single column
      const data = rangeToArray(args[0]);
      return data.flatMap(row => row.map(v => [v]));
    }

    case "TRANSPOSE": {
      // TRANSPOSE(array) — swap rows and columns
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      const maxCols = Math.max(...data.map(r => r.length));
      const result: CellValue[][] = [];
      for (let c = 0; c < maxCols; c++) {
        const row: CellValue[] = [];
        for (let r = 0; r < data.length; r++) {
          row.push(data[r][c] ?? null);
        }
        result.push(row);
      }
      return result;
    }

    case "QUERY": {
      // QUERY(data, query_string, [headers])
      // SQL-like: SELECT A,B WHERE C > 5 ORDER BY A DESC LIMIT 10
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [[null]];
      const queryStr = args.length > 1 ? toString(evalNode(args[1])) : "SELECT *";
      const hasHeaders = args.length > 2 ? !!evalNode(args[2]) : true;

      const headerRow = hasHeaders ? data[0] : null;
      const bodyRows = hasHeaders ? data.slice(1) : data;
      const numCols = data[0]?.length ?? 0;

      // Parse query string
      const upper = queryStr.toUpperCase();
      const selectMatch = upper.match(/SELECT\s+(.*?)(?:\s+WHERE\s+|\s+ORDER\s+BY\s+|\s+LIMIT\s+|$)/);
      const whereMatch = upper.match(/WHERE\s+(.*?)(?:\s+ORDER\s+BY\s+|\s+LIMIT\s+|$)/);
      const orderMatch = upper.match(/ORDER\s+BY\s+(.*?)(?:\s+LIMIT\s+|$)/);
      const limitMatch = upper.match(/LIMIT\s+(\d+)/);

      // Helper: column letter to index (A=0, B=1, ..., Z=25)
      function colLetterToIndex(letter: string): number {
        const ch = letter.toUpperCase().charCodeAt(0);
        return ch - 65; // A=0
      }

      // Parse SELECT columns
      let selectedCols: number[];
      const selectClause = selectMatch?.[1]?.trim() ?? "*";
      if (selectClause === "*") {
        selectedCols = Array.from({ length: numCols }, (_, i) => i);
      } else {
        selectedCols = selectClause.split(",").map((s) => {
          const trimmed = s.trim();
          // Could be column letter (A, B, C) or aggregate (SUM(A), COUNT(B), etc.)
          const aggMatch = trimmed.match(/^(SUM|AVG|COUNT|MAX|MIN)\s*\(\s*([A-Z])\s*\)$/i);
          if (aggMatch) return colLetterToIndex(aggMatch[2]);
          if (/^[A-Z]$/i.test(trimmed)) return colLetterToIndex(trimmed);
          const num = parseInt(trimmed, 10);
          return isNaN(num) ? 0 : num - 1;
        });
      }

      // Parse WHERE conditions
      let filteredRows = bodyRows;
      if (whereMatch) {
        const whereParts = whereMatch[1].trim();
        // Support: ColLetter operator value, AND/OR chains
        const conditions = whereParts.split(/\s+AND\s+/i).map((part) => {
          const m = part.trim().match(/^([A-Z])\s*(>=|<=|!=|<>|>|<|=|CONTAINS|LIKE)\s*(.+)$/i);
          if (!m) return null;
          const col = colLetterToIndex(m[1]);
          const op = m[2].toUpperCase();
          let val: CellValue = m[3].trim();
          // Remove quotes from string values
          if ((val as string).startsWith("'") || (val as string).startsWith('"')) {
            val = (val as string).slice(1, -1);
          } else {
            const num = parseFloat(val as string);
            if (!isNaN(num)) val = num;
          }
          return { col, op, val };
        }).filter(Boolean) as { col: number; op: string; val: CellValue }[];

        filteredRows = bodyRows.filter((row) => {
          return conditions.every(({ col, op, val }) => {
            const cellVal = row[col] ?? null;
            if (cellVal === null) return false;
            const numCell = typeof cellVal === "number" ? cellVal : parseFloat(String(cellVal));
            const numVal = typeof val === "number" ? val : parseFloat(String(val));
            switch (op) {
              case ">": return !isNaN(numCell) && !isNaN(numVal) && numCell > numVal;
              case "<": return !isNaN(numCell) && !isNaN(numVal) && numCell < numVal;
              case ">=": return !isNaN(numCell) && !isNaN(numVal) && numCell >= numVal;
              case "<=": return !isNaN(numCell) && !isNaN(numVal) && numCell <= numVal;
              case "=": return cellVal === val || (!isNaN(numCell) && !isNaN(numVal) && numCell === numVal);
              case "!=": case "<>": return cellVal !== val;
              case "CONTAINS": return String(cellVal).toLowerCase().includes(String(val).toLowerCase());
              case "LIKE": {
                const pattern = String(val).replace(/%/g, ".*").replace(/_/g, ".");
                return new RegExp("^" + pattern + "$", "i").test(String(cellVal));
              }
              default: return true;
            }
          });
        });
      }

      // Parse ORDER BY
      if (orderMatch) {
        const orderParts = orderMatch[1].trim().split(",");
        const sortSpecs = orderParts.map((part) => {
          const m = part.trim().match(/^([A-Z])\s*(ASC|DESC)?$/i);
          if (!m) return { col: 0, desc: false };
          return { col: colLetterToIndex(m[1]), desc: (m[2] ?? "").toUpperCase() === "DESC" };
        });
        filteredRows = [...filteredRows].sort((a, b) => {
          for (const spec of sortSpecs) {
            const av = a[spec.col] ?? null;
            const bv = b[spec.col] ?? null;
            if (av === bv) continue;
            if (av === null) return 1;
            if (bv === null) return -1;
            const an = typeof av === "number" ? av : NaN;
            const bn = typeof bv === "number" ? bv : NaN;
            let cmp: number;
            if (!isNaN(an) && !isNaN(bn)) cmp = an - bn;
            else cmp = String(av).localeCompare(String(bv));
            if (cmp !== 0) return spec.desc ? -cmp : cmp;
          }
          return 0;
        });
      }

      // Apply LIMIT
      if (limitMatch) {
        const limit = parseInt(limitMatch[1], 10);
        if (!isNaN(limit) && limit > 0) filteredRows = filteredRows.slice(0, limit);
      }

      // Project selected columns
      const resultRows = filteredRows.map((row) => selectedCols.map((c) => row[c] ?? null));

      // Prepend header row if data had headers
      if (headerRow && resultRows.length > 0) {
        const headerProjected = selectedCols.map((c) => headerRow[c] ?? null);
        return [headerProjected, ...resultRows];
      }

      return resultRows.length > 0 ? resultRows : [[null]];
    }

    case "LET": {
      // LET(name1, value1, name2, value2, ..., expression)
      // Must have odd number of args >= 3 (pairs + final expression)
      if (args.length < 3 || args.length % 2 === 0) return [["#VALUE!"]];
      // Build scope: evaluate value exprs (earlier bindings visible) and bind to name nodes.
      // Uses the SAME recursive scoped evaluator as the scalar path so a top-level
      // LET(x,5,x*2) computes 10 instead of resolving x as a named range → #NAME?.
      const scope = new Map<string, ASTNode | (() => CellValue)>();
      for (let i = 0; i < args.length - 1; i += 2) {
        const nameNode = args[i];
        const varName = nameNode.type === "namedRange" ? nameNode.name :
                        nameNode.type === "cell" ? String.fromCharCode(65 + nameNode.col) + (nameNode.row + 1) :
                        null;
        if (!varName) return [["#NAME?"]];
        bindLetLazy(scope, varName.toUpperCase(), args[i + 1], getCell, evalNode);
      }
      return [[evalNodeWithScope(args[args.length - 1], scope, getCell, evalNode)]];
    }

    case "LAMBDA": {
      // LAMBDA(param1, param2, ..., body) — returns a placeholder
      // LAMBDAs are typically used inside MAP/REDUCE/BYROW/BYCOL
      // Standalone LAMBDA returns #CALC! since it needs to be called
      return [["#CALC!"]];
    }

    case "MAP": {
      // MAP(array, lambda)
      // Apply lambda to each element of array
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      const lambdaNode = args[args.length - 1];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return [["#CALC!"]];
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const arrays = args.slice(0, -1).map(rangeToArray);
      const rowCount = Math.max(...arrays.map((array) => array.length), 0);
      const colCount = Math.max(...arrays.map((array) => array.reduce((max, row) => Math.max(max, row.length), 0)), 0);
      const paramNames = lambdaParams.map((param, index) =>
        param.type === "namedRange" ? param.name.toUpperCase() : `X${index + 1}`,
      );
      const result: CellValue[][] = [];
      for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
        const resultRow: CellValue[] = [];
        for (let colIndex = 0; colIndex < colCount; colIndex++) {
          const cellValues = arrays.map((array) => array[rowIndex]?.[colIndex] ?? null);
          // Create scoped evaluation that binds lambda param to current value
          const scopedGetCell: CellGetter = (r, c, s) => getCell(r, c, s);
          const scopedEval = (n: ASTNode): CellValue => {
            if (n.type === "namedRange") {
              const index = paramNames.indexOf(n.name.toUpperCase());
              if (index >= 0) return cellValues[index];
            }
            if (n.type === "function") return evalBuiltin(n.name, n.args, scopedGetCell, scopedEval);
            if (n.type === "binop") {
              const l = scopedEval(n.left);
              const r = scopedEval(n.right);
              switch (n.op) {
                case "+": return toNumber(l) + toNumber(r);
                case "-": return toNumber(l) - toNumber(r);
                case "*": return toNumber(l) * toNumber(r);
                case "/": { const d = toNumber(r); return d === 0 ? "#DIV/0!" : toNumber(l) / d; }
                case "^": return Math.pow(toNumber(l), toNumber(r));
                case "&": return String(l ?? "") + String(r ?? "");
                case ">": return toNumber(l) > toNumber(r);
                case "<": return toNumber(l) < toNumber(r);
                case ">=": return toNumber(l) >= toNumber(r);
                case "<=": return toNumber(l) <= toNumber(r);
                case "=": return l === r;
                case "<>": return l !== r;
                default: return "#ERROR!";
              }
            }
            if (n.type === "unary" && n.op === "-") return -toNumber(scopedEval(n.operand));
            if (n.type === "paren") return scopedEval(n.expr);
            return evaluate(n, getCell);
          };
          resultRow.push(scopedEval(lambdaBody));
        }
        result.push(resultRow);
      }
      return result;
    }

    case "REDUCE": {
      // REDUCE(initial_value, array, lambda)
      const initial = evalNode(args[0]);
      const data = rangeToArray(args[1]);
      const lambdaNode = args[2];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return [[typeof initial === "number" ? initial : 0]];
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const accName = lambdaParams[0]?.type === "namedRange" ? lambdaParams[0].name.toUpperCase() : "ACC";
      const valName = lambdaParams[1]?.type === "namedRange" ? lambdaParams[1].name.toUpperCase() : "VAL";

      let accumulator: CellValue = initial;
      for (const row of data) {
        for (const cellVal of row) {
          const scopedEval = (n: ASTNode): CellValue => {
            if (n.type === "namedRange") {
              if (n.name.toUpperCase() === accName) return accumulator;
              if (n.name.toUpperCase() === valName) return cellVal;
            }
            if (n.type === "binop") {
              const l = scopedEval(n.left);
              const r = scopedEval(n.right);
              switch (n.op) {
                case "+": return toNumber(l) + toNumber(r);
                case "-": return toNumber(l) - toNumber(r);
                case "*": return toNumber(l) * toNumber(r);
                case "/": { const d = toNumber(r); return d === 0 ? "#DIV/0!" : toNumber(l) / d; }
                default: return evaluate(n, getCell);
              }
            }
            if (n.type === "paren") return scopedEval(n.expr);
            if (n.type === "unary" && n.op === "-") return -toNumber(scopedEval(n.operand));
            return evaluate(n, getCell);
          };
          accumulator = scopedEval(lambdaBody);
        }
      }
      return [[accumulator]];
    }

    case "SCAN": {
      // SCAN(initial_value, array, lambda) — like REDUCE but returns intermediate results
      const initial = evalNode(args[0]);
      const data = rangeToArray(args[1]);
      const lambdaNode = args[2];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return [[initial]];
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const accName = lambdaParams[0]?.type === "namedRange" ? lambdaParams[0].name.toUpperCase() : "ACC";
      const valName = lambdaParams[1]?.type === "namedRange" ? lambdaParams[1].name.toUpperCase() : "VAL";

      let accumulator: CellValue = initial;
      const result: CellValue[][] = [];
      for (const row of data) {
        const resultRow: CellValue[] = [];
        for (const cellVal of row) {
          const scopedEval = (n: ASTNode): CellValue => {
            if (n.type === "namedRange") {
              if (n.name.toUpperCase() === accName) return accumulator;
              if (n.name.toUpperCase() === valName) return cellVal;
            }
            if (n.type === "binop") {
              const l = scopedEval(n.left);
              const r = scopedEval(n.right);
              switch (n.op) {
                case "+": return toNumber(l) + toNumber(r);
                case "*": return toNumber(l) * toNumber(r);
                default: return evaluate(n, getCell);
              }
            }
            if (n.type === "paren") return scopedEval(n.expr);
            return evaluate(n, getCell);
          };
          accumulator = scopedEval(lambdaBody);
          resultRow.push(accumulator);
        }
        result.push(resultRow);
      }
      return result;
    }

    case "MAKEARRAY": {
      // MAKEARRAY(rows, cols, lambda)
      const rows = Math.max(1, toNumber(evalNode(args[0])));
      const cols = Math.max(1, toNumber(evalNode(args[1])));
      const lambdaNode = args[2];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return [Array(cols).fill(0)];
      }
      const lambdaParams = lambdaNode.args.slice(0, -1);
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const rowName = lambdaParams[0]?.type === "namedRange" ? lambdaParams[0].name.toUpperCase() : "R";
      const colName = lambdaParams[1]?.type === "namedRange" ? lambdaParams[1].name.toUpperCase() : "C";

      const result: CellValue[][] = [];
      for (let r = 1; r <= rows; r++) {
        const resultRow: CellValue[] = [];
        for (let c = 1; c <= cols; c++) {
          const scopedEval = (n: ASTNode): CellValue => {
            if (n.type === "namedRange") {
              if (n.name.toUpperCase() === rowName) return r;
              if (n.name.toUpperCase() === colName) return c;
            }
            if (n.type === "binop") {
              const l = scopedEval(n.left);
              const rv = scopedEval(n.right);
              switch (n.op) {
                case "+": return toNumber(l) + toNumber(rv);
                case "*": return toNumber(l) * toNumber(rv);
                case "-": return toNumber(l) - toNumber(rv);
                default: return evaluate(n, getCell);
              }
            }
            if (n.type === "paren") return scopedEval(n.expr);
            return evaluate(n, getCell);
          };
          resultRow.push(scopedEval(lambdaBody));
        }
        result.push(resultRow);
      }
      return result;
    }

    case "BYROW": {
      // BYROW(array, lambda) — apply lambda to each row, return column vector
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      const lambdaNode = args[1];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return data.map(row => [row[0] ?? null]);
      }
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      // Lambda receives a row as a 1D array
      const result: CellValue[][] = [];
      for (const row of data) {
        // For BYROW, the lambda param refers to the entire row
        // We need to support SUM(row), COUNT(row), etc.
        // Simple approach: if body is a function call, pass row values
        if (lambdaBody.type === "function") {
          // Calculate aggregate over row
          const fnName = lambdaBody.name.toUpperCase();
          let val: CellValue;
          const nums = row.filter(v => typeof v === "number") as number[];
          switch (fnName) {
            case "SUM": val = nums.reduce((a, b) => a + b, 0); break;
            case "AVERAGE": val = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0; break;
            case "MAX": val = nums.length > 0 ? Math.max(...nums) : 0; break;
            case "MIN": val = nums.length > 0 ? Math.min(...nums) : 0; break;
            case "COUNT": val = nums.length; break;
            case "PRODUCT": val = nums.length > 0 ? nums.reduce((a, b) => a * b, 1) : 0; break;
            default: val = row[0] ?? null;
          }
          result.push([val]);
        } else {
          result.push([row[0] ?? null]);
        }
      }
      return result;
    }

    case "BYCOL": {
      // BYCOL(array, lambda) — apply lambda to each column, return row vector
      const data = rangeToArray(args[0]);
      if (data.length === 0) return [];
      const lambdaNode = args[1];
      if (!lambdaNode || lambdaNode.type !== "function" || lambdaNode.name !== "LAMBDA") {
        return [data[0]?.map(() => null) ?? []];
      }
      const lambdaBody = lambdaNode.args[lambdaNode.args.length - 1];
      const numCols = data[0]?.length ?? 0;
      const resultRow: CellValue[] = [];
      for (let c = 0; c < numCols; c++) {
        const colVals = data.map(row => row[c]);
        if (lambdaBody.type === "function") {
          const fnName = lambdaBody.name.toUpperCase();
          const nums = colVals.filter(v => typeof v === "number") as number[];
          switch (fnName) {
            case "SUM": resultRow.push(nums.reduce((a, b) => a + b, 0)); break;
            case "AVERAGE": resultRow.push(nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0); break;
            case "MAX": resultRow.push(nums.length > 0 ? Math.max(...nums) : 0); break;
            case "MIN": resultRow.push(nums.length > 0 ? Math.min(...nums) : 0); break;
            case "COUNT": resultRow.push(nums.length); break;
            default: resultRow.push(colVals[0] ?? null);
          }
        } else {
          resultRow.push(colVals[0] ?? null);
        }
      }
      return [resultRow];
    }

    // ===== Current-gen Array Manipulation Functions =====

    case "TEXTSPLIT": {
      // TEXTSPLIT(text, col_delimiter, [row_delimiter])
      const text = String(evalNode(args[0]) ?? "");
      const colDelim = String(evalNode(args[1]) ?? ",");
      const rowDelim = args[2] ? String(evalNode(args[2])) : null;
      if (rowDelim) {
        return text.split(rowDelim).map(row => row.split(colDelim));
      }
      return [text.split(colDelim)];
    }

    case "RANDARRAY": {
      // RANDARRAY([rows], [cols], [min], [max], [integer])
      const rows = Math.max(1, Number(evalNode(args[0]) ?? 1));
      const cols = Math.max(1, Number(evalNode(args[1]) ?? 1));
      const min = Number(evalNode(args[2]) ?? 0);
      const max = Number(evalNode(args[3]) ?? 1);
      const isInt = Boolean(evalNode(args[4]) ?? false);
      const result: CellValue[][] = [];
      for (let r = 0; r < rows; r++) {
        const row: CellValue[] = [];
        for (let c = 0; c < cols; c++) {
          const val = Math.random() * (max - min) + min;
          row.push(isInt ? Math.floor(val) : val);
        }
        result.push(row);
      }
      return result;
    }

    case "TAKE": {
      // TAKE(array, [rows], [cols]) — take first/last N rows/cols
      const data = rangeToArray(args[0]);
      const rowCount = args[1] ? Number(evalNode(args[1])) : data.length;
      const colCount = args[2] ? Number(evalNode(args[2])) : (data[0]?.length ?? 0);
      if (data.length === 0) return [];
      const rSlice = rowCount >= 0 ? data.slice(0, rowCount) : data.slice(rowCount);
      return rSlice.map(row => colCount >= 0 ? row.slice(0, colCount) : row.slice(colCount));
    }

    case "DROP": {
      // DROP(array, [rows], [cols]) — drop first/last N rows/cols
      const data = rangeToArray(args[0]);
      const rowDrop = args[1] ? Number(evalNode(args[1])) : 0;
      const colDrop = args[2] ? Number(evalNode(args[2])) : 0;
      if (data.length === 0) return [];
      const rSlice = rowDrop >= 0 ? data.slice(rowDrop) : data.slice(0, data.length + rowDrop);
      return rSlice.map(row => colDrop >= 0 ? row.slice(colDrop) : row.slice(0, row.length + colDrop));
    }

    case "VSTACK": {
      // VSTACK(array1, array2, ...) — stack arrays vertically
      const result: CellValue[][] = [];
      for (const arg of args) {
        const data = rangeToArray(arg);
        for (const d of data) result.push(d);
      }
      return result;
    }

    case "HSTACK": {
      // HSTACK(array1, array2, ...) — stack arrays horizontally
      const arrays = args.map(a => rangeToArray(a));
      const maxRows = Math.max(...arrays.map(a => a.length));
      const result: CellValue[][] = [];
      for (let r = 0; r < maxRows; r++) {
        const row: CellValue[] = [];
        for (const arr of arrays) {
          const srcRow = arr[r] ?? [];
          for (const v of srcRow) row.push(v);
        }
        result.push(row);
      }
      return result;
    }

    case "WRAPROWS": {
      // WRAPROWS(vector, wrap_count, [pad_with])
      const data = rangeToArray(args[0]);
      const flat = data.flat();
      const wrapCount = Math.max(1, Number(evalNode(args[1]) ?? 1));
      const padWith = args[2] !== undefined ? evalNode(args[2]) : "#N/A";
      const result: CellValue[][] = [];
      for (let i = 0; i < flat.length; i += wrapCount) {
        const row = flat.slice(i, i + wrapCount);
        while (row.length < wrapCount) row.push(padWith);
        result.push(row);
      }
      return result;
    }

    case "WRAPCOLS": {
      // WRAPCOLS(vector, wrap_count, [pad_with])
      const data = rangeToArray(args[0]);
      const flat = data.flat();
      const wrapCount = Math.max(1, Number(evalNode(args[1]) ?? 1));
      const padWith = args[2] !== undefined ? evalNode(args[2]) : "#N/A";
      const numCols = Math.ceil(flat.length / wrapCount);
      const result: CellValue[][] = Array.from({ length: wrapCount }, () => []);
      for (let c = 0; c < numCols; c++) {
        for (let r = 0; r < wrapCount; r++) {
          const idx = c * wrapCount + r;
          result[r].push(idx < flat.length ? flat[idx] : padWith);
        }
      }
      return result;
    }

    case "TOCOL": {
      // TOCOL(array, [ignore], [scan_by_column])
      const data = rangeToArray(args[0]);
      const ignore = Number(evalNode(args[1]) ?? 0);
      const byCol = Boolean(evalNode(args[2]) ?? false);
      const flat: CellValue[] = [];
      if (byCol) {
        const numCols = data[0]?.length ?? 0;
        for (let c = 0; c < numCols; c++) {
          for (const row of data) flat.push(row[c]);
        }
      } else {
        for (const row of data) for (const v of row) flat.push(v);
      }
      const filtered = ignore === 0 ? flat :
        ignore === 1 ? flat.filter(v => v !== "" && v !== null) :
        ignore === 2 ? flat.filter(v => typeof v !== "string" || !String(v).startsWith("#")) :
        ignore === 3 ? flat.filter(v => (v !== "" && v !== null) && (typeof v !== "string" || !String(v).startsWith("#"))) : flat;
      return filtered.map(v => [v]);
    }

    case "TOROW": {
      // TOROW(array, [ignore], [scan_by_column])
      const data = rangeToArray(args[0]);
      const ignore = Number(evalNode(args[1]) ?? 0);
      const byCol = Boolean(evalNode(args[2]) ?? false);
      const flat: CellValue[] = [];
      if (byCol) {
        const numCols = data[0]?.length ?? 0;
        for (let c = 0; c < numCols; c++) {
          for (const row of data) flat.push(row[c]);
        }
      } else {
        for (const row of data) for (const v of row) flat.push(v);
      }
      const filtered = ignore === 0 ? flat :
        ignore === 1 ? flat.filter(v => v !== "" && v !== null) :
        ignore === 2 ? flat.filter(v => typeof v !== "string" || !String(v).startsWith("#")) :
        ignore === 3 ? flat.filter(v => (v !== "" && v !== null) && (typeof v !== "string" || !String(v).startsWith("#"))) : flat;
      return [filtered];
    }

    case "CHOOSECOLS": {
      // CHOOSECOLS(array, col_num1, col_num2, ...)
      const data = rangeToArray(args[0]);
      const colNums = args.slice(1).map(a => Number(evalNode(a)));
      return data.map(row => colNums.map(c => {
        const idx = c > 0 ? c - 1 : row.length + c;
        return row[idx] ?? null;
      }));
    }

    case "CHOOSEROWS": {
      // CHOOSEROWS(array, row_num1, row_num2, ...)
      const data = rangeToArray(args[0]);
      const rowNums = args.slice(1).map(a => Number(evalNode(a)));
      return rowNums.map(r => {
        const idx = r > 0 ? r - 1 : data.length + r;
        return data[idx] ?? [];
      });
    }

    case "ISFORMULA": {
      // ISFORMULA returns true/false for a cell reference
      if (args.length > 0 && _formulaChecker) {
        const arg = args[0];
        if (arg.type === "cell") return [[_formulaChecker(arg.row, arg.col, arg.sheetName)]];
        if (arg.type === "range") {
          const result: CellValue[][] = [];
          for (let r = arg.start.row; r <= arg.end.row; r++) {
            const row: CellValue[] = [];
            for (let c = arg.start.col; c <= arg.end.col; c++) {
              row.push(_formulaChecker(r, c));
            }
            result.push(row);
          }
          return result;
        }
      }
      return [[false]];
    }

    case "EXPAND": {
      // EXPAND(array, rows, cols, [pad_with])
      const data = rangeToArray(args[0]);
      const targetRows = Math.max(1, toNumber(evalNode(args[1])));
      const targetCols = args.length > 2 ? Math.max(1, toNumber(evalNode(args[2]))) : (data[0]?.length ?? 1);
      const padWith = args.length > 3 ? evalNode(args[3]) : "#N/A";
      return evalExpand(data, targetRows, targetCols, padWith);
    }

    case "XLOOKUP": {
      // XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])
      const lookupVal = evalNode(args[0]);
      const lookupArr = rangeToArray(args[1]);
      const returnArr = rangeToArray(args[2]);
      const ifNotFound = args.length > 3 ? evalNode(args[3]) : "#N/A";
      const matchMode = args.length > 4 ? toNumber(evalNode(args[4])) : 0;
      const searchMode = args.length > 5 ? toNumber(evalNode(args[5])) : 1;
      return evalXLOOKUPArray(lookupVal, lookupArr, returnArr, ifNotFound, matchMode, searchMode);
    }

    case "XMATCH": {
      // XMATCH(lookup_value, lookup_array, [match_mode], [search_mode])
      const lookupVal = evalNode(args[0]);
      const lookupArr = rangeToArray(args[1]);
      const matchMode = args.length > 2 ? toNumber(evalNode(args[2])) : 0;
      const searchMode = args.length > 3 ? toNumber(evalNode(args[3])) : 1;
      return evalXMATCHArray(lookupVal, lookupArr, matchMode, searchMode);
    }

    case "ARRAYFORMULA": {
      // ARRAYFORMULA(expression) — spill-array compatibility
      // Evaluates the expression; if it produces a range, returns it as an array.
      // In FluxSheets, dynamic arrays spill automatically, so this is essentially
      // a pass-through that ensures the result is treated as an array.
      if (args.length < 1) return [["#VALUE!"]];
      const inner = args[0];
      // If the inner expression is itself an array function, delegate
      if (inner.type === "function" && ARRAY_FUNCTIONS.has(inner.name)) {
        return evalArrayBuiltin(inner.name, inner.args, getCell, evalNode);
      }
      // If it's a range reference, return the range as a 2D array
      const rangeResult = rangeToArray(inner);
      if (rangeResult.length > 0) return rangeResult;
      // Scalar fallback
      const val = evalNode(inner);
      return [[val]];
    }

    // ─── IMPORTRANGE: import a range from another LOCAL .fxs workbook ───
    case "IMPORTRANGE": {
      // IMPORTRANGE(source, range) — source is a local / workspace-relative path to a .fxs file;
      // range is an A1 range, optionally 'Sheet'!A1:B10. This is a CONFINED-filesystem import,
      // NOT a network fetch (no URL/http path — that SSRF surface is deliberately avoided). The
      // async handler reads the file via the confined fs command, parses it, resolves the sheet +
      // range, and returns a JSON-encoded 2-D array; we decode and spill it. #GETTING_DATA while
      // the read is pending; #REF!/#VALUE! propagate on a bad range / unreadable / malformed file.
      if (args.length < 2) return [["#N/A"]];
      const source = toString(evalNode(args[0]));
      const range = toString(evalNode(args[1]));
      if (!source || !range) return [["#VALUE!"]];
      if (_importRangeHandler) {
        const result = _importRangeHandler(source, range);
        if (result !== null) {
          // Error sentinel (bare "#..."), or a JSON-encoded 2-D array (a JSON payload starts with "[").
          if (typeof result === "string" && result.startsWith("#")) return [[result]];
          try {
            const decoded = JSON.parse(String(result));
            if (Array.isArray(decoded) && decoded.length > 0 && decoded.every((row) => Array.isArray(row))) {
              return decoded as CellValue[][];
            }
            return [["#REF!"]];
          } catch {
            return [["#REF!"]];
          }
        }
      }
      return [["#GETTING_DATA"]];
    }

    // ─── SPLIT spill horizontally ────────
    case "SPLIT": {
      const text = toString(evalNode(args[0]));
      const delim = toString(evalNode(args[1]));
      const splitByEach = args[2] ? Boolean(evalNode(args[2])) : true;
      const removeEmpty = args[3] ? Boolean(evalNode(args[3])) : true;
      let parts: string[];
      if (splitByEach) {
        const delimChars = delim.split("");
        const rx = new RegExp("[" + delimChars.map(c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("") + "]");
        parts = text.split(rx);
      } else {
        parts = text.split(delim);
      }
      if (removeEmpty) parts = parts.filter(p => p !== "");
      return [parts]; // 1D horizontal spill
    }

    // ─── GROUPBY ────────────────────────────────────────
    case "GROUPBY": {
      const rowFieldsRaw = rangeToArray(args[0]);
      const valuesRaw = rangeToArray(args[1]);
      const aggFnName2 = toString(evalNode(args[2])).toUpperCase();
      const fieldHeaders2 = args[3] !== undefined ? toNumber(evalNode(args[3])) : 1;
      // total_depth: 0 = no totals (default), >0 = append a grand-total row over all groups.
      const totalDepth2 = args[4] !== undefined ? toNumber(evalNode(args[4])) : 0;
      const rowFields2: CellValue[] = [];
      const values2: CellValue[] = [];
      if (Array.isArray(rowFieldsRaw)) (rowFieldsRaw as CellValue[][]).forEach(r => r.forEach(c => rowFields2.push(c)));
      else rowFields2.push(rowFieldsRaw);
      if (Array.isArray(valuesRaw)) (valuesRaw as CellValue[][]).forEach(r => r.forEach(c => values2.push(c)));
      else values2.push(valuesRaw);
      const groups2 = new Map<string, number[]>();
      const allNums2: number[] = [];
      const startIdx2 = fieldHeaders2 >= 1 ? 1 : 0;
      const headerRow2 = fieldHeaders2 >= 1 ? rowFields2[0] : null;
      for (let i = startIdx2; i < rowFields2.length; i++) {
        const key2 = toString(rowFields2[i]);
        if (!groups2.has(key2)) groups2.set(key2, []);
        const val2 = typeof values2[i] === "number" ? values2[i] as number : 0;
        groups2.get(key2)!.push(val2);
        allNums2.push(val2);
      }
      const result2: CellValue[][] = [];
      if (headerRow2 !== null) result2.push([headerRow2, aggFnName2]);
      for (const [k2, nums2] of groups2) result2.push([k2, aggregateByName(nums2, aggFnName2)]);
      if (totalDepth2 > 0) result2.push(["Total", aggregateByName(allNums2, aggFnName2)]);
      return result2;
    }

    // ─── PIVOTBY ────────────────────────────────────────
    case "PIVOTBY": {
      const rowFieldsRaw3 = rangeToArray(args[0]);
      const colFieldsRaw3 = rangeToArray(args[1]);
      const valuesRaw3 = rangeToArray(args[2]);
      const aggFnName3 = toString(evalNode(args[3])).toUpperCase();
      const fieldHeaders3 = args[4] !== undefined ? toNumber(evalNode(args[4])) : 1;
      const rowFields3: CellValue[] = [];
      const colFields3: CellValue[] = [];
      const values3: CellValue[] = [];
      if (Array.isArray(rowFieldsRaw3)) (rowFieldsRaw3 as CellValue[][]).forEach(r => r.forEach(c => rowFields3.push(c)));
      else rowFields3.push(rowFieldsRaw3);
      if (Array.isArray(colFieldsRaw3)) (colFieldsRaw3 as CellValue[][]).forEach(r => r.forEach(c => colFields3.push(c)));
      else colFields3.push(colFieldsRaw3);
      if (Array.isArray(valuesRaw3)) (valuesRaw3 as CellValue[][]).forEach(r => r.forEach(c => values3.push(c)));
      else values3.push(valuesRaw3);
      const startIdx3 = fieldHeaders3 >= 1 ? 1 : 0;
      const rowHdr3 = fieldHeaders3 >= 1 ? rowFields3[0] : null;
      const colHdr3 = fieldHeaders3 >= 1 ? colFields3[0] : null;
      const groupData3 = new Map<string, Map<string, number[]>>();
      const allCols3 = new Set<string>();
      for (let i = startIdx3; i < rowFields3.length; i++) {
        const rk3 = toString(rowFields3[i]);
        const ck3 = toString(colFields3[i] ?? "");
        const val3 = typeof values3[i] === "number" ? values3[i] as number : 0;
        allCols3.add(ck3);
        if (!groupData3.has(rk3)) groupData3.set(rk3, new Map());
        const colMap3 = groupData3.get(rk3)!;
        if (!colMap3.has(ck3)) colMap3.set(ck3, []);
        colMap3.get(ck3)!.push(val3);
      }
      const colKeys3 = Array.from(allCols3);
      const result3: CellValue[][] = [];
      if (rowHdr3 !== null) result3.push([rowHdr3, colHdr3, ...colKeys3]);
      for (const [rk3, colMap3] of groupData3) {
        const row3: CellValue[] = [rk3];
        for (const ck3 of colKeys3) row3.push(aggregateByName(colMap3.get(ck3) ?? [], aggFnName3));
        result3.push(row3);
      }
      return result3;
    }

    case "MMULT": {
      // Full matrix multiplication: [r1×c1] × [r2×c2] where c1===r2, result is [r1×c2]
      const A = rangeToArray(args[0]).map(r => r.map(toNumber));
      const B = rangeToArray(args[1]).map(r => r.map(toNumber));
      const r1 = A.length, c1 = A[0]?.length ?? 0;
      const r2 = B.length, c2 = B[0]?.length ?? 0;
      if (c1 !== r2 || r1 === 0 || c2 === 0) return [["#VALUE!"]];
      const result: CellValue[][] = [];
      for (let i = 0; i < r1; i++) {
        const row: CellValue[] = [];
        for (let j = 0; j < c2; j++) {
          let s = 0;
          for (let k = 0; k < c1; k++) s += A[i][k] * B[k][j];
          row.push(s);
        }
        result.push(row);
      }
      return result;
    }

    case "MINVERSE": {
      // Matrix inverse via Gauss-Jordan elimination
      const M = rangeToArray(args[0]).map(r => r.map(toNumber));
      const n = M.length;
      if (n === 0 || M.some(r => r.length !== n)) return [["#VALUE!"]];
      // Augment [M|I]
      const aug: number[][] = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
      for (let col = 0; col < n; col++) {
        // Pivot
        let maxRow = col;
        for (let row = col + 1; row < n; row++) {
          if (Math.abs(aug[row][col]) > Math.abs(aug[maxRow][col])) maxRow = row;
        }
        [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];
        const pivot = aug[col][col];
        if (Math.abs(pivot) < 1e-15) return [["#NUM!"]]; // singular
        for (let j = 0; j < 2 * n; j++) aug[col][j] /= pivot;
        for (let row = 0; row < n; row++) {
          if (row === col) continue;
          const factor = aug[row][col];
          for (let j = 0; j < 2 * n; j++) aug[row][j] -= factor * aug[col][j];
        }
      }
      return aug.map(r => r.slice(n)) as CellValue[][];
    }

    case "FREQUENCY": {
      // FREQUENCY(data_array, bins_array) — returns array of counts
      const dataVals = rangeToArray(args[0]).flat().map(toNumber).filter(v => !isNaN(v));
      const binsVals = rangeToArray(args[1]).flat().map(toNumber).filter(v => !isNaN(v)).sort((a, b) => a - b);
      const freqs: number[] = new Array(binsVals.length + 1).fill(0);
      for (const v of dataVals) {
        let placed = false;
        for (let i = 0; i < binsVals.length; i++) {
          if (v <= binsVals[i]) { freqs[i]++; placed = true; break; }
        }
        if (!placed) freqs[binsVals.length]++;
      }
      // Return as single-column array
      return freqs.map(f => [f]);
    }

    default:
      return [["#NAME?"]];
  }
}

export function evaluate(ast: ASTNode, getCell: CellGetter): CellValue {
  function evalNode(node: ASTNode): CellValue {
    switch (node.type) {
      case "number": return node.value;
      case "string": return node.value;
      case "boolean": return node.value;
      case "cell": return getCell(node.row, node.col, node.sheetName);
      case "range": return "#VALUE!"; // ranges only valid in function args
      case "sheet3d": return "#VALUE!"; // 3D refs only valid in aggregator function args
      case "namedRange": {
        const resolved = resolveNamedRange(node.name);
        return evalNode(resolved);
      }
      case "paren": return evalNode(node.expr);
      case "unary": {
        const uv = evalNode(node.operand);
        if (typeof uv === "string" && uv.startsWith("#")) return uv;
        if (node.op === "-") return -toNumber(uv);
        if (node.op === "%") return toNumber(uv) / 100;
        return uv;
      }
      case "binop": {
        if (node.op === "&") {
          const lc = evalNode(node.left);
          if (typeof lc === "string" && lc.startsWith("#")) return lc;
          const rc = evalNode(node.right);
          if (typeof rc === "string" && rc.startsWith("#")) return rc;
          return toString(lc) + toString(rc);
        }
        const l = evalNode(node.left);
        if (typeof l === "string" && l.startsWith("#")) return l;
        const r = evalNode(node.right);
        if (typeof r === "string" && r.startsWith("#")) return r;
        // Equality/inequality compare raw values (strings compare case-insensitively in classic spreadsheet)
        if (node.op === "=") {
          if (typeof l === "string" && typeof r === "string") return l.toLowerCase() === r.toLowerCase();
          if (typeof l === "number" && typeof r === "number") return l === r;
          if (typeof l === "boolean" && typeof r === "boolean") return l === r;
          return l === r;
        }
        if (node.op === "<>") {
          if (typeof l === "string" && typeof r === "string") return l.toLowerCase() !== r.toLowerCase();
          if (typeof l === "number" && typeof r === "number") return l !== r;
          if (typeof l === "boolean" && typeof r === "boolean") return l !== r;
          return l !== r;
        }
        const ln = toNumber(l);
        const rn = toNumber(r);
        switch (node.op) {
          case "+": return ln + rn;
          case "-": return ln - rn;
          case "*": return ln * rn;
          case "/": return rn === 0 ? "#DIV/0!" : ln / rn;
          case "^": return Math.pow(ln, rn);
          case "<": return ln < rn;
          case ">": return ln > rn;
          case "<=": return ln <= rn;
          case ">=": return ln >= rn;
          default: return "#ERROR!";
        }
      }
      case "function":
        return evalBuiltin(node.name, node.args, getCell, evalNode);
    }
  }
  return evalNode(ast);
}

// ===== Public API =====

export interface FormulaResult {
  value: CellValue;
  deps: CellKey[];
  error?: string;
  array?: CellValue[][]; // 2D array for spill formulas (SORT, FILTER, UNIQUE, SEQUENCE)
}

export function evaluateFormula(formula: string, getCell: CellGetter): FormulaResult {
  try {
    const ast = getCachedAST(formula);
    const deps = getDependencies(ast);
    // Check if top-level function is an array function
    if (ast.type === "function" && ARRAY_FUNCTIONS.has(ast.name)) {
      const arr = evalArrayBuiltin(ast.name, ast.args, getCell, (n: ASTNode) => evaluate(n, getCell));
      return { value: arr.length > 0 && arr[0].length > 0 ? arr[0][0] : null, deps, array: arr };
    }
    const value = evaluate(ast, getCell);
    return { value, deps };
  } catch (e) {
    return { value: `#ERROR!`, deps: [], error: String(e) };
  }
}

/** Build dependency graph for all formula cells in a sheet.
 *  Uses a per-sheet cache — only the first call does a full scan.
 *  Subsequent calls return the cached graph (kept up-to-date via
 *  invalidateDepGraphCell on each cell edit).
 */
export function buildDependencyGraph(sheet: Sheet): Map<CellKey, Set<CellKey>> {
  const existing = _depGraphCaches.get(sheet.id);
  if (existing) return existing.graph;

  // Cold start — full scan
  const graph = new Map<CellKey, Set<CellKey>>();
  const formulaSnapshot = new Map<CellKey, string>();
  for (const [key, cell] of sheet.cells) {
    if (cell.formula) {
      try {
        const ast = getCachedAST(cell.formula);
        const deps = getDependencies(ast);
        graph.set(key, new Set(deps));
        formulaSnapshot.set(key, cell.formula);
      } catch {
        // Invalid formula — no deps
      }
    }
  }
  _depGraphCaches.set(sheet.id, { graph, formulaSnapshot });
  return graph;
}

/** Recalculate all formulas in a sheet. Returns updated cells map. */
export function recalcSheet(sheet: Sheet, styles: unknown[], allSheets?: Sheet[]): Map<string, Cell> {
  void styles; // unused but kept for API consistency
  const depGraph = buildDependencyGraph(sheet);
  const dirty = new Set(depGraph.keys());
  const order = topologicalSort(depGraph, dirty);

  const cells = sheet.cells;

  const getCell: CellGetter = (row, col, sheetName?) => {
    const targetCells = sheetName && allSheets
      ? (allSheets.find(s => s.name === sheetName)?.cells ?? cells)
      : cells;
    const c = targetCells.get(cellKey(row, col));
    if (!c) return null;
    if (c.formula) return c.computedValue ?? null;
    return c.value;
  };

  if (!order) {
    // Circular reference — mark all formula cells
    for (const key of dirty) {
      const c = cells.get(key);
      if (c) c.computedValue = "#CIRCULAR!";
    }
    return cells;
  }

  const _prevRecalcSheetId = _currentRecalcSheetId;
  _currentRecalcSheetId = sheet.id;
  try {
  for (const key of order) {
    const c = cells.get(key);
    if (!c?.formula) continue;
    const result = evaluateFormula(c.formula, getCell);
    c.computedValue = result.value;

    // HYPERLINK side-effect: extract URL from first arg and store on cell
    if (c.formula.toUpperCase().startsWith("HYPERLINK(")) {
      try {
        const inner = c.formula.slice(10, -1); // strip HYPERLINK( ... )
        const firstArg = inner.split(",")[0].trim().replace(/^"(.*)"$/, "$1");
        if (firstArg) c.hyperlink = firstArg;
      } catch { /* ignore parse errors */ }
    }

    // Array spill: write result array to adjacent cells
    if (result.array && result.array.length > 0) {
      const [sourceRow, sourceCol] = key.split(",").map(Number);
      // Clear old spill cells from this source first
      for (const [ck, cc] of cells) {
        if (cc.spilledFrom === key) cells.delete(ck);
      }
      for (let r = 0; r < result.array.length; r++) {
        const row = result.array[r];
        for (let col = 0; col < row.length; col++) {
          if (r === 0 && col === 0) continue; // skip the formula cell itself
          const spillKey = cellKey(sourceRow + r, sourceCol + col);
          let spillCell = cells.get(spillKey);
          // Only spill into empty cells or existing spill cells from same source
          if (!spillCell) {
            spillCell = { value: null, spilledFrom: key };
            cells.set(spillKey, spillCell);
          } else if (spillCell.formula || (spillCell.value !== null && !spillCell.spilledFrom)) {
            // Cell is occupied — mark as spill error on source
            c.computedValue = "#SPILL!";
            break;
          } else {
            spillCell.spilledFrom = key;
          }
          spillCell.computedValue = row[col];
          spillCell.value = null;
        }
        if (c.computedValue === "#SPILL!") break;
      }
    }
  }
  } finally {
    _currentRecalcSheetId = _prevRecalcSheetId;
  }

  return cells;
}

/** Recalculate only cells affected by changes to the given dirty cells */
export function recalcDirty(sheet: Sheet, dirtyCells: Set<CellKey>, allSheets?: Sheet[]): void {
  // Incrementally update dep graph for only the changed cells
  for (const key of dirtyCells) {
    invalidateDepGraphCell(sheet, key);
  }
  const depGraph = buildDependencyGraph(sheet);
  const order = topologicalSort(depGraph, dirtyCells);

  const cells = sheet.cells;
  const getCell: CellGetter = (row, col, sheetName?) => {
    const targetCells = sheetName && allSheets
      ? (allSheets.find(s => s.name === sheetName)?.cells ?? cells)
      : cells;
    const c = targetCells.get(cellKey(row, col));
    if (!c) return null;
    if (c.formula) return c.computedValue ?? null;
    return c.value;
  };

  if (!order) {
    for (const key of dirtyCells) {
      const c = cells.get(key);
      if (c?.formula) c.computedValue = "#CIRCULAR!";
    }
    return;
  }

  const _prevRecalcSheetId = _currentRecalcSheetId;
  _currentRecalcSheetId = sheet.id;
  try {
  for (const key of order) {
    const c = cells.get(key);
    if (!c?.formula) continue;
    const result = evaluateFormula(c.formula, getCell);
    c.computedValue = result.value;

    // HYPERLINK side-effect
    if (c.formula.toUpperCase().startsWith("HYPERLINK(")) {
      try {
        const inner = c.formula.slice(10, -1);
        const firstArg = inner.split(",")[0].trim().replace(/^"(.*)"$/, "$1");
        if (firstArg) c.hyperlink = firstArg;
      } catch { /* ignore */ }
    }

    // Array spill: write result array to adjacent cells (mirrors recalcSheet logic)
    if (result.array && result.array.length > 0) {
      const [sourceRow, sourceCol] = key.split(",").map(Number);
      // Clear old spill cells from this source first
      for (const [ck, cc] of cells) {
        if (cc.spilledFrom === key) cells.delete(ck);
      }
      for (let r = 0; r < result.array.length; r++) {
        const row = result.array[r];
        for (let col = 0; col < row.length; col++) {
          if (r === 0 && col === 0) continue;
          const spillKey = cellKey(sourceRow + r, sourceCol + col);
          let spillCell = cells.get(spillKey);
          if (!spillCell) {
            spillCell = { value: null, spilledFrom: key };
            cells.set(spillKey, spillCell);
          } else if (spillCell.formula || (spillCell.value !== null && !spillCell.spilledFrom)) {
            c.computedValue = "#SPILL!";
            break;
          } else {
            spillCell.spilledFrom = key;
          }
          spillCell.computedValue = row[col];
          spillCell.value = null;
        }
        if (c.computedValue === "#SPILL!") break;
      }
    }
  }
  } finally {
    _currentRecalcSheetId = _prevRecalcSheetId;
  }
}

/** Adjust cell references in a formula when rows/cols are inserted/deleted */
export function adjustFormula(
  formula: string,
  rowDelta: number,
  colDelta: number,
  afterRow: number,
  afterCol: number
): string {
  // Simple regex-based approach: find cell references and adjust
  return formula.replace(
    /(\$?)([A-Z]{1,3})(\$?)(\d+)/gi,
    (_match, absc: string, letters: string, absr: string, digits: string, offset: number) => {
      if ((formula.slice(0, offset).match(/"/g)?.length ?? 0) % 2 === 1) return _match;
      let col = letterToCol(letters.toUpperCase());
      let row = parseInt(digits, 10) - 1;
      if (!absr && row >= afterRow) row += rowDelta;
      if (!absc && col >= afterCol) col += colDelta;
      if (row < 0 || col < 0) return "#REF!";
      return `${absc}${colToLetter(col)}${absr}${row + 1}`;
    }
  );
}

// Re-export for use in store
export { toNumber, toString };
