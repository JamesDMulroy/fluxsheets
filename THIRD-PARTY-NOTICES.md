# Third-Party Notices — FluxSheets 0.3.2

Generated: 2026-08-25.

FluxSheets incorporates the third-party packages listed below. Source of truth is
the locked dependency graph (`app/package-lock.json` lockfileVersion 3,
`app/src-tauri/Cargo.lock`), not loose manifest ranges.

## Scope and policy notes

- **Production vs dev/test-only.** Only the lockfile *production* graph is listed.
  `hyperformula` (GPL-3.0-only) is a **dev/test-only** dependency
  (`devDependencies`, imported solely by `app/src/lib/formulaOracle.test.ts` as a
  test oracle); it is **not shipped** and is intentionally absent from this notice.
- **SheetJS `xlsx`** is pinned to the SheetJS CDN tarball `xlsx-0.20.3.tgz`
  (not the stale npm-registry 0.18.5); installed package metadata reports
  **Apache-2.0**. See the dedicated section below — it is the one production
  dependency outside the npm registry, and that has consequences worth stating
  plainly rather than leaving implicit.
- **MPL-2.0** appears in build-time tooling (`lightningcss` family) and in five
  Rust crates (`cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`,
  `selectors`). MPL-2.0 is file-level weak copyleft: notices + source
  availability (crates.io / npm registry) satisfy its terms for this distribution.
- **`r-efi`** is tri-licensed `Apache-2.0 OR LGPL-2.1-or-later OR MIT`; the MIT
  option is taken. No GPL/AGPL-only code ships in the production graph.
- **`webpki-root-certs` / `webpki-roots`** use CDLA-Permissive-2.0 (permissive
  data license for Mozilla root certificates).
- "build-time" packages are in the locked production graph (bundler/CSS toolchain)
  but are not shipped in the application bundle.
- Full license texts ship with each package on npm/crates.io; copyright holders
  are the respective package authors.

## Supply-chain exception — SheetJS `xlsx` (vendor tarball, not the npm registry)

`xlsx` is the only production dependency that is **not** installed from the npm
registry. SheetJS stopped publishing to npm after `0.18.5`; the current releases
are distributed only from the vendor CDN, so the manifest pins a URL dependency:

