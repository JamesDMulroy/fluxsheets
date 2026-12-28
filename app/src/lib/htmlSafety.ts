import type { CellStyle } from '../types';

export function escapeHtml(text: unknown): string {
  if (text === null || text === undefined) return '';
  return String(text).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!);
}

export function safeFontFamily(value: unknown): string | null {
  return typeof value === 'string' && /^[\p{L}\p{N} ,_.'-]{1,64}$/u.test(value) ? value : null;
}

export function safeColor(value: unknown): string | null {
  return typeof value === 'string' && (/^#[0-9a-fA-F]{3,8}$/.test(value) || /^[a-z]{1,20}$/.test(value)) ? value : null;
}

export function safeBorderStyle(value: unknown): string | null {
  return typeof value === 'string' && /^(none|solid|dashed|dotted|double|thin|medium|thick)$/.test(value) ? value : null;
}

export function safeBorderWidth(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10 ? value : null;
}

export function safeAlign(value: unknown): string | null {
  return typeof value === 'string' && /^(left|center|right|justify)$/.test(value) ? value : null;
}

export function safeVAlign(value: unknown): string | null {
  return typeof value === 'string' && /^(top|middle|bottom)$/.test(value) ? value : null;
}

export function cellStyleCss(style: CellStyle): string {
  const declarations: string[] = [];
  const fontFamily = safeFontFamily(style.fontFamily);
  const color = safeColor(style.textColor);
  const backgroundColor = safeColor(style.bgColor);
  const align = safeAlign(style.align);
  const valign = safeVAlign(style.valign);
  if (fontFamily) {
    const families = fontFamily.split(',').map((family) => family.trim()).filter(Boolean);
    if (families.length) {
      declarations.push(`font-family: ${families.map((family) => `'${family.replace(/[\\']/g, "\\$&")}'`).join(', ')}`);
    }
  }
  if (color) declarations.push(`color: ${color}`);
  if (backgroundColor) declarations.push(`background-color: ${backgroundColor}`);
  if (align) declarations.push(`text-align: ${align}`);
  if (valign) declarations.push(`vertical-align: ${valign}`);
  for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
    const border = style[`border${side}`];
    if (!border) continue;
    const width = safeBorderWidth(border.width);
    const borderColor = safeColor(border.color);
    const borderStyle = safeBorderStyle(border.style);
    if (width !== null && borderColor && borderStyle) {
      declarations.push(`border-${side.toLowerCase()}: ${width}px ${borderStyle} ${borderColor}`);
    }
  }
  return declarations.join('; ');
}

/** A page-setup number (margin, in inches) written into print CSS: a finite number in range, or the fallback. */
export function safeCssNumber(value: unknown, fallback = 0, min = 0, max = 100): number {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** A cell image source: only inline image data or a local blob. Anything else is not rendered. */
export function safeImageSrc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);/i.test(v) || /^blob:/i.test(v)) return v;
  return null;
}
