// Pure XLSX <-> FluxSheets style mapping. No store / Tauri / fs dependencies, so it is
// unit-testable in node (the Export/Import Fidelity Lab seed lives in xlsxStyle.test.ts).
// Extracted from xlsxService.ts so the fidelity-critical conversion can be exercised
// against a real xlsx-js-style round-trip without the Tauri save/open glue.
import type { CellStyle, BorderStyle } from "../types";

// Style shapes used by the xlsx-js-style cell `.s` object.
export type XlsxBorderItem = { style?: string; color?: { rgb?: string } };
export type XlsxFont = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sz?: number; name?: string; color?: { rgb?: string } };
export type XlsxFill = { fgColor?: { rgb?: string }; bgColor?: { rgb?: string }; patternType?: string };
export type XlsxAlignment = { horizontal?: string; vertical?: string; wrapText?: boolean };
export type XlsxBorder = { top?: XlsxBorderItem; right?: XlsxBorderItem; bottom?: XlsxBorderItem; left?: XlsxBorderItem };
export type XlsxStyle = { font?: XlsxFont; fill?: XlsxFill; alignment?: XlsxAlignment; border?: XlsxBorder; numFmt?: string; numFmtId?: number };

export function xlsxBorderStyleToOurs(b: XlsxBorderItem | undefined): BorderStyle | undefined {
  if (!b?.style) return undefined;
  const colorHex = b.color?.rgb ? `#${b.color.rgb.slice(-6)}` : "#000000";
  return {
    width: b.style === "thick" ? 2 : 1,
    color: colorHex,
    style: b.style === "dashed" || b.style === "dotted" ? b.style : "solid",
  };
}

/**
 * Map an xlsx cell-style object (read from a workbook) into a FluxSheets CellStyle.
 * `authoritative` = the style came from the direct styles.xml parse (xlsxStyleXml),
 * whose fills are real; the reader path (authoritative=false) suppresses the lossy
 * reader's yellow/black noise fills for backward compatibility.
 */
export function xlsxCellStyleToOurs(
  xf: XlsxStyle | null | undefined,
  authoritative = false,
): CellStyle | null {
  if (!xf) return null;
  const style: CellStyle = {};

  const font = xf.font;
  if (font) {
    if (font.bold) style.bold = true;
    if (font.italic) style.italic = true;
    if (font.underline) style.underline = true;
    if (font.strike) style.strikethrough = true;
    if (typeof font.sz === "number") style.fontSize = font.sz;
    if (font.name) style.fontFamily = font.name;
    if (font.color?.rgb) style.textColor = `#${font.color.rgb.slice(-6)}`;
  }

  const fill = xf.fill;
  // Reader-path only: the lossy reader reports a default noise fill (yellow/black) for some
  // unstyled cells — suppress those. Authoritative styles.xml fills are always kept.
  if (
    fill?.fgColor?.rgb &&
    (authoritative || (fill.fgColor.rgb !== "FFFFFF00" && fill.fgColor.rgb !== "FF000000"))
  ) {
    style.bgColor = `#${fill.fgColor.rgb.slice(-6)}`;
  }

  const alignment = xf.alignment;
  if (alignment) {
    if (alignment.horizontal === "center") style.align = "center";
    else if (alignment.horizontal === "right") style.align = "right";
    else if (alignment.horizontal === "left") style.align = "left";
    if (alignment.vertical === "top") style.valign = "top";
    else if (alignment.vertical === "bottom") style.valign = "bottom";
    else if (alignment.vertical === "center") style.valign = "middle";
    if (alignment.wrapText) style.wrap = true;
  }

  const border = xf.border;
  if (border) {
    const top = xlsxBorderStyleToOurs(border.top);
    const right = xlsxBorderStyleToOurs(border.right);
    const bottom = xlsxBorderStyleToOurs(border.bottom);
    const left = xlsxBorderStyleToOurs(border.left);
    if (top) style.borderTop = top;
    if (right) style.borderRight = right;
    if (bottom) style.borderBottom = bottom;
    if (left) style.borderLeft = left;
  }

  // Number format: a workbook may carry an explicit numFmt string (xlsx-js-style custom
  // formats) or a builtin numFmtId. Prefer the string; otherwise map common builtin ids.
  if (xf.numFmt) {
    style.numberFormat = xf.numFmt;
  } else if (xf.numFmtId && xf.numFmtId > 0) {
    const builtinFormats: Record<number, string> = {
      1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00",
      9: "0%", 10: "0.00%", 11: "0.00E+00",
      14: "mm/dd/yy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy",
      18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss",
      22: "m/d/yy h:mm", 37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)",
      49: "@",
    };
    if (builtinFormats[xf.numFmtId]) style.numberFormat = builtinFormats[xf.numFmtId];
  }

  if (Object.keys(style).length === 0) return null;
  return style;
}

/** Build an xlsx-js-style cell `.s` object from a FluxSheets CellStyle. */
export function buildXlsxStyle(st: CellStyle): XlsxStyle {
  const result: XlsxStyle = {};

  const font: XlsxFont = {};
  if (st.bold) font.bold = true;
  if (st.italic) font.italic = true;
  if (st.underline) font.underline = true;
  if (st.strikethrough) font.strike = true;
  if (st.fontSize) font.sz = st.fontSize;
  if (st.fontFamily) font.name = st.fontFamily;
  if (st.textColor) font.color = { rgb: st.textColor.replace("#", "").toUpperCase().padStart(6, "0") };
  if (Object.keys(font).length) result.font = font;

  if (st.bgColor) {
    result.fill = {
      patternType: "solid",
      fgColor: { rgb: st.bgColor.replace("#", "").toUpperCase().padStart(6, "0") },
    };
  }

  const align: XlsxAlignment = {};
  if (st.align) align.horizontal = st.align;
  if (st.valign) align.vertical = st.valign === "middle" ? "center" : st.valign;
  if (st.wrap) align.wrapText = true;
  if (Object.keys(align).length) result.alignment = align;

  const border: XlsxBorder = {};
  const toBorderItem = (b: BorderStyle | undefined): XlsxBorderItem | undefined =>
    b ? { style: b.style, color: { rgb: b.color.replace("#", "").toUpperCase().padStart(6, "0") } } : undefined;
  if (st.borderTop) border.top = toBorderItem(st.borderTop);
  if (st.borderRight) border.right = toBorderItem(st.borderRight);
  if (st.borderBottom) border.bottom = toBorderItem(st.borderBottom);
  if (st.borderLeft) border.left = toBorderItem(st.borderLeft);
  if (Object.keys(border).length) result.border = border;

  if (st.numberFormat) result.numFmt = st.numberFormat;

  return result;
}
