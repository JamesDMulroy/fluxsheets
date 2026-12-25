// Import-side style reconstruction from raw OOXML (xl/styles.xml + worksheet XML).
//
// WHY THIS EXISTS: xlsx-js-style's READER is lossy. When a styled .xlsx is read back
// (even with cellStyles:true) it surfaces only the FILL onto cell `.s` (as a flat
// { patternType, fgColor } object) and the number format onto cell `.z` — font, border,
// and alignment are parsed into the file but NOT reflected back onto `.s`. So relying on
// the reader loses most cell styling on import (the STATUS backlog item this fixes).
//
// The bytes we already hold ARE the ground truth. Reading with `bookFiles: true` retains
// the decompressed archive entries on `workbook.files[path].content` (Uint8Array). We parse
// xl/styles.xml (fonts/fills/borders/numFmts + cellXfs) and each worksheet's cell `s`
// attribute directly, then hand a FULL xlsx-style `.s` object per cell to the existing
// `xlsxCellStyleToOurs` mapper — reconstructing font, fill, border, alignment, and numFmt.
//
// No new dependency: `bookFiles` is a stock xlsx-js-style read option; parsing is bounded
// regex over the (already size-capped) archive entries — no separate unzip, no XML DOM.
import type { XlsxStyle, XlsxFont, XlsxFill, XlsxBorder, XlsxBorderItem, XlsxAlignment } from "./xlsxStyle";

/** Shape of `workbook.files[path]` when a workbook is read with `bookFiles: true`. */
export interface WorkbookFileEntry {
  content?: Uint8Array | ArrayLike<number> | string;
}
export type WorkbookFiles = Record<string, WorkbookFileEntry | undefined>;

export interface XlsxStyleResolver {
  /** Reconstructed xlsx `.s` style for a cell (A1 address), or undefined if it has no style. */
  get(sheetName: string, addr: string): XlsxStyle | undefined;
}

// ── small XML helpers (bounded, format-specific — not a general XML parser) ──

function decodeEntry(entry: WorkbookFileEntry | undefined): string | undefined {
  const c = entry?.content;
  if (c == null) return undefined;
  if (typeof c === "string") return c;
  try {
    const u8 = c instanceof Uint8Array ? c : Uint8Array.from(c as ArrayLike<number>);
    return new TextDecoder("utf-8").decode(u8);
  } catch {
    return undefined;
  }
}

/** Inner content of the first `<tag ...>...</tag>` block, or "" if absent. */
function sliceTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? m[1] : "";
}

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:]+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]] = m[2];
  return out;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** True when a boolean font child (`<b/>`, `<i/>`, ...) is present and not explicitly off. */
function boolChild(inner: string, tag: string): boolean {
  const m = inner.match(new RegExp(`<${tag}\\b([^>]*)/?>`));
  if (!m) return false;
  const a = parseAttrs(m[1]);
  return !(a.val === "0" || a.val === "false");
}

// ── styles.xml parsing → resolved cellXfs table ──

function parseFonts(xml: string): XlsxFont[] {
  const block = sliceTag(xml, "fonts");
  const out: XlsxFont[] = [];
  const re = /<font\b[^>]*(?:\/>|>([\s\S]*?)<\/font>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const inner = m[1] ?? "";
    const f: XlsxFont = {};
    const sz = inner.match(/<sz\s+val="([\d.]+)"/);
    if (sz) f.sz = Number(sz[1]);
    const nm = inner.match(/<name\s+val="([^"]*)"/);
    if (nm) f.name = unescapeXml(nm[1]);
    if (boolChild(inner, "b")) f.bold = true;
    if (boolChild(inner, "i")) f.italic = true;
    if (/<u\b/.test(inner)) f.underline = true;
    if (/<strike\b/.test(inner)) f.strike = true;
    const col = inner.match(/<color\s+([^>]*?)\/?>/);
    if (col) {
      const a = parseAttrs(col[1]);
      if (a.rgb) f.color = { rgb: a.rgb }; // theme/indexed colors are not resolvable here — skip
    }
    out.push(f);
  }
  return out;
}

