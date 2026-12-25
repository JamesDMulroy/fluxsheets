/**
 * Offline half of the SheetJS supply-chain check, run by `npm test` / `npm run
 * gate`. The network half (fetch the pinned tarball, hash it, compare) lives in
 * the same script and runs in the hosted `web` CI job — it must not run here,
 * because a unit suite that reaches the internet is a unit suite that fails on a
 * plane.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs script, deliberately not part of the tsconfig
// program (it is a build/CI tool, not app source).
import { PINNED, checkPin } from "./verify-xlsx-integrity.mjs";

describe("xlsx supply-chain pin", () => {
  it("manifest, lockfile and notices all agree with the pinned tarball", () => {
    expect(checkPin()).toEqual([]);
  });

  it("rejects a lockfile whose resolved URL drifted off the pinned tarball", () => {
    const failures = checkPin({
      manifest: { dependencies: { xlsx: PINNED.url } },
      lock: {
        packages: {
          "node_modules/xlsx": {
            version: PINNED.version,
            resolved: "https://evil.example/xlsx-0.20.3.tgz",
            integrity: PINNED.integrity,
          },
        },
      },
      notices: `${PINNED.url} npm audit provenance`,
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("evil.example");
  });

  it("rejects a changed integrity hash instead of adopting it", () => {
    const failures = checkPin({
      manifest: { dependencies: { xlsx: PINNED.url } },
      lock: {
        packages: {
          "node_modules/xlsx": {
            version: PINNED.version,
            resolved: PINNED.url,
            integrity: "sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
          },
        },
      },
      notices: `${PINNED.url} npm audit provenance`,
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("Do NOT update this hash");
  });

  it("rejects a silent swap to the stale npm-registry package", () => {
    const failures = checkPin({
      manifest: { dependencies: { xlsx: "^0.18.5" } },
      lock: {
        packages: {
          "node_modules/xlsx": {
            version: "0.18.5",
            resolved: "https://registry.npmjs.org/xlsx/-/xlsx-0.18.5.tgz",
            integrity: "sha512-0000000000000000000000000000000000000000000A",
          },
        },
      },
      notices: `${PINNED.url} npm audit provenance`,
    });
    // Spec, version, resolved URL and integrity are all wrong — four findings.
    expect(failures.length).toBeGreaterThanOrEqual(4);
    expect(failures.join("\n")).toContain("NOT an approved equivalent");
  });

  it("requires the notices to disclose the npm audit / provenance gap", () => {
    const intact = {
      manifest: { dependencies: { xlsx: PINNED.url } },
      lock: {
        packages: {
          "node_modules/xlsx": {
            version: PINNED.version,
            resolved: PINNED.url,
            integrity: PINNED.integrity,
          },
        },
      },
    };
    expect(checkPin({ ...intact, notices: "just a package table" })).not.toEqual([]);
    expect(
      checkPin({ ...intact, notices: `${PINNED.url} outside npm audit, no provenance` }),
    ).toEqual([]);
  });
});
