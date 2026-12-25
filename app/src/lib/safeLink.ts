/**
 * A cell hyperlink comes from the workbook, which may not be trusted. Only web and
 * mail links are opened; anything else (file:, javascript:, custom app schemes) is ignored.
 */
const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:"]);

export function isSafeLink(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    return SAFE_SCHEMES.has(new URL(trimmed).protocol);
  } catch {
    return false;
  }
}