function parseFills(xml: string): XlsxFill[] {
  const block = sliceTag(xml, "fills");
  const out: XlsxFill[] = [];
  const re = /<fill>([\s\S]*?)<\/fill>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const inner = m[1];
    const fill: XlsxFill = {};
    const pf = inner.match(/<patternFill\b([^>]*?)\/?>/);
    if (pf) {
      const a = parseAttrs(pf[1]);
      if (a.patternType) fill.patternType = a.patternType;
    }
    const fg = inner.match(/<fgColor\s+([^>]*?)\/?>/);
    if (fg) {
      const a = parseAttrs(fg[1]);
      if (a.rgb) fill.fgColor = { rgb: a.rgb };
    }
    out.push(fill);
  }
  return out;
}

function parseBorders(xml: string): XlsxBorder[] {
  const block = sliceTag(xml, "borders");
  const out: XlsxBorder[] = [];
  const re = /<border\b[^>]*(?:\/>|>([\s\S]*?)<\/border>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const inner = m[1] ?? "";
    const b: XlsxBorder = {};
    for (const edge of ["top", "right", "bottom", "left"] as const) {
      const er = inner.match(new RegExp(`<${edge}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${edge}>)`));
      if (!er) continue;
      const a = parseAttrs(er[1]);
      if (!a.style) continue; // an edge with no style is not a drawn border
      const item: XlsxBorderItem = { style: a.style };
      const ei = er[2] ?? "";
      const c = ei.match(/<color\s+([^>]*?)\/?>/);
      if (c) {
        const ca = parseAttrs(c[1]);
        if (ca.rgb) item.color = { rgb: ca.rgb };
      }
      b[edge] = item;
    }
    out.push(b);
  }
  return out;
}

function parseNumFmts(xml: string): Record<string, string> {
  const block = sliceTag(xml, "numFmts");
  const out: Record<string, string> = {};
  const re = /<numFmt\s+([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const a = parseAttrs(m[1]);
    if (a.numFmtId) out[a.numFmtId] = unescapeXml(a.formatCode ?? "");
  }
  return out;
}

/** Resolve every `<xf>` in `<cellXfs>` into a full xlsx `.s` style object. */
function parseCellXfs(xml: string): XlsxStyle[] {
  const fonts = parseFonts(xml);
  const fills = parseFills(xml);
  const borders = parseBorders(xml);
  const numFmts = parseNumFmts(xml);

  const block = sliceTag(xml, "cellXfs");
  const out: XlsxStyle[] = [];
  const re = /<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const a = parseAttrs(m[1]);
    const inner = m[2] ?? "";
    const style: XlsxStyle = {};

    const fontId = Number(a.fontId ?? 0);
    const fillId = Number(a.fillId ?? 0);
    const borderId = Number(a.borderId ?? 0);
    const numFmtId = Number(a.numFmtId ?? 0);

    // Reference index 0 is the default record (Normal font / no fill / no border); only
    // reconstruct facets the cell explicitly points at a non-default record for.
    if (fontId > 0 && fonts[fontId] && Object.keys(fonts[fontId]).length) style.font = fonts[fontId];
    if (fillId > 0 && fills[fillId] && fills[fillId].fgColor) style.fill = fills[fillId];
    if (borderId > 0 && borders[borderId] && Object.keys(borders[borderId]).length) style.border = borders[borderId];
    if (numFmtId > 0) {
      if (numFmts[numFmtId]) style.numFmt = numFmts[numFmtId];
      else style.numFmtId = numFmtId; // builtin id — xlsxCellStyleToOurs maps common ones
    }

    const al = inner.match(/<alignment\s+([^>]*?)\/?>/);
    if (al) {
      const aa = parseAttrs(al[1]);
      const align: XlsxAlignment = {};
      if (aa.horizontal) align.horizontal = aa.horizontal;
      if (aa.vertical) align.vertical = aa.vertical;
      if (aa.wrapText === "1" || aa.wrapText === "true") align.wrapText = true;
      if (Object.keys(align).length) style.alignment = align;
    }

    out.push(style);
  }
  return out;
}

// ── worksheet mapping: sheet name → worksheet XML → per-cell style index ──

