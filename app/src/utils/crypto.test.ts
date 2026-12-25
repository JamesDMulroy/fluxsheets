import { describe, it, expect } from "vitest";
import { hashSecret, verifySecret, sha256Sync, authorizeProtectionChange } from "./crypto";

// Regression for B2 (sheet-protection bypass). Pre-fix there was no real verifier:
// the only "verify" (verifyHash) compared a djb2 hash against a SubtleCrypto SHA-256
// hash and so was ALWAYS false, and the store/REST unprotect paths did no check at all.
// These assertions fail against the pre-fix code and pass against the salted-PBKDF2 fix.
describe("crypto: salted password hashing (B2)", () => {
  it("hashSecret produces a self-describing salted PBKDF2 envelope", async () => {
    const h = await hashSecret("hunter2");
    expect(h.startsWith("pbkdf2$")).toBe(true);
    const parts = h.split("$");
    expect(parts).toHaveLength(4); // pbkdf2 $ iters $ salt $ hash
    expect(Number(parts[1])).toBeGreaterThanOrEqual(100_000);
  });

  it("salts so two hashes of the same password differ", async () => {
    const a = await hashSecret("samepw");
    const b = await hashSecret("samepw");
    expect(a).not.toEqual(b);
  });

  it("verifies the correct password and rejects the wrong one", async () => {
    const stored = await hashSecret("correct horse");
    expect(await verifySecret("correct horse", stored)).toBe(true);
    expect(await verifySecret("wrong horse", stored)).toBe(false);
    expect(await verifySecret("", stored)).toBe(false);
  });

  it("rejects against an absent stored hash", async () => {
    expect(await verifySecret("anything", undefined)).toBe(false);
    expect(await verifySecret("anything", "")).toBe(false);
  });

  it("is backward-compatible with a legacy bare SHA-256 (64-hex) hash", async () => {
    const enc = new TextEncoder().encode("legacypw");
    const digest = await crypto.subtle.digest("SHA-256", enc);
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(await verifySecret("legacypw", hex)).toBe(true);
    expect(await verifySecret("nope", hex)).toBe(false);
  });

  it("is backward-compatible with a legacy djb2 (8-hex) hash", async () => {
    const legacy = sha256Sync("oldpw");
    expect(legacy).toMatch(/^[0-9a-f]{8}$/);
    expect(await verifySecret("oldpw", legacy)).toBe(true);
    expect(await verifySecret("oldpw-wrong", legacy)).toBe(false);
  });
});

// Regression for the fresh-witness B2 bypass: once a sheet is password-protected, ANY
// protection change (disable, re-key, relax perms) must present the correct password —
// not just the disable path. authorizeProtectionChange is the gate the REST set_protection
// route uses. The blocked attack was: POST set_protection {enabled:true, passwordHash:blank}.
describe("authorizeProtectionChange (REST set_protection gate)", () => {
  it("blocks any change to a password-protected sheet without the password", async () => {
    const stored = await hashSecret("secret");
    const current = { enabled: true, passwordHash: stored };
    expect(await authorizeProtectionChange(current, "secret")).toBe(true);  // correct pw
    expect(await authorizeProtectionChange(current, "wrong")).toBe(false);  // wrong pw
    expect(await authorizeProtectionChange(current, undefined)).toBe(false); // no pw — the bypass
    expect(await authorizeProtectionChange(current, "")).toBe(false);
  });

  it("freely allows the initial protect when there is no current password protection", async () => {
    expect(await authorizeProtectionChange(undefined, undefined)).toBe(true);
    expect(await authorizeProtectionChange({ enabled: false }, undefined)).toBe(true);
    expect(await authorizeProtectionChange({ enabled: true }, undefined)).toBe(true); // protected, but no password set
  });
});
