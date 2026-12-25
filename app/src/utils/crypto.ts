// Password hashing + verification for sheet/range protection.
//
// Protection is a UX guard on a local-first single-user app, not a network security
// boundary — but it must still actually verify the password (it previously did not; the
// REST set_protection path and the store unprotectSheet path both removed protection with
// no real check). We use a salted PBKDF2-SHA-256 derivation via Web Crypto. Verification is
// backward-compatible with two legacy stored formats so existing .fxs files keep working:
//   - 64-hex  -> legacy unsalted SubtleCrypto SHA-256 (old ProtectSheetDialog format)
//   - 8-hex   -> legacy djb2 (old protection-engine format)
// New hashes use the self-describing "pbkdf2$<iters>$<saltB64>$<hashB64>" envelope.

const PBKDF2_ITERS = 100_000;
const PBKDF2_MAX_ITERS = 2_000_000;
const PBKDF2_PREFIX = "pbkdf2$";

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time-ish string compare (avoids early-exit timing leak). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hasSubtle(): boolean {
  return typeof crypto !== "undefined" && !!crypto.subtle;
}

async function pbkdf2(password: string, salt: Uint8Array, iters: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: iters, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return toHex(new Uint8Array(digest));
}

/**
 * Hash a protection password into a self-describing, salted envelope.
 * Falls back to the legacy djb2 sync hash only when Web Crypto is unavailable
 * (e.g. an insecure non-Tauri context) — never silently, the envelope records which was used.
 */
export async function hashSecret(password: string): Promise<string> {
  if (!hasSubtle()) return `djb2$${sha256Sync(password)}`;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await pbkdf2(password, salt, PBKDF2_ITERS);
  return `${PBKDF2_PREFIX}${PBKDF2_ITERS}$${toB64(salt)}$${toB64(derived)}`;
}

/**
 * Verify a password against a stored hash. Backward-compatible with every legacy format.
 * Returns false for an empty/absent stored hash with a non-empty password mismatch.
 */
export async function verifySecret(password: string, stored: string | undefined): Promise<boolean> {
  if (!stored) return false;
  // New salted PBKDF2 envelope.
  if (stored.startsWith(PBKDF2_PREFIX)) {
    try {
      const parts = stored.split("$");
      if (parts.length !== 4) return false;
      const [, itersStr, saltB64, hashB64] = parts;
      if (!/^\d+$/.test(itersStr)) return false;
      const iters = Number(itersStr);
      if (!Number.isSafeInteger(iters) || iters < 1 || iters > PBKDF2_MAX_ITERS) return false;
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(saltB64)) return false;
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(hashB64)) return false;
      const salt = fromB64(saltB64);
      const expected = fromB64(hashB64);
      if (salt.length !== 16 || expected.length !== 32 || !hasSubtle()) return false;
      const derived = await pbkdf2(password, salt, iters);
      return timingSafeEqual(toB64(derived), hashB64);
    } catch {
      return false;
    }
  }
  // Legacy djb2 envelope.
  if (stored.startsWith("djb2$")) {
    return timingSafeEqual(sha256Sync(password), stored.slice("djb2$".length));
  }
  // Legacy bare 64-hex == unsalted SubtleCrypto SHA-256 (old ProtectSheetDialog).
  if (/^[0-9a-f]{64}$/i.test(stored) && hasSubtle()) {
    return timingSafeEqual(await sha256Hex(password), stored.toLowerCase());
  }
  // Legacy bare 8-hex == old djb2 output.
  if (/^[0-9a-f]{1,8}$/i.test(stored)) {
    return timingSafeEqual(sha256Sync(password), stored);
  }
  return false;
}

/**
 * Authorize a change to a sheet's protection. Once a sheet is password-protected, ANY
 * change (disable, re-key, or relax permissions) must present the correct current password.
 * A sheet with no current password protection is freely settable (the initial Protect action).
 * Structurally typed so this stays decoupled from the SheetProtection domain type.
 */
export async function authorizeProtectionChange(
  current: { enabled?: boolean; passwordHash?: string } | undefined,
  password: string | undefined,
): Promise<boolean> {
  if (current?.enabled && current.passwordHash) {
    return verifySecret(password ?? "", current.passwordHash);
  }
  return true;
}

/**
 * Synchronous djb2 hash. NOT cryptographic — kept only for the legacy
 * no-Web-Crypto fallback above (and any legacy djb2-hashed protection passwords).
 * Do not use for new protection paths; use hashSecret/verifySecret.
 */
export function sha256Sync(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** @deprecated misnamed legacy alias (this is djb2, not SHA-256). Use hashSecret/verifySecret. */
export const sha256 = sha256Sync;

/** Async SHA-256 using Web Crypto when available, fallback to sync djb2. */
export async function hashText(input: string): Promise<string> {
  if (hasSubtle()) return sha256Hex(input);
  return sha256Sync(input);
}

/** @deprecated Use verifySecret. Kept for compatibility; now format-aware. */
export async function verifyHash(input: string, expected: string): Promise<boolean> {
  return verifySecret(input, expected);
}