| | |
|---|---|
| Manifest spec | `"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"` |
| Locked version | `0.20.3` |
| Locked `resolved` | `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` |
| Locked `integrity` | `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==` |
| License | Apache-2.0 (per the package's own metadata) |
| Ships in app | yes — it is the XLSX import/export engine |

**What this costs us, stated exactly:**

- **`npm audit` does not cover it.** npm's advisory data is keyed by registry
  package + semver range; a URL dependency matches nothing, so a clean
  `npm audit --omit=dev` says nothing at all about this package. "0
  vulnerabilities" in the audit evidence must be read as "0 across the registry
  graph, `xlsx` not assessed".
- **No npm provenance or attestation.** There is no signed build attestation and
  no `npm audit signatures` coverage for a URL dependency.
- **No registry mirror.** If the CDN is unavailable, a clean `npm ci` cannot
  resolve the dependency at all.
- **The lockfile hash is the only integrity control**, and npm only enforces it
  at install time on a cache miss. A lockfile edit that changed the URL *and* the
  hash together would install a different artifact silently.

**What is in place instead:**

- The hash above is the pin. `app/scripts/verify-xlsx-integrity.mjs` re-checks the
  manifest spec, the locked version/URL/`integrity`, and the SHA-512 algorithm,
  and (without `--offline`) downloads the tarball from the pinned URL and
  verifies its bytes against the lockfile. The script never rewrites the
  lockfile: a hash change is a supply-chain event for a human to look at.
- The hosted `web` CI job runs it with the network check enabled, so every CI run
  proves the CDN is still serving the bytes this repo was locked against.
  `npm run gate` runs the offline half, so the pin cannot drift locally either.
- `app/src/services/xlsxService.test.ts` and `app/scripts/xlsx-fidelity.mjs`
  exercise the library's actual import/export behaviour.

**Why the dependency is not moved:** the npm-registry `xlsx` is `0.18.5`, three
minor versions behind and itself the subject of the advisories the CDN releases
fix. It is not an approved equivalent, so switching to it would be a downgrade,
not a remediation. Reassess if SheetJS resumes registry publishing.

## JavaScript / npm (production lock graph — 134 packages)

License distribution: MIT (97), Apache-2.0 (14), MPL-2.0 (12), MIT OR Apache-2.0 (5), ISC (3), Apache-2.0 OR MIT (1), BSD-3-Clause (1), 0BSD (1)

| Package | Version | License | Ships in app |
|---|---|---|---|
| @esbuild/aix-ppc64 | 0.25.12 | MIT | build-time |
| @esbuild/android-arm | 0.25.12 | MIT | build-time |
| @esbuild/android-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/android-x64 | 0.25.12 | MIT | build-time |
| @esbuild/darwin-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/darwin-x64 | 0.25.12 | MIT | build-time |
| @esbuild/freebsd-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/freebsd-x64 | 0.25.12 | MIT | build-time |
| @esbuild/linux-arm | 0.25.12 | MIT | build-time |
| @esbuild/linux-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/linux-ia32 | 0.25.12 | MIT | build-time |
| @esbuild/linux-loong64 | 0.25.12 | MIT | build-time |
| @esbuild/linux-mips64el | 0.25.12 | MIT | build-time |
| @esbuild/linux-ppc64 | 0.25.12 | MIT | build-time |
| @esbuild/linux-riscv64 | 0.25.12 | MIT | build-time |
| @esbuild/linux-s390x | 0.25.12 | MIT | build-time |
| @esbuild/linux-x64 | 0.25.12 | MIT | build-time |
| @esbuild/netbsd-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/netbsd-x64 | 0.25.12 | MIT | build-time |
| @esbuild/openbsd-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/openbsd-x64 | 0.25.12 | MIT | build-time |
| @esbuild/openharmony-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/sunos-x64 | 0.25.12 | MIT | build-time |
| @esbuild/win32-arm64 | 0.25.12 | MIT | build-time |
| @esbuild/win32-ia32 | 0.25.12 | MIT | build-time |
| @esbuild/win32-x64 | 0.25.12 | MIT | build-time |
| @jridgewell/gen-mapping | 0.3.13 | MIT | build-time |
| @jridgewell/remapping | 2.3.5 | MIT | build-time |
| @jridgewell/resolve-uri | 3.1.2 | MIT | build-time |
| @jridgewell/sourcemap-codec | 1.5.5 | MIT | build-time |
| @jridgewell/trace-mapping | 0.3.31 | MIT | build-time |
| @rollup/rollup-android-arm-eabi | 4.59.0 | MIT | build-time |
| @rollup/rollup-android-arm64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-darwin-arm64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-darwin-x64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-freebsd-arm64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-freebsd-x64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-arm-gnueabihf | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-arm-musleabihf | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-arm64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-arm64-musl | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-loong64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-loong64-musl | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-ppc64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-ppc64-musl | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-riscv64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-riscv64-musl | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-s390x-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-x64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-linux-x64-musl | 4.59.0 | MIT | build-time |
| @rollup/rollup-openbsd-x64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-openharmony-arm64 | 4.59.0 | MIT | build-time |
| @rollup/rollup-win32-arm64-msvc | 4.59.0 | MIT | build-time |
| @rollup/rollup-win32-ia32-msvc | 4.59.0 | MIT | build-time |
| @rollup/rollup-win32-x64-gnu | 4.59.0 | MIT | build-time |
| @rollup/rollup-win32-x64-msvc | 4.59.0 | MIT | build-time |
| @tailwindcss/node | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-android-arm64 | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-darwin-arm64 | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-darwin-x64 | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-freebsd-x64 | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-linux-arm-gnueabihf | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-linux-arm64-gnu | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-linux-arm64-musl | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-linux-x64-gnu | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-linux-x64-musl | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-wasm32-wasi | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-win32-arm64-msvc | 4.2.0 | MIT | build-time |
| @tailwindcss/oxide-win32-x64-msvc | 4.2.0 | MIT | build-time |
| @tailwindcss/vite | 4.2.0 | MIT | build-time |
| @tauri-apps/api | 2.10.1 | Apache-2.0 OR MIT | bundled |
| @tauri-apps/plugin-dialog | 2.6.0 | MIT OR Apache-2.0 | bundled |
| @tauri-apps/plugin-fs | 2.4.5 | MIT OR Apache-2.0 | bundled |
| @tauri-apps/plugin-http | 2.5.7 | MIT OR Apache-2.0 | bundled |
| @tauri-apps/plugin-shell | 2.3.5 | MIT OR Apache-2.0 | bundled |
| @tauri-apps/plugin-store | 2.4.2 | MIT OR Apache-2.0 | bundled |
| @types/estree | 1.0.8 | MIT | build-time |
| @types/node | 25.3.0 | MIT | build-time |
| @types/react | 19.2.14 | MIT | build-time |
| adler-32 | 1.3.1 | Apache-2.0 | bundled |
| adler-32 | 1.2.0 | Apache-2.0 | bundled |
| cfb | 1.2.2 | Apache-2.0 | bundled |
| codepage | 1.14.0 | Apache-2.0 | bundled |
| commander | 2.14.1 | MIT | bundled |
| commander | 2.17.1 | MIT | bundled |
| crc-32 | 1.2.2 | Apache-2.0 | bundled |
| csstype | 3.2.3 | MIT | build-time |
| detect-libc | 2.1.2 | Apache-2.0 | build-time |
| enhanced-resolve | 5.19.0 | MIT | build-time |
| esbuild | 0.25.12 | MIT | build-time |
| exit-on-epipe | 1.0.1 | Apache-2.0 | bundled |
| fdir | 6.5.0 | MIT | build-time |
| fflate | 0.3.11 | MIT | bundled |
| frac | 1.1.2 | Apache-2.0 | bundled |
| fsevents | 2.3.3 | MIT | build-time |
| graceful-fs | 4.2.11 | ISC | build-time |
| jiti | 2.6.1 | MIT | build-time |
| lightningcss | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-android-arm64 | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-darwin-arm64 | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-darwin-x64 | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-freebsd-x64 | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-linux-arm-gnueabihf | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-linux-arm64-gnu | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-linux-arm64-musl | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-linux-x64-gnu | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-linux-x64-musl | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-win32-arm64-msvc | 1.31.1 | MPL-2.0 | build-time |
| lightningcss-win32-x64-msvc | 1.31.1 | MPL-2.0 | build-time |
| lucide-react | 0.575.0 | ISC | bundled |
| magic-string | 0.30.21 | MIT | build-time |
| nanoid | 3.3.18 | MIT | build-time |
| picocolors | 1.1.1 | ISC | build-time |
| picomatch | 4.0.5 | MIT | build-time |
| postcss | 8.5.26 | MIT | build-time |
| printj | 1.1.2 | Apache-2.0 | bundled |
| react | 19.2.4 | MIT | bundled |
| react-dom | 19.2.4 | MIT | bundled |
| rollup | 4.59.0 | MIT | build-time |
| scheduler | 0.27.0 | MIT | bundled |
| source-map-js | 1.2.1 | BSD-3-Clause | build-time |
| ssf | 0.11.2 | Apache-2.0 | bundled |
| tailwindcss | 4.2.0 | MIT | build-time |
| tapable | 2.3.0 | MIT | build-time |
| tinyglobby | 0.2.15 | MIT | build-time |
| tslib | 2.8.1 | 0BSD | build-time |
| undici-types | 7.18.2 | MIT | build-time |
| vite | 6.4.3 | MIT | build-time |
| wmf | 1.0.2 | Apache-2.0 | bundled |
| word | 0.3.0 | Apache-2.0 | bundled |
| xlsx | 0.20.3 | Apache-2.0 | bundled |
| xlsx-js-style | 1.2.0 | Apache-2.0 | bundled |
| zustand | 5.0.11 | MIT | bundled |

## Rust / crates.io (production dependency graph — 540 crates)

Excludes dev-dependencies and build-dependencies (`cargo license
--avoid-dev-deps --avoid-build-deps`).

License distribution: Apache-2.0 OR MIT (321), MIT (117), Apache-2.0 OR MIT OR Zlib (23), Unicode-3.0 (18), Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT (14), MIT OR Unlicense (7), BSD-3-Clause (5), MPL-2.0 (5), Apache-2.0 OR ISC OR MIT (3), ISC (3), Apache-2.0 (3), BSD-3-Clause AND MIT (2), Apache-2.0 OR BSD-3-Clause (2), Apache-2.0 OR BSD-3-Clause OR MIT (2), CDLA-Permissive-2.0 (2), Apache-2.0 OR BSD-2-Clause OR MIT (2), 0BSD OR Apache-2.0 OR MIT (1), BSD-3-Clause OR MIT (1), Apache-2.0 AND MIT (1), Apache-2.0 OR CC0-1.0 OR MIT-0 (1), (Apache-2.0 OR MIT) AND BSD-3-Clause (1), Apache-2.0 OR BSD-1-Clause OR MIT (1), Zlib (1), Apache-2.0 OR LGPL-2.1-or-later OR MIT (1), Apache-2.0 AND ISC (1), Apache-2.0 OR BSL-1.0 (1), (Apache-2.0 OR MIT) AND Unicode-3.0 (1)

| Crate | Version | License |
|---|---|---|
| adler2 | 2.0.1 | 0BSD OR Apache-2.0 OR MIT |
| aho-corasick | 1.1.4 | MIT OR Unlicense |
| alloc-no-stdlib | 2.0.4 | BSD-3-Clause |
| alloc-stdlib | 0.2.2 | BSD-3-Clause |
| android_system_properties | 0.1.5 | Apache-2.0 OR MIT |
| anyhow | 1.0.103 | Apache-2.0 OR MIT |
| arbitrary | 1.4.2 | Apache-2.0 OR MIT |
| atk | 0.18.2 | MIT |
| atk-sys | 0.18.2 | MIT |
| atomic-waker | 1.1.2 | Apache-2.0 OR MIT |
| axum | 0.8.8 | MIT |
| axum-core | 0.5.6 | MIT |
| base64 | 0.21.7 | Apache-2.0 OR MIT |
| base64 | 0.22.1 | Apache-2.0 OR MIT |
| base64ct | 1.8.3 | Apache-2.0 OR MIT |
| bitflags | 1.3.2 | Apache-2.0 OR MIT |
| bitflags | 2.11.0 | Apache-2.0 OR MIT |
| block-buffer | 0.10.4 | Apache-2.0 OR MIT |
| block2 | 0.6.2 | MIT |
| brotli | 8.0.2 | BSD-3-Clause AND MIT |
| brotli-decompressor | 5.0.0 | BSD-3-Clause OR MIT |
| bumpalo | 3.20.2 | Apache-2.0 OR MIT |
| bytemuck | 1.25.0 | Apache-2.0 OR MIT OR Zlib |
| byteorder | 1.5.0 | MIT OR Unlicense |
| byteorder-lite | 0.1.0 | MIT OR Unlicense |
| bytes | 1.11.1 | MIT |
| cairo-rs | 0.18.5 | MIT |
| cairo-sys-rs | 0.18.2 | MIT |
| camino | 1.2.2 | Apache-2.0 OR MIT |
| cargo_metadata | 0.19.2 | MIT |
| cargo-platform | 0.1.9 | Apache-2.0 OR MIT |
| cesu8 | 1.1.0 | Apache-2.0 OR MIT |
| cfb | 0.7.3 | MIT |
| cfg-if | 1.0.4 | Apache-2.0 OR MIT |
| chacha20 | 0.10.1 | Apache-2.0 OR MIT |
| chrono | 0.4.43 | Apache-2.0 OR MIT |
| combine | 4.6.7 | MIT |
| const-oid | 0.9.6 | Apache-2.0 OR MIT |
| convert_case | 0.4.0 | MIT |
| cookie | 0.18.1 | Apache-2.0 OR MIT |
| cookie_store | 0.21.1 | Apache-2.0 OR MIT |
| cookie_store | 0.22.1 | Apache-2.0 OR MIT |
| core-foundation | 0.9.4 | Apache-2.0 OR MIT |
| core-foundation | 0.10.1 | Apache-2.0 OR MIT |
| core-foundation-sys | 0.8.7 | Apache-2.0 OR MIT |
| core-graphics | 0.24.0 | Apache-2.0 OR MIT |
| core-graphics-types | 0.2.0 | Apache-2.0 OR MIT |
| cpufeatures | 0.2.17 | Apache-2.0 OR MIT |
| cpufeatures | 0.3.0 | Apache-2.0 OR MIT |
| crc32fast | 1.5.0 | Apache-2.0 OR MIT |
| crossbeam-channel | 0.5.15 | Apache-2.0 OR MIT |
| crossbeam-utils | 0.8.21 | Apache-2.0 OR MIT |
| crypto-common | 0.1.7 | Apache-2.0 OR MIT |
| cssparser | 0.29.6 | MPL-2.0 |
| cssparser-macros | 0.6.1 | MPL-2.0 |
| ctor | 0.2.9 | Apache-2.0 OR MIT |
| curve25519-dalek | 4.1.3 | BSD-3-Clause |
| curve25519-dalek-derive | 0.1.1 | Apache-2.0 OR MIT |
| darling | 0.21.3 | MIT |
| darling_core | 0.21.3 | MIT |
| darling_macro | 0.21.3 | MIT |
| data-url | 0.3.2 | Apache-2.0 OR MIT |
| der | 0.7.10 | Apache-2.0 OR MIT |
| deranged | 0.5.8 | Apache-2.0 OR MIT |
| derive_arbitrary | 1.4.2 | Apache-2.0 OR MIT |
| derive_more | 0.99.20 | MIT |
| digest | 0.10.7 | Apache-2.0 OR MIT |
| dirs | 6.0.0 | Apache-2.0 OR MIT |
| dirs-sys | 0.5.0 | Apache-2.0 OR MIT |
| dispatch | 0.2.0 | MIT |
| dispatch2 | 0.3.0 | Apache-2.0 OR MIT OR Zlib |
| displaydoc | 0.2.5 | Apache-2.0 OR MIT |
| dlopen2 | 0.8.2 | MIT |
| dlopen2_derive | 0.4.3 | MIT |
| document-features | 0.2.12 | Apache-2.0 OR MIT |
| dpi | 0.1.2 | Apache-2.0 AND MIT |
| dtoa | 1.0.11 | Apache-2.0 OR MIT |
| dtoa-short | 0.3.5 | MPL-2.0 |
| dunce | 1.0.5 | Apache-2.0 OR CC0-1.0 OR MIT-0 |
| dyn-clone | 1.0.20 | Apache-2.0 OR MIT |
| ed25519 | 2.2.3 | Apache-2.0 OR MIT |
| ed25519-dalek | 2.2.0 | BSD-3-Clause |
| embed_plist | 1.2.2 | Apache-2.0 OR MIT |
| encoding_rs | 0.8.35 | (Apache-2.0 OR MIT) AND BSD-3-Clause |
| equivalent | 1.0.2 | Apache-2.0 OR MIT |
| erased-serde | 0.4.9 | Apache-2.0 OR MIT |
| errno | 0.3.14 | Apache-2.0 OR MIT |
| fastrand | 2.3.0 | Apache-2.0 OR MIT |
| fdeflate | 0.3.7 | Apache-2.0 OR MIT |
| fiat-crypto | 0.2.9 | Apache-2.0 OR BSD-1-Clause OR MIT |
| field-offset | 0.3.6 | Apache-2.0 OR MIT |
| filetime | 0.2.29 | Apache-2.0 OR MIT |
| flate2 | 1.1.9 | Apache-2.0 OR MIT |
| fnv | 1.0.7 | Apache-2.0 OR MIT |
| foldhash | 0.1.5 | Zlib |
| foreign-types | 0.3.2 | Apache-2.0 OR MIT |
| foreign-types | 0.5.0 | Apache-2.0 OR MIT |
| foreign-types-macros | 0.2.3 | Apache-2.0 OR MIT |
| foreign-types-shared | 0.1.1 | Apache-2.0 OR MIT |
| foreign-types-shared | 0.3.1 | Apache-2.0 OR MIT |
| form_urlencoded | 1.2.2 | Apache-2.0 OR MIT |
| futf | 0.1.5 | Apache-2.0 OR MIT |
| futures-channel | 0.3.32 | Apache-2.0 OR MIT |
| futures-core | 0.3.32 | Apache-2.0 OR MIT |
| futures-executor | 0.3.32 | Apache-2.0 OR MIT |
| futures-io | 0.3.32 | Apache-2.0 OR MIT |
| futures-macro | 0.3.32 | Apache-2.0 OR MIT |
| futures-sink | 0.3.32 | Apache-2.0 OR MIT |
| futures-task | 0.3.32 | Apache-2.0 OR MIT |
| futures-util | 0.3.32 | Apache-2.0 OR MIT |
| fxhash | 0.2.1 | Apache-2.0 OR MIT |
| gdk | 0.18.2 | MIT |
| gdk-pixbuf | 0.18.5 | MIT |
| gdk-pixbuf-sys | 0.18.0 | MIT |
| gdk-sys | 0.18.2 | MIT |
| gdkwayland-sys | 0.18.2 | MIT |
| gdkx11 | 0.18.2 | MIT |
| gdkx11-sys | 0.18.2 | MIT |
| generic-array | 0.14.7 | MIT |
| getrandom | 0.2.17 | Apache-2.0 OR MIT |
| getrandom | 0.3.4 | Apache-2.0 OR MIT |
| getrandom | 0.4.1 | Apache-2.0 OR MIT |
| gio | 0.18.4 | MIT |
| gio-sys | 0.18.1 | MIT |
| glib | 0.18.5 | MIT |
| glib-macros | 0.18.5 | MIT |
| glib-sys | 0.18.1 | MIT |
| glob | 0.3.3 | Apache-2.0 OR MIT |
| gobject-sys | 0.18.0 | MIT |
| gtk | 0.18.2 | MIT |
| gtk-sys | 0.18.2 | MIT |
| gtk3-macros | 0.18.2 | MIT |
| h2 | 0.4.18 | MIT |
| hashbrown | 0.12.3 | Apache-2.0 OR MIT |
| hashbrown | 0.15.5 | Apache-2.0 OR MIT |
| hashbrown | 0.16.1 | Apache-2.0 OR MIT |
| heck | 0.4.1 | Apache-2.0 OR MIT |
| heck | 0.5.0 | Apache-2.0 OR MIT |
| hex | 0.4.3 | Apache-2.0 OR MIT |
| hostname | 0.4.2 | MIT |
| html5ever | 0.29.1 | Apache-2.0 OR MIT |
| http | 1.4.0 | Apache-2.0 OR MIT |
| http-body | 1.0.1 | MIT |
| http-body-util | 0.1.3 | MIT |
| httparse | 1.10.1 | Apache-2.0 OR MIT |
| httpdate | 1.0.3 | Apache-2.0 OR MIT |
| hyper | 1.8.1 | MIT |
| hyper-rustls | 0.27.7 | Apache-2.0 OR ISC OR MIT |
| hyper-tls | 0.6.0 | Apache-2.0 OR MIT |
| hyper-util | 0.1.20 | MIT |
| iana-time-zone | 0.1.65 | Apache-2.0 OR MIT |
| iana-time-zone-haiku | 0.1.2 | Apache-2.0 OR MIT |
| ico | 0.5.0 | MIT |
| icu_collections | 2.1.1 | Unicode-3.0 |
| icu_locale_core | 2.1.1 | Unicode-3.0 |
| icu_normalizer | 2.1.1 | Unicode-3.0 |
| icu_normalizer_data | 2.1.1 | Unicode-3.0 |
| icu_properties | 2.1.2 | Unicode-3.0 |
| icu_properties_data | 2.1.2 | Unicode-3.0 |
| icu_provider | 2.1.1 | Unicode-3.0 |
| id-arena | 2.3.0 | Apache-2.0 OR MIT |
| ident_case | 1.0.1 | Apache-2.0 OR MIT |
| idna | 1.1.0 | Apache-2.0 OR MIT |
| idna_adapter | 1.2.1 | Apache-2.0 OR MIT |
| image | 0.25.9 | Apache-2.0 OR MIT |
| indexmap | 1.9.3 | Apache-2.0 OR MIT |
| indexmap | 2.13.0 | Apache-2.0 OR MIT |
| infer | 0.19.0 | MIT |
| ipnet | 2.11.0 | Apache-2.0 OR MIT |
| iri-string | 0.7.10 | Apache-2.0 OR MIT |
| is-docker | 0.2.0 | MIT |
| is-wsl | 0.4.0 | MIT |
| itoa | 1.0.17 | Apache-2.0 OR MIT |
| javascriptcore-rs | 1.1.2 | MIT |
| javascriptcore-rs-sys | 1.1.1 | MIT |
| jni | 0.21.1 | Apache-2.0 OR MIT |
| jni-sys | 0.3.0 | Apache-2.0 OR MIT |
| js-sys | 0.3.104 | Apache-2.0 OR MIT |
| json-patch | 3.0.1 | Apache-2.0 OR MIT |
| jsonptr | 0.6.3 | Apache-2.0 OR MIT |
| keyboard-types | 0.7.0 | Apache-2.0 OR MIT |
| keyring | 3.6.3 | Apache-2.0 OR MIT |
| kuchikiki | 0.8.8-speedreader | MIT |
| lazy_static | 1.5.0 | Apache-2.0 OR MIT |
| leb128fmt | 0.1.0 | Apache-2.0 OR MIT |
| libappindicator | 0.9.0 | Apache-2.0 OR MIT |
| libappindicator-sys | 0.9.0 | Apache-2.0 OR MIT |
| libc | 0.2.182 | Apache-2.0 OR MIT |
| libloading | 0.7.4 | ISC |
| libredox | 0.1.12 | MIT |
| linux-raw-sys | 0.12.1 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| litemap | 0.8.1 | Unicode-3.0 |
| litrs | 1.0.0 | Apache-2.0 OR MIT |
| lock_api | 0.4.14 | Apache-2.0 OR MIT |
| log | 0.4.29 | Apache-2.0 OR MIT |
| lru-slab | 0.1.2 | Apache-2.0 OR MIT OR Zlib |
| mac | 0.1.1 | Apache-2.0 OR MIT |
| markup5ever | 0.14.1 | Apache-2.0 OR MIT |
| match_token | 0.1.0 | Apache-2.0 OR MIT |
| matches | 0.1.10 | MIT |
| matchit | 0.8.4 | BSD-3-Clause AND MIT |
| memchr | 2.8.0 | MIT OR Unlicense |
| memoffset | 0.9.1 | MIT |
| mime | 0.3.17 | Apache-2.0 OR MIT |
| minisign-verify | 0.2.5 | MIT |
| miniz_oxide | 0.8.9 | Apache-2.0 OR MIT OR Zlib |
| mio | 1.1.1 | MIT |
| moxcms | 0.7.11 | Apache-2.0 OR BSD-3-Clause |
| muda | 0.17.1 | Apache-2.0 OR MIT |
| native-tls | 0.2.18 | Apache-2.0 OR MIT |
| ndk | 0.9.0 | Apache-2.0 OR MIT |
| ndk-context | 0.1.1 | Apache-2.0 OR MIT |
| ndk-sys | 0.6.0+11769913 | Apache-2.0 OR MIT |
| new_debug_unreachable | 1.0.6 | MIT |
| nodrop | 0.1.14 | Apache-2.0 OR MIT |
| num_enum | 0.7.5 | Apache-2.0 OR BSD-3-Clause OR MIT |
| num_enum_derive | 0.7.5 | Apache-2.0 OR BSD-3-Clause OR MIT |
| num-conv | 0.2.0 | Apache-2.0 OR MIT |
| num-traits | 0.2.19 | Apache-2.0 OR MIT |
| objc2 | 0.6.3 | MIT |
| objc2-app-kit | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-cloud-kit | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-data | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-foundation | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-graphics | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-image | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-text | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-core-video | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-encode | 4.1.0 | MIT |
| objc2-exception-helper | 0.1.1 | Apache-2.0 OR MIT OR Zlib |
| objc2-foundation | 0.3.2 | MIT |
| objc2-io-surface | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-javascript-core | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-osa-kit | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-quartz-core | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-security | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-ui-kit | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| objc2-web-kit | 0.3.2 | Apache-2.0 OR MIT OR Zlib |
| once_cell | 1.21.3 | Apache-2.0 OR MIT |
| open | 5.3.3 | MIT |
| openssl | 0.10.75 | Apache-2.0 |
| openssl-macros | 0.1.1 | Apache-2.0 OR MIT |
| openssl-probe | 0.2.1 | Apache-2.0 OR MIT |
| openssl-sys | 0.9.111 | MIT |
| option-ext | 0.2.0 | MPL-2.0 |
| os_pipe | 1.2.3 | MIT |
| osakit | 0.3.1 | Apache-2.0 OR MIT |
| pango | 0.18.3 | MIT |
| pango-sys | 0.18.0 | MIT |
| parking_lot | 0.12.5 | Apache-2.0 OR MIT |
| parking_lot_core | 0.9.12 | Apache-2.0 OR MIT |
| pathdiff | 0.2.3 | Apache-2.0 OR MIT |
| pem-rfc7468 | 0.7.0 | Apache-2.0 OR MIT |
| percent-encoding | 2.3.2 | Apache-2.0 OR MIT |
| phf | 0.8.0 | MIT |
| phf | 0.10.1 | MIT |
| phf | 0.11.3 | MIT |
| phf_generator | 0.10.0 | MIT |
| phf_generator | 0.11.3 | MIT |
| phf_macros | 0.10.0 | MIT |
| phf_macros | 0.11.3 | MIT |
| phf_shared | 0.8.0 | MIT |
| phf_shared | 0.10.0 | MIT |
| phf_shared | 0.11.3 | MIT |
| pin-project-lite | 0.2.16 | Apache-2.0 OR MIT |
| pin-utils | 0.1.0 | Apache-2.0 OR MIT |
| pkcs8 | 0.10.2 | Apache-2.0 OR MIT |
| plist | 1.10.0 | MIT |
| png | 0.17.16 | Apache-2.0 OR MIT |
| png | 0.18.1 | Apache-2.0 OR MIT |
| potential_utf | 0.1.4 | Unicode-3.0 |
| powerfmt | 0.2.0 | Apache-2.0 OR MIT |
| ppv-lite86 | 0.2.21 | Apache-2.0 OR MIT |
| precomputed-hash | 0.1.1 | MIT |
| prettyplease | 0.2.37 | Apache-2.0 OR MIT |
| proc-macro-crate | 1.3.1 | Apache-2.0 OR MIT |
| proc-macro-crate | 2.0.2 | Apache-2.0 OR MIT |
| proc-macro-crate | 3.4.0 | Apache-2.0 OR MIT |
| proc-macro-error | 1.0.4 | Apache-2.0 OR MIT |
| proc-macro-error-attr | 1.0.4 | Apache-2.0 OR MIT |
| proc-macro-hack | 0.5.20+deprecated | Apache-2.0 OR MIT |
| proc-macro2 | 1.0.106 | Apache-2.0 OR MIT |
| psl-types | 2.0.11 | Apache-2.0 OR MIT |
| publicsuffix | 2.3.0 | Apache-2.0 OR MIT |
| pxfm | 0.1.27 | Apache-2.0 OR BSD-3-Clause |
| quick-xml | 0.41.0 | MIT |
| quinn | 0.11.9 | Apache-2.0 OR MIT |
| quinn-proto | 0.11.17 | Apache-2.0 OR MIT |
| quinn-udp | 0.5.14 | Apache-2.0 OR MIT |
| quote | 1.0.44 | Apache-2.0 OR MIT |
| r-efi | 5.3.0 | Apache-2.0 OR LGPL-2.1-or-later OR MIT |
| rand | 0.8.6 | Apache-2.0 OR MIT |
| rand | 0.10.2 | Apache-2.0 OR MIT |
| rand_chacha | 0.3.1 | Apache-2.0 OR MIT |
| rand_core | 0.6.4 | Apache-2.0 OR MIT |
| rand_core | 0.10.1 | Apache-2.0 OR MIT |
| rand_pcg | 0.10.2 | Apache-2.0 OR MIT |
| raw-window-handle | 0.6.2 | Apache-2.0 OR MIT OR Zlib |
| redox_syscall | 0.5.18 | MIT |
| redox_users | 0.5.2 | MIT |
| ref-cast | 1.0.25 | Apache-2.0 OR MIT |
| ref-cast-impl | 1.0.25 | Apache-2.0 OR MIT |
| regex | 1.12.3 | Apache-2.0 OR MIT |
| regex-automata | 0.4.14 | Apache-2.0 OR MIT |
| regex-syntax | 0.8.9 | Apache-2.0 OR MIT |
| reqwest | 0.12.28 | Apache-2.0 OR MIT |
| reqwest | 0.13.2 | Apache-2.0 OR MIT |
| rfd | 0.16.0 | MIT |
| ring | 0.17.14 | Apache-2.0 AND ISC |
| rustc-hash | 2.1.1 | Apache-2.0 OR MIT |
| rustix | 1.1.4 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| rustls | 0.23.36 | Apache-2.0 OR ISC OR MIT |
| rustls-native-certs | 0.8.4 | Apache-2.0 OR ISC OR MIT |
| rustls-pki-types | 1.14.0 | Apache-2.0 OR MIT |
| rustls-platform-verifier | 0.6.2 | Apache-2.0 OR MIT |
| rustls-platform-verifier-android | 0.1.1 | Apache-2.0 OR MIT |
| rustls-webpki | 0.103.14 | ISC |
| rustversion | 1.0.22 | Apache-2.0 OR MIT |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 |
| same-file | 1.0.6 | MIT OR Unlicense |
| schannel | 0.1.28 | MIT |
| schemars | 0.8.22 | MIT |
| schemars | 0.9.0 | MIT |
| schemars | 1.2.1 | MIT |
| schemars_derive | 0.8.22 | MIT |
| scopeguard | 1.2.0 | Apache-2.0 OR MIT |
| security-framework | 2.11.1 | Apache-2.0 OR MIT |
| security-framework | 3.7.0 | Apache-2.0 OR MIT |
| security-framework-sys | 2.17.0 | Apache-2.0 OR MIT |
| selectors | 0.24.0 | MPL-2.0 |
| semver | 1.0.27 | Apache-2.0 OR MIT |
| serde | 1.0.228 | Apache-2.0 OR MIT |
| serde_core | 1.0.228 | Apache-2.0 OR MIT |
| serde_derive | 1.0.228 | Apache-2.0 OR MIT |
| serde_derive_internals | 0.29.1 | Apache-2.0 OR MIT |
| serde_json | 1.0.157 | Apache-2.0 OR MIT |
| serde_path_to_error | 0.1.20 | Apache-2.0 OR MIT |
| serde_repr | 0.1.20 | Apache-2.0 OR MIT |
| serde_spanned | 0.6.9 | Apache-2.0 OR MIT |
| serde_spanned | 1.0.4 | Apache-2.0 OR MIT |
| serde_urlencoded | 0.7.1 | Apache-2.0 OR MIT |
| serde_with | 3.16.1 | Apache-2.0 OR MIT |
| serde_with_macros | 3.16.1 | Apache-2.0 OR MIT |
| serde-untagged | 0.1.9 | Apache-2.0 OR MIT |
| serialize-to-javascript | 0.1.2 | Apache-2.0 OR MIT |
| serialize-to-javascript-impl | 0.1.2 | Apache-2.0 OR MIT |
| servo_arc | 0.2.0 | Apache-2.0 OR MIT |
| sha2 | 0.10.9 | Apache-2.0 OR MIT |
| shared_child | 1.1.1 | MIT |
| sigchld | 0.2.4 | MIT |
| signal-hook | 0.3.18 | Apache-2.0 OR MIT |
| signal-hook-registry | 1.4.8 | Apache-2.0 OR MIT |
| signature | 2.2.0 | Apache-2.0 OR MIT |
| simd-adler32 | 0.3.8 | MIT |
| siphasher | 0.3.11 | Apache-2.0 OR MIT |
| siphasher | 1.0.2 | Apache-2.0 OR MIT |
| slab | 0.4.12 | MIT |
| smallvec | 1.15.1 | Apache-2.0 OR MIT |
| socket2 | 0.6.2 | Apache-2.0 OR MIT |
| softbuffer | 0.4.8 | Apache-2.0 OR MIT |
| soup3 | 0.5.0 | MIT |
| soup3-sys | 0.5.0 | MIT |
| spki | 0.7.3 | Apache-2.0 OR MIT |
| stable_deref_trait | 1.2.1 | Apache-2.0 OR MIT |
| string_cache | 0.8.9 | Apache-2.0 OR MIT |
| strsim | 0.11.1 | MIT |
| subtle | 2.6.1 | BSD-3-Clause |
| swift-rs | 1.0.7 | Apache-2.0 OR MIT |
| syn | 1.0.109 | Apache-2.0 OR MIT |
| syn | 2.0.117 | Apache-2.0 OR MIT |
| sync_wrapper | 1.0.2 | Apache-2.0 |
| synstructure | 0.13.2 | MIT |
| system-configuration | 0.7.0 | Apache-2.0 OR MIT |
| system-configuration-sys | 0.6.0 | Apache-2.0 OR MIT |
| tao | 0.34.5 | Apache-2.0 |
| tao-macros | 0.1.3 | Apache-2.0 OR MIT |
| tar | 0.4.46 | Apache-2.0 OR MIT |
| tauri | 2.10.2 | Apache-2.0 OR MIT |
| tauri-codegen | 2.5.4 | Apache-2.0 OR MIT |
| tauri-macros | 2.5.4 | Apache-2.0 OR MIT |
| tauri-plugin-dialog | 2.6.0 | Apache-2.0 OR MIT |
| tauri-plugin-fs | 2.4.5 | Apache-2.0 OR MIT |
| tauri-plugin-http | 2.5.7 | Apache-2.0 OR MIT |
| tauri-plugin-shell | 2.3.5 | Apache-2.0 OR MIT |
| tauri-plugin-store | 2.4.2 | Apache-2.0 OR MIT |
| tauri-plugin-updater | 2.10.1 | Apache-2.0 OR MIT |
| tauri-runtime | 2.10.0 | Apache-2.0 OR MIT |
| tauri-runtime-wry | 2.10.0 | Apache-2.0 OR MIT |
| tauri-utils | 2.8.2 | Apache-2.0 OR MIT |
| tempfile | 3.25.0 | Apache-2.0 OR MIT |
| tendril | 0.4.3 | Apache-2.0 OR MIT |
| thiserror | 1.0.69 | Apache-2.0 OR MIT |
| thiserror | 2.0.18 | Apache-2.0 OR MIT |
| thiserror-impl | 1.0.69 | Apache-2.0 OR MIT |
| thiserror-impl | 2.0.18 | Apache-2.0 OR MIT |
| time | 0.3.47 | Apache-2.0 OR MIT |
| time-core | 0.1.8 | Apache-2.0 OR MIT |
| time-macros | 0.2.27 | Apache-2.0 OR MIT |
| tinystr | 0.8.2 | Unicode-3.0 |
| tinyvec | 1.10.0 | Apache-2.0 OR MIT OR Zlib |
| tinyvec_macros | 0.1.1 | Apache-2.0 OR MIT OR Zlib |
| tokio | 1.49.0 | MIT |
| tokio-macros | 2.6.0 | MIT |
| tokio-native-tls | 0.3.1 | MIT |
| tokio-rustls | 0.26.4 | Apache-2.0 OR MIT |
| tokio-util | 0.7.18 | MIT |
| toml | 0.9.12+spec-1.1.0 | Apache-2.0 OR MIT |
| toml_datetime | 0.6.3 | Apache-2.0 OR MIT |
| toml_datetime | 0.7.5+spec-1.1.0 | Apache-2.0 OR MIT |
| toml_edit | 0.19.15 | Apache-2.0 OR MIT |
| toml_edit | 0.20.2 | Apache-2.0 OR MIT |
| toml_edit | 0.23.10+spec-1.0.0 | Apache-2.0 OR MIT |
| toml_parser | 1.0.9+spec-1.1.0 | Apache-2.0 OR MIT |
| toml_writer | 1.0.6+spec-1.1.0 | Apache-2.0 OR MIT |
| tower | 0.5.3 | MIT |
| tower-http | 0.6.8 | MIT |
| tower-layer | 0.3.3 | MIT |
| tower-service | 0.3.3 | MIT |
| tracing | 0.1.44 | MIT |
| tracing-attributes | 0.1.31 | MIT |
| tracing-core | 0.1.36 | MIT |
| tray-icon | 0.21.3 | Apache-2.0 OR MIT |
| try-lock | 0.2.5 | MIT |
| typeid | 1.0.3 | Apache-2.0 OR MIT |
| typenum | 1.19.0 | Apache-2.0 OR MIT |
| unic-char-property | 0.9.0 | Apache-2.0 OR MIT |
| unic-char-range | 0.9.0 | Apache-2.0 OR MIT |
| unic-common | 0.9.0 | Apache-2.0 OR MIT |
| unic-ucd-ident | 0.9.0 | Apache-2.0 OR MIT |
| unic-ucd-version | 0.9.0 | Apache-2.0 OR MIT |
| unicode-ident | 1.0.24 | (Apache-2.0 OR MIT) AND Unicode-3.0 |
| unicode-segmentation | 1.12.0 | Apache-2.0 OR MIT |
| unicode-xid | 0.2.6 | Apache-2.0 OR MIT |
| untrusted | 0.9.0 | ISC |
| url | 2.5.8 | Apache-2.0 OR MIT |
| urlpattern | 0.3.0 | MIT |
| utf-8 | 0.7.6 | Apache-2.0 OR MIT |
| utf8_iter | 1.0.4 | Apache-2.0 OR MIT |
| uuid | 1.21.0 | Apache-2.0 OR MIT |
| walkdir | 2.5.0 | MIT OR Unlicense |
| want | 0.3.1 | MIT |
| wasi | 0.11.1+wasi-snapshot-preview1 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wasip2 | 1.0.2+wasi-0.2.9 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wasip3 | 0.4.0+wasi-0.3.0-rc-2026-01-06 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wasm-bindgen | 0.2.127 | Apache-2.0 OR MIT |
| wasm-bindgen-futures | 0.4.77 | Apache-2.0 OR MIT |
| wasm-bindgen-macro | 0.2.127 | Apache-2.0 OR MIT |
| wasm-bindgen-macro-support | 0.2.127 | Apache-2.0 OR MIT |
| wasm-bindgen-shared | 0.2.127 | Apache-2.0 OR MIT |
| wasm-encoder | 0.244.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wasm-metadata | 0.244.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wasm-streams | 0.5.0 | Apache-2.0 OR MIT |
| wasmparser | 0.244.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| web-sys | 0.3.104 | Apache-2.0 OR MIT |
| web-time | 1.1.0 | Apache-2.0 OR MIT |
| webkit2gtk | 2.0.2 | MIT |
| webkit2gtk-sys | 2.0.2 | MIT |
| webpki-root-certs | 1.0.8 | CDLA-Permissive-2.0 |
| webpki-roots | 1.0.6 | CDLA-Permissive-2.0 |
| webview2-com | 0.38.2 | MIT |
| webview2-com-macros | 0.8.1 | MIT |
| webview2-com-sys | 0.38.2 | MIT |
| winapi | 0.3.9 | Apache-2.0 OR MIT |
| winapi-i686-pc-windows-gnu | 0.4.0 | Apache-2.0 OR MIT |
| winapi-util | 0.1.11 | MIT OR Unlicense |
| winapi-x86_64-pc-windows-gnu | 0.4.0 | Apache-2.0 OR MIT |
| window-vibrancy | 0.6.0 | Apache-2.0 OR MIT |
| windows | 0.61.3 | Apache-2.0 OR MIT |
| windows_aarch64_gnullvm | 0.42.2 | Apache-2.0 OR MIT |
| windows_aarch64_gnullvm | 0.52.6 | Apache-2.0 OR MIT |
| windows_aarch64_gnullvm | 0.53.1 | Apache-2.0 OR MIT |
| windows_aarch64_msvc | 0.42.2 | Apache-2.0 OR MIT |
| windows_aarch64_msvc | 0.52.6 | Apache-2.0 OR MIT |
| windows_aarch64_msvc | 0.53.1 | Apache-2.0 OR MIT |
| windows_i686_gnu | 0.42.2 | Apache-2.0 OR MIT |
| windows_i686_gnu | 0.52.6 | Apache-2.0 OR MIT |
| windows_i686_gnu | 0.53.1 | Apache-2.0 OR MIT |
| windows_i686_gnullvm | 0.52.6 | Apache-2.0 OR MIT |
| windows_i686_gnullvm | 0.53.1 | Apache-2.0 OR MIT |
| windows_i686_msvc | 0.42.2 | Apache-2.0 OR MIT |
| windows_i686_msvc | 0.52.6 | Apache-2.0 OR MIT |
| windows_i686_msvc | 0.53.1 | Apache-2.0 OR MIT |
| windows_x86_64_gnu | 0.42.2 | Apache-2.0 OR MIT |
| windows_x86_64_gnu | 0.52.6 | Apache-2.0 OR MIT |
| windows_x86_64_gnu | 0.53.1 | Apache-2.0 OR MIT |
| windows_x86_64_gnullvm | 0.42.2 | Apache-2.0 OR MIT |
| windows_x86_64_gnullvm | 0.52.6 | Apache-2.0 OR MIT |
| windows_x86_64_gnullvm | 0.53.1 | Apache-2.0 OR MIT |
| windows_x86_64_msvc | 0.42.2 | Apache-2.0 OR MIT |
| windows_x86_64_msvc | 0.52.6 | Apache-2.0 OR MIT |
| windows_x86_64_msvc | 0.53.1 | Apache-2.0 OR MIT |
| windows-collections | 0.2.0 | Apache-2.0 OR MIT |
| windows-core | 0.61.2 | Apache-2.0 OR MIT |
| windows-core | 0.62.2 | Apache-2.0 OR MIT |
| windows-future | 0.2.1 | Apache-2.0 OR MIT |
| windows-implement | 0.60.2 | Apache-2.0 OR MIT |
| windows-interface | 0.59.3 | Apache-2.0 OR MIT |
| windows-link | 0.1.3 | Apache-2.0 OR MIT |
| windows-link | 0.2.1 | Apache-2.0 OR MIT |
| windows-numerics | 0.2.0 | Apache-2.0 OR MIT |
| windows-registry | 0.6.1 | Apache-2.0 OR MIT |
| windows-result | 0.3.4 | Apache-2.0 OR MIT |
| windows-result | 0.4.1 | Apache-2.0 OR MIT |
| windows-strings | 0.4.2 | Apache-2.0 OR MIT |
| windows-strings | 0.5.1 | Apache-2.0 OR MIT |
| windows-sys | 0.45.0 | Apache-2.0 OR MIT |
| windows-sys | 0.52.0 | Apache-2.0 OR MIT |
| windows-sys | 0.59.0 | Apache-2.0 OR MIT |
| windows-sys | 0.60.2 | Apache-2.0 OR MIT |
| windows-sys | 0.61.2 | Apache-2.0 OR MIT |
| windows-targets | 0.42.2 | Apache-2.0 OR MIT |
| windows-targets | 0.52.6 | Apache-2.0 OR MIT |
| windows-targets | 0.53.5 | Apache-2.0 OR MIT |
| windows-threading | 0.1.0 | Apache-2.0 OR MIT |
| windows-version | 0.1.7 | Apache-2.0 OR MIT |
| winnow | 0.5.40 | MIT |
| winnow | 0.7.14 | MIT |
| wit-bindgen | 0.51.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wit-bindgen-core | 0.51.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wit-bindgen-rust | 0.51.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wit-bindgen-rust-macro | 0.51.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wit-component | 0.244.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| wit-parser | 0.244.0 | Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT |
| writeable | 0.6.2 | Unicode-3.0 |
| wry | 0.54.2 | Apache-2.0 OR MIT |
| x11 | 2.21.0 | MIT |
| x11-dl | 2.21.0 | MIT |
| xattr | 1.6.1 | Apache-2.0 OR MIT |
| yoke | 0.8.1 | Unicode-3.0 |
| yoke-derive | 0.8.1 | Unicode-3.0 |
| zerocopy | 0.8.39 | Apache-2.0 OR BSD-2-Clause OR MIT |
| zerocopy-derive | 0.8.39 | Apache-2.0 OR BSD-2-Clause OR MIT |
| zerofrom | 0.1.6 | Unicode-3.0 |
| zerofrom-derive | 0.1.6 | Unicode-3.0 |
| zeroize | 1.8.2 | Apache-2.0 OR MIT |
| zerotrie | 0.2.3 | Unicode-3.0 |
| zerovec | 0.11.5 | Unicode-3.0 |
| zerovec-derive | 0.11.2 | Unicode-3.0 |
| zip | 4.6.1 | MIT |
| zmij | 1.0.21 | MIT |
