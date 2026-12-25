/**
 * Supply-chain integrity check for the SheetJS `xlsx` tarball.
 *
 * `xlsx` is the ONE production dependency that does not come from the npm
 * registry. SheetJS stopped publishing there after 0.18.5, so the pin is a URL
 * dependency on the vendor CDN tarball:
 *
 *     "xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"
 *
 * Everything the registry would give us is therefore absent for this one
 * package: it is invisible to `npm audit` (no advisory database entry maps to a
 * URL dependency), it carries no npm provenance/attestation, and it cannot be
 * re-fetched from a registry mirror. The ONLY integrity control is the SHA-512
 * recorded in `package-lock.json`, and npm checks that only at install time on a
 * cache miss — a lockfile edit that changes BOTH the URL and the hash would
 * install a different artifact with no complaint.
 *
 * This script is the missing check. It runs in two modes:
 *
 *   --offline   Static pin verification only. Asserts the manifest spec, the
 *               locked `resolved` URL and the `integrity` hash are exactly the
 *               expected pinned triple, that the algorithm is SHA-512, and that
 *               the package is not silently swapped to a registry range. No
 *               network. This is what the local gate runs.
 *
 *   (default)   Everything above, PLUS: download the tarball from the pinned URL
 *               and verify its SHA-512 against the lockfile. This is what CI
 *               runs, and it is the only step that proves the bytes the CDN is
 *               serving today are still the bytes this repo was locked against.
 *
 * Exits non-zero with a specific message on any mismatch. It NEVER rewrites the
 * lockfile: a hash change is a supply-chain event for a human to look at, not
 * something to auto-accept.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The pinned triple. Changing any of these three is a deliberate dependency
// change and must be accompanied by a THIRD-PARTY-NOTICES.md update.
export const PINNED = {
  version: "0.20.3",
  url: "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz",
  integrity:
    "sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==",
};

const NOTICES = path.resolve(APP_DIR, "..", "THIRD-PARTY-NOTICES.md");

/** Every static assertion that needs no network. Returns a list of failures. */
export function checkPin({
  manifest = JSON.parse(readFileSync(path.join(APP_DIR, "package.json"), "utf8")),
  lock = JSON.parse(readFileSync(path.join(APP_DIR, "package-lock.json"), "utf8")),
  notices = readFileSync(NOTICES, "utf8"),
} = {}) {
  const failures = [];
  const fail = (msg) => failures.push(msg);

  const spec = manifest.dependencies?.xlsx;
  if (spec !== PINNED.url) {
    fail(
      `package.json pins xlsx to ${JSON.stringify(spec)}; expected the vendor tarball ${PINNED.url}. ` +
        `The npm-registry "xlsx" tops out at 0.18.5 and is NOT an approved equivalent.`,
    );
  }

  const entry = lock.packages?.["node_modules/xlsx"];
  if (!entry) {
    fail("package-lock.json has no node_modules/xlsx entry");
    return failures;
  }
  if (entry.version !== PINNED.version) {
    fail(`locked xlsx version is ${entry.version}, expected ${PINNED.version}`);
  }
  if (entry.resolved !== PINNED.url) {
    fail(`locked xlsx resolves to ${entry.resolved}, expected ${PINNED.url}`);
  }
  if (entry.integrity !== PINNED.integrity) {
    fail(
      `locked xlsx integrity is ${entry.integrity}, expected ${PINNED.integrity}. ` +
        `Do NOT update this hash to make the check pass — confirm the artifact first.`,
    );
  }
  if (!String(entry.integrity ?? "").startsWith("sha512-")) {
    fail(`xlsx integrity must be SHA-512; got ${entry.integrity}`);
  }

  // A URL dependency is outside npm audit and provenance, so the notice file has
  // to say so — otherwise the gap is invisible at review time.
  if (!notices.includes(PINNED.url) && !notices.includes(`xlsx-${PINNED.version}.tgz`)) {
    fail("THIRD-PARTY-NOTICES.md does not record the pinned SheetJS tarball");
  }
  if (!/npm audit/i.test(notices) || !/provenance|attestation/i.test(notices)) {
    fail(
      "THIRD-PARTY-NOTICES.md must state that the xlsx tarball is outside npm audit and npm provenance",
    );
  }

  return failures;
}

/** Fetch the pinned tarball and compare its SHA-512 to the lockfile. */
async function checkBytes() {
  const response = await fetch(PINNED.url, { redirect: "error" });
  if (!response.ok) {
    throw new Error(`GET ${PINNED.url} → HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (actual !== PINNED.integrity) {
    throw new Error(
      `SHEETJS TARBALL INTEGRITY MISMATCH\n` +
        `  url      ${PINNED.url}\n` +
        `  expected ${PINNED.integrity}\n` +
        `  actual   ${actual}\n` +
        `The bytes served by the CDN are not the bytes this repo is locked against. ` +
        `Do not update the lockfile to match — treat this as a supply-chain incident.`,
    );
  }
  return bytes.length;
}

// Only run when invoked directly, so the checks stay importable from tests.
// `pathToFileURL`, not string surgery: a hand-built `file://D:/...` is missing a
// slash on Windows, and this block would silently never run.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const offline = process.argv.includes("--offline");
  const failures = checkPin();
  if (failures.length > 0) {
    console.error("xlsx supply-chain pin check FAILED:");
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`xlsx pin OK: ${PINNED.version} @ ${PINNED.url}`);

  if (offline) {
    console.log("xlsx tarball bytes NOT verified (--offline).");
    process.exit(0);
  }
  try {
    const size = await checkBytes();
    console.log(`xlsx tarball OK: ${size} bytes match the locked SHA-512.`);
  } catch (error) {
    console.error(String(error instanceof Error ? error.message : error));
    process.exit(1);
  }
}