/** Ordered sheet name → worksheet archive path, via workbook.xml + its rels. */
function mapSheetPaths(files: WorkbookFiles, sheetNames: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const wbXml = decodeEntry(files["xl/workbook.xml"]);
  const relsXml = decodeEntry(files["xl/_rels/workbook.xml.rels"]);

  if (wbXml && relsXml) {
    const rels: Record<string, string> = {};
    const rre = /<Relationship\b([^>]*?)\/?>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rre.exec(relsXml))) {
      const a = parseAttrs(rm[1]);
      if (a.Id && a.Target) rels[a.Id] = a.Target;
    }
    const sheetsBlock = sliceTag(wbXml, "sheets");
    const sre = /<sheet\b([^>]*?)\/?>/g;
    let sm: RegExpExecArray | null;
    let i = 0;
    while ((sm = sre.exec(sheetsBlock))) {
      const a = parseAttrs(sm[1]);
      const rid = a["r:id"] ?? a["id"];
      const name = sheetNames[i]; // workbook.xml order matches SheetNames order
      i++;
      if (!name || !rid || !rels[rid]) continue;
      result[name] = normalizeXlPath(rels[rid]);
    }
    if (Object.keys(result).length === sheetNames.length) return result;
  }

  // Fallback: pair sheetNames with worksheet files in numeric order.
  const wsFiles = Object.keys(files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((x, y) => sheetNum(x) - sheetNum(y));
  sheetNames.forEach((name, idx) => {
    if (wsFiles[idx] && !result[name]) result[name] = wsFiles[idx];
  });
  return result;
}

function sheetNum(path: string): number {
  const m = path.match(/sheet(\d+)\.xml$/);
  return m ? Number(m[1]) : 0;
}

/** Resolve a workbook-relative rels Target to an archive path (workbook.xml lives in xl/). */
function normalizeXlPath(target: string): string {
  let t = target.replace(/\\/g, "/");
  if (t.startsWith("/")) return t.slice(1);
  t = "xl/" + t;
  // collapse any "xl/../" produced by "../" targets
  while (/[^/]+\/\.\.\//.test(t)) t = t.replace(/[^/]+\/\.\.\//, "");
  return t;
}

/** A1 address → cellXfs index, for every cell in a worksheet carrying an `s` attribute. */
function parseSheetCellStyles(xml: string): Map<string, number> {
  const map = new Map<string, number>();
  const re = /<c\s+([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const a = parseAttrs(m[1]);
    if (a.r && a.s !== undefined) map.set(a.r, Number(a.s));
  }
  return map;
}

/**
 * Build a resolver that reconstructs full cell styles from a workbook's raw archive entries.
 * Returns null when the archive is unavailable or carries no styles.xml (e.g. non-xlsx inputs,
 * or a mocked read) — callers then fall back to the reader's lossy `.s`.
 */
export function buildXlsxStyleResolver(
  files: WorkbookFiles | undefined,
  sheetNames: string[],
): XlsxStyleResolver | null {
  if (!files) return null;

  // XLSX.read (bookFiles) has already decompressed every entry into workbook.files, so this
  // does NOT guard decompression itself. It bounds the extra CPU of running several regex
  // passes over the already-decompressed OOXML text: past the ceiling we bail to null so the
  // caller falls back to the reader's lossy `.s` instead of scanning a multi-hundred-MB string.
  const MAX_DECOMPRESSED_SCAN = 128 * 1024 * 1024; // 128 MiB
  let scanned = 0;

  const stylesXml = decodeEntry(files["xl/styles.xml"]);
  if (!stylesXml) return null;
  scanned += stylesXml.length;
  if (scanned > MAX_DECOMPRESSED_SCAN) return null;

  let cellXfs: XlsxStyle[];
  try {
    cellXfs = parseCellXfs(stylesXml);
  } catch {
    return null;
  }
  if (cellXfs.length === 0) return null;

  const sheetPaths = mapSheetPaths(files, sheetNames);
  const perSheet = new Map<string, Map<string, number>>();
  for (const name of sheetNames) {
    const path = sheetPaths[name];
    if (!path) continue;
    const wsXml = decodeEntry(files[path]);
    if (!wsXml) continue;
    scanned += wsXml.length;
    if (scanned > MAX_DECOMPRESSED_SCAN) return null; // over the ceiling → fall back
    try {
      perSheet.set(name, parseSheetCellStyles(wsXml));
    } catch {
      /* skip this sheet; others still resolve */
    }
  }
  if (perSheet.size === 0) return null;

  return {
    get(sheetName: string, addr: string): XlsxStyle | undefined {
      const idx = perSheet.get(sheetName)?.get(addr);
      if (idx == null) return undefined;
      const style = cellXfs[idx];
      if (!style || Object.keys(style).length === 0) return undefined;
      return style;
    },
  };
}
