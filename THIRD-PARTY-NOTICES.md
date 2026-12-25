# Third-Party Notices — FluxSheets 0.3.4

Generated: 2026-12-25.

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
- No GPL/AGPL-only code ships in the production graph.
- **`webpki-roots`** uses CDLA-Permissive-2.0 (permissive data license for
  Mozilla root certificates).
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

## JavaScript / npm (production lock graph — 133 packages)

License distribution: MIT (102), Apache-2.0 (14), MPL-2.0 (12), ISC (2), Apache-2.0 OR MIT (1), BSD-3-Clause (1), 0BSD (1)

| Package | Version | License | Ships in app |
|---|---|---|---|
| @emnapi/core | 1.8.1 | MIT | build-time |
| @emnapi/runtime | 1.8.1 | MIT | build-time |
| @emnapi/wasi-threads | 1.1.0 | MIT | build-time |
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
| @jridgewell/sourcemap-codec | 1.6.0 | MIT | build-time |
| @jridgewell/trace-mapping | 0.3.31 | MIT | build-time |
| @napi-rs/wasm-runtime | 1.1.1 | MIT | build-time |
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
| @tauri-apps/api | 2.13.0 | Apache-2.0 OR MIT | bundled |
| @tybys/wasm-util | 0.10.1 | MIT | build-time |
| @types/estree | 1.0.8 | MIT | build-time |
| @types/node | 25.3.0 | MIT | build-time |
| @types/react | 19.2.14 | MIT | build-time |
| adler-32 | 1.2.0 | Apache-2.0 | bundled |
| adler-32 | 1.3.1 | Apache-2.0 | bundled |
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
| magic-string | 0.30.21 | MIT | build-time |
| nanoid | 3.3.18 | MIT | build-time |
| picocolors | 1.1.1 | ISC | build-time |
| picomatch | 4.0.7 | MIT | build-time |
| postcss | 8.5.26 | MIT | build-time |
| printj | 1.1.2 | Apache-2.0 | bundled |
| react | 19.2.4 | MIT | bundled |
| react-dom | 19.2.4 | MIT | bundled |
| rollup | 4.59.0 | MIT | build-time |
| scheduler | 0.27.0 | MIT | bundled |
| source-map-js | 1.2.4 | BSD-3-Clause | build-time |
| ssf | 0.11.2 | Apache-2.0 | bundled |
| tailwindcss | 4.2.0 | MIT | build-time |
| tapable | 2.3.0 | MIT | build-time |
| tinyglobby | 0.2.17 | MIT | build-time |
| tslib | 2.8.1 | 0BSD | build-time |
| undici-types | 7.18.2 | MIT | build-time |
| vite | 6.4.6 | MIT | build-time |
| wmf | 1.0.2 | Apache-2.0 | bundled |
| word | 0.3.0 | Apache-2.0 | bundled |
| xlsx | 0.20.3 | Apache-2.0 | bundled |
| xlsx-js-style | 1.2.0 | Apache-2.0 | bundled |
| zustand | 5.0.11 | MIT | bundled |

## Rust / crates.io (production dependency graph — 283 crates)

Resolved with `cargo metadata` for the Windows x64 target, the only platform
FluxSheets ships for. Excludes dev-dependencies and build-dependencies.

License distribution: MIT OR Apache-2.0 (143), MIT (51), Apache-2.0 OR MIT (28), Unicode-3.0 (18), Unlicense OR MIT (7), MPL-2.0 (5), BSD-3-Clause (3), Zlib OR Apache-2.0 OR MIT (2), Zlib (2), Apache-2.0 OR ISC OR MIT (2), MIT OR Apache-2.0 OR Zlib (2), MIT OR Zlib OR Apache-2.0 (2), BSD-3-Clause OR Apache-2.0 (2), ISC (2), Apache-2.0 (2), 0BSD OR MIT OR Apache-2.0 (1), BSD-3-Clause AND MIT (1), BSD-3-Clause OR MIT (1), Apache-2.0 AND MIT (1), CC0-1.0 OR MIT-0 OR Apache-2.0 (1), (Apache-2.0 OR MIT) AND BSD-3-Clause (1), Apache-2.0  OR  MIT (1), MIT AND BSD-3-Clause (1), Apache-2.0 AND ISC (1), Apache-2.0 OR BSL-1.0 (1), (MIT OR Apache-2.0) AND Unicode-3.0 (1), CDLA-Permissive-2.0 (1)

| Crate | Version | License |
|---|---|---|
| adler2 | 2.0.1 | 0BSD OR MIT OR Apache-2.0 |
| aho-corasick | 1.1.5 | Unlicense OR MIT |
| alloc-no-stdlib | 3.0.0 | BSD-3-Clause |
| alloc-stdlib | 0.3.0 | BSD-3-Clause |
| anyhow | 1.0.105 | MIT OR Apache-2.0 |
| atomic-waker | 1.1.2 | Apache-2.0 OR MIT |
| axum | 0.8.9 | MIT |
| axum-core | 0.5.6 | MIT |
| base64 | 0.22.1 | MIT OR Apache-2.0 |
| base64 | 0.23.1 | MIT OR Apache-2.0 |
| bit-set | 0.11.1 | Apache-2.0 OR MIT |
| bit-vec | 0.10.2 | Apache-2.0 OR MIT |
| bitflags | 2.13.2 | MIT OR Apache-2.0 |
| block-buffer | 0.12.3 | MIT OR Apache-2.0 |
| brotli | 9.1.6 | BSD-3-Clause AND MIT |
| brotli-decompressor | 6.4.2 | BSD-3-Clause OR MIT |
| bytemuck | 1.25.2 | Zlib OR Apache-2.0 OR MIT |
| byteorder | 1.5.1 | Unlicense OR MIT |
| byteorder-lite | 0.1.0 | Unlicense OR MIT |
| bytes | 1.12.2 | MIT |
| camino | 1.2.6 | MIT OR Apache-2.0 |
| cargo-platform | 0.3.5 | MIT OR Apache-2.0 |
| cargo_metadata | 0.23.1 | MIT |
| cfb | 0.14.0 | MIT |
| cfg-if | 1.0.5 | MIT OR Apache-2.0 |
| chacha20 | 0.10.2 | MIT OR Apache-2.0 |
| const-oid | 0.10.3 | Apache-2.0 OR MIT |
| cookie | 0.18.4 | MIT OR Apache-2.0 |
| core_detect | 1.0.0 | MIT OR Apache-2.0 |
| cpufeatures | 0.3.2 | MIT OR Apache-2.0 |
| crc32fast | 1.5.6 | MIT OR Apache-2.0 |
| crossbeam-channel | 0.5.17 | MIT OR Apache-2.0 |
| crossbeam-utils | 0.8.23 | MIT OR Apache-2.0 |
| crypto-common | 0.2.2 | MIT OR Apache-2.0 |
| cssparser | 0.38.0 | MPL-2.0 |
| cssparser-macros | 0.7.1 | MPL-2.0 |
| ctor | 1.0.15 | Apache-2.0 OR MIT |
| darling | 0.24.1 | MIT |
| darling_core | 0.24.1 | MIT |
| darling_macro | 0.24.1 | MIT |
| deranged | 0.5.9 | MIT OR Apache-2.0 |
| derive_more | 2.1.1 | MIT |
| derive_more-impl | 2.1.1 | MIT |
| digest | 0.11.3 | MIT OR Apache-2.0 |
| dirs | 7.0.0 | MIT OR Apache-2.0 |
| dirs-sys | 0.5.0 | MIT OR Apache-2.0 |
| displaydoc | 0.2.7 | MIT OR Apache-2.0 |
| dom_query | 0.30.1 | MIT |
| dpi | 0.1.2 | Apache-2.0 AND MIT |
| dtoa | 1.0.11 | MIT OR Apache-2.0 |
| dtoa-short | 0.3.5 | MPL-2.0 |
| dunce | 1.0.5 | CC0-1.0 OR MIT-0 OR Apache-2.0 |
| dyn-clone | 1.0.20 | MIT OR Apache-2.0 |
| encoding_rs | 0.8.44 | (Apache-2.0 OR MIT) AND BSD-3-Clause |
| equivalent | 1.0.3 | Apache-2.0 OR MIT |
| erased-serde | 0.4.12 | MIT OR Apache-2.0 |
| fastrand | 2.5.0 | Apache-2.0 OR MIT |
| fdeflate | 0.3.7 | MIT OR Apache-2.0 |
| flate2 | 1.1.11 | MIT OR Apache-2.0 |
| fnv | 1.0.7 | Apache-2.0  OR  MIT |
| foldhash | 0.2.0 | Zlib |
| form_urlencoded | 1.2.3 | MIT OR Apache-2.0 |
| futures-channel | 0.3.34 | MIT OR Apache-2.0 |
| futures-core | 0.3.34 | MIT OR Apache-2.0 |
| futures-io | 0.3.34 | MIT OR Apache-2.0 |
| futures-macro | 0.3.34 | MIT OR Apache-2.0 |
| futures-sink | 0.3.34 | MIT OR Apache-2.0 |
| futures-task | 0.3.34 | MIT OR Apache-2.0 |
| futures-util | 0.3.34 | MIT OR Apache-2.0 |
| getrandom | 0.2.17 | MIT OR Apache-2.0 |
| getrandom | 0.3.4 | MIT OR Apache-2.0 |
| getrandom | 0.4.4 | MIT OR Apache-2.0 |
| glob | 0.3.4 | MIT OR Apache-2.0 |
| h2 | 0.4.21 | MIT |
| hashbrown | 0.12.3 | MIT OR Apache-2.0 |
| hashbrown | 0.17.2 | MIT OR Apache-2.0 |
| heck | 0.5.0 | MIT OR Apache-2.0 |
| html5ever | 0.40.1 | MIT OR Apache-2.0 |
| http | 1.6.0 | MIT OR Apache-2.0 |
| http-body | 1.1.0 | MIT |
| http-body-util | 0.1.5 | MIT |
| httparse | 1.10.1 | MIT OR Apache-2.0 |
| httpdate | 1.0.4 | MIT OR Apache-2.0 |
| hybrid-array | 0.4.16 | MIT OR Apache-2.0 |
| hyper | 1.13.1 | MIT |
| hyper-rustls | 0.27.11 | Apache-2.0 OR ISC OR MIT |
| hyper-util | 0.1.22 | MIT |
| ico | 0.6.0 | MIT |
| icu_collections | 2.4.0 | Unicode-3.0 |
| icu_locale_core | 2.4.0 | Unicode-3.0 |
| icu_normalizer | 2.4.0 | Unicode-3.0 |
| icu_normalizer_data | 2.4.0 | Unicode-3.0 |
| icu_properties | 2.4.0 | Unicode-3.0 |
| icu_properties_data | 2.4.0 | Unicode-3.0 |
| icu_provider | 2.4.0 | Unicode-3.0 |
| ident_case | 1.0.1 | MIT OR Apache-2.0 |
| idna | 1.1.0 | MIT OR Apache-2.0 |
| idna_adapter | 1.2.2 | Apache-2.0 OR MIT |
| image | 0.25.10 | MIT OR Apache-2.0 |
| indexmap | 1.9.3 | Apache-2.0 OR MIT |
| indexmap | 2.15.0 | Apache-2.0 OR MIT |
| infer | 0.22.0 | MIT |
| ipnet | 2.12.3 | MIT OR Apache-2.0 |
| itoa | 1.0.19 | MIT OR Apache-2.0 |
| json-patch | 5.0.0 | MIT OR Apache-2.0 |
| jsonptr | 0.8.2 | MIT OR Apache-2.0 |
| keyboard-types | 0.8.3 | MIT OR Apache-2.0 |
| keyring | 3.6.3 | MIT OR Apache-2.0 |
| libc | 0.2.192 | MIT OR Apache-2.0 |
| litemap | 0.8.3 | Unicode-3.0 |
| lock_api | 0.4.14 | MIT OR Apache-2.0 |
| log | 0.4.35 | MIT OR Apache-2.0 |
| lru-slab | 0.1.3 | MIT OR Apache-2.0 OR Zlib |
| markup5ever | 0.40.0 | MIT OR Apache-2.0 |
| matchit | 0.8.4 | MIT AND BSD-3-Clause |
| memchr | 2.8.4 | Unlicense OR MIT |
| mime | 0.3.18 | MIT OR Apache-2.0 |
| miniz_oxide | 0.8.9 | MIT OR Zlib OR Apache-2.0 |
| miniz_oxide | 0.9.1 | MIT OR Zlib OR Apache-2.0 |
| mio | 1.2.6 | MIT |
| moxcms | 0.8.2 | BSD-3-Clause OR Apache-2.0 |
| muda | 0.22.3 | Apache-2.0 OR MIT |
| multiversion_no_op | 1.0.0 | Apache-2.0 OR MIT |
| new_debug_unreachable | 1.0.6 | MIT |
| num-conv | 0.2.2 | MIT OR Apache-2.0 |
| num-traits | 0.2.19 | MIT OR Apache-2.0 |
| once_cell | 1.21.4 | MIT OR Apache-2.0 |
| option-ext | 0.2.0 | MPL-2.0 |
| parking_lot | 0.12.5 | MIT OR Apache-2.0 |
| parking_lot_core | 0.9.12 | MIT OR Apache-2.0 |
| percent-encoding | 2.3.2 | MIT OR Apache-2.0 |
| phf | 0.14.0 | MIT |
| phf_generator | 0.14.0 | MIT |
| phf_macros | 0.14.0 | MIT |
| phf_shared | 0.14.0 | MIT |
| pin-project-lite | 0.2.19 | Apache-2.0 OR MIT |
| plist | 1.11.0 | MIT |
| png | 0.18.1 | MIT OR Apache-2.0 |
| potential_utf | 0.1.6 | Unicode-3.0 |
| powerfmt | 0.2.1 | MIT OR Apache-2.0 |
| precomputed-hash | 0.1.1 | MIT |
| proc-macro2 | 1.0.107 | MIT OR Apache-2.0 |
| pxfm | 0.2.3 | BSD-3-Clause OR Apache-2.0 |
| quick-xml | 0.42.0 | MIT |
| quinn | 0.11.12 | MIT OR Apache-2.0 |
| quinn-proto | 0.11.19 | MIT OR Apache-2.0 |
| quinn-udp | 0.5.16 | MIT OR Apache-2.0 |
| quote | 1.0.47 | MIT OR Apache-2.0 |
| rand | 0.10.5 | MIT OR Apache-2.0 |
| rand_core | 0.10.1 | MIT OR Apache-2.0 |
| rand_pcg | 0.10.3 | MIT OR Apache-2.0 |
| raw-window-handle | 0.6.2 | MIT OR Apache-2.0 OR Zlib |
| regex | 1.13.2 | MIT OR Apache-2.0 |
| regex-automata | 0.4.19 | MIT OR Apache-2.0 |
| regex-syntax | 0.8.12 | MIT OR Apache-2.0 |
| reqwest | 0.12.28 | MIT OR Apache-2.0 |
| rfd | 0.18.0 | MIT |
| ring | 0.17.14 | Apache-2.0 AND ISC |
| rustc-hash | 2.1.5 | Apache-2.0 OR MIT |
| rustls | 0.23.49 | Apache-2.0 OR ISC OR MIT |
| rustls-pki-types | 1.16.0 | MIT OR Apache-2.0 |
| rustls-webpki | 0.103.17 | ISC |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 |
| same-file | 1.0.6 | Unlicense OR MIT |
| schemars | 0.8.22 | MIT |
| schemars_derive | 0.8.22 | MIT |
| scopeguard | 1.2.0 | MIT OR Apache-2.0 |
| selectors | 0.41.0 | MPL-2.0 |
| semver | 1.0.28 | MIT OR Apache-2.0 |
| serde | 1.0.230 | MIT OR Apache-2.0 |
| serde-untagged | 0.1.9 | MIT OR Apache-2.0 |
| serde_core | 1.0.230 | MIT OR Apache-2.0 |
| serde_derive | 1.0.230 | MIT OR Apache-2.0 |
| serde_derive_internals | 0.29.1 | MIT OR Apache-2.0 |
| serde_json | 1.0.157 | MIT OR Apache-2.0 |
| serde_path_to_error | 0.1.20 | MIT OR Apache-2.0 |
| serde_repr | 0.1.21 | MIT OR Apache-2.0 |
| serde_spanned | 1.1.3 | MIT OR Apache-2.0 |
| serde_urlencoded | 0.7.1 | MIT OR Apache-2.0 |
| serde_with | 3.25.0 | MIT OR Apache-2.0 |
| serde_with_macros | 3.25.0 | MIT OR Apache-2.0 |
| serialize-to-javascript | 0.1.2 | MIT OR Apache-2.0 |
| serialize-to-javascript-impl | 0.1.2 | MIT OR Apache-2.0 |
| servo_arc | 0.5.0 | MIT OR Apache-2.0 |
| sha2 | 0.11.3 | MIT OR Apache-2.0 |
| simd-adler32 | 0.3.10 | MIT |
| simdutf8 | 0.1.5 | MIT OR Apache-2.0 |
| siphasher | 1.0.6 | MIT OR Apache-2.0 |
| slab | 0.4.12 | MIT |
| smallvec | 1.16.7 | MIT OR Apache-2.0 |
| socket2 | 0.6.7 | MIT OR Apache-2.0 |
| stable_deref_trait | 1.2.1 | MIT OR Apache-2.0 |
| string_cache | 0.11.0 | MIT OR Apache-2.0 |
| strsim | 0.11.1 | MIT |
| subtle | 2.6.1 | BSD-3-Clause |
| syn | 2.0.119 | MIT OR Apache-2.0 |
| syn | 3.0.10 | MIT OR Apache-2.0 |
| sync_wrapper | 1.0.3 | Apache-2.0 |
| synstructure | 0.14.0 | MIT |
| tao | 0.38.0 | Apache-2.0 |
| tauri | 2.13.1 | Apache-2.0 OR MIT |
| tauri-codegen | 2.8.1 | Apache-2.0 OR MIT |
| tauri-macros | 2.8.1 | Apache-2.0 OR MIT |
| tauri-plugin-dialog | 2.9.0 | Apache-2.0 OR MIT |
| tauri-plugin-fs | 2.8.0 | Apache-2.0 OR MIT |
| tauri-runtime | 2.13.1 | Apache-2.0 OR MIT |
| tauri-runtime-wry | 2.14.0 | Apache-2.0 OR MIT |
| tauri-utils | 2.11.1 | Apache-2.0 OR MIT |
| tendril | 0.5.1 | MIT OR Apache-2.0 |
| thiserror | 2.0.24 | MIT OR Apache-2.0 |
| thiserror-impl | 2.0.24 | MIT OR Apache-2.0 |
| time | 0.3.55 | MIT OR Apache-2.0 |
| time-core | 0.1.9 | MIT OR Apache-2.0 |
| time-macros | 0.2.32 | MIT OR Apache-2.0 |
| tinystr | 0.8.5 | Unicode-3.0 |
| tinyvec | 1.13.3 | Zlib OR Apache-2.0 OR MIT |
| tokio | 1.55.0 | MIT |
| tokio-macros | 2.7.2 | MIT |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 |
| tokio-util | 0.7.20 | MIT |
| toml | 1.2.3+spec-1.1.0 | MIT OR Apache-2.0 |
| toml_datetime | 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 |
| toml_parser | 1.1.7+spec-1.1.0 | MIT OR Apache-2.0 |
| toml_writer | 1.2.0+spec-1.1.0 | MIT OR Apache-2.0 |
| tower | 0.5.3 | MIT |
| tower-http | 0.6.11 | MIT |
| tower-layer | 0.3.3 | MIT |
| tower-service | 0.3.3 | MIT |
| tracing | 0.1.45 | MIT |
| tracing-core | 0.1.37 | MIT |
| tray-icon | 0.27.0 | MIT OR Apache-2.0 |
| try-lock | 0.2.5 | MIT |
| typeid | 1.0.3 | MIT OR Apache-2.0 |
| typenum | 1.20.1 | MIT OR Apache-2.0 |
| unicode-ident | 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 |
| unicode-segmentation | 1.14.0 | MIT OR Apache-2.0 |
| untrusted | 0.9.0 | ISC |
| url | 2.5.9 | MIT OR Apache-2.0 |
| urlpattern | 0.6.0 | MIT |
| utf8_iter | 1.1.0 | Apache-2.0 OR MIT |
| utf_types | 1.0.0 | Apache-2.0 OR MIT |
| uuid | 1.30.0 | Apache-2.0 OR MIT |
| walkdir | 2.5.1 | Unlicense OR MIT |
| want | 0.3.2 | MIT |
| web-time | 1.1.0 | MIT OR Apache-2.0 |
| web_atoms | 0.3.0 | MIT OR Apache-2.0 |
| webpki-roots | 1.0.12 | CDLA-Permissive-2.0 |
| webview2-com | 0.39.1 | MIT |
| webview2-com-macros | 0.8.1 | MIT |
| webview2-com-sys | 0.39.1 | MIT |
| winapi-util | 0.1.11 | Unlicense OR MIT |
| window-vibrancy | 0.8.1 | Apache-2.0 OR MIT |
| windows | 0.62.2 | MIT OR Apache-2.0 |
| windows-collections | 0.3.2 | MIT OR Apache-2.0 |
| windows-core | 0.62.2 | MIT OR Apache-2.0 |
| windows-future | 0.3.2 | MIT OR Apache-2.0 |
| windows-implement | 0.60.2 | MIT OR Apache-2.0 |
| windows-interface | 0.59.3 | MIT OR Apache-2.0 |
| windows-link | 0.101.0 | MIT OR Apache-2.0 |
| windows-link | 0.2.1 | MIT OR Apache-2.0 |
| windows-numerics | 0.3.1 | MIT OR Apache-2.0 |
| windows-result | 0.4.1 | MIT OR Apache-2.0 |
| windows-strings | 0.5.1 | MIT OR Apache-2.0 |
| windows-sys | 0.101.0 | MIT OR Apache-2.0 |
| windows-sys | 0.60.2 | MIT OR Apache-2.0 |
| windows-sys | 0.61.2 | MIT OR Apache-2.0 |
| windows-targets | 0.53.5 | MIT OR Apache-2.0 |
| windows-threading | 0.2.1 | MIT OR Apache-2.0 |
| windows-version | 0.1.7 | MIT OR Apache-2.0 |
| windows_x86_64_msvc | 0.53.1 | MIT OR Apache-2.0 |
| winnow | 1.0.5 | MIT |
| writeable | 0.6.4 | Unicode-3.0 |
| wry | 0.58.2 | Apache-2.0 OR MIT |
| yoke | 0.8.4 | Unicode-3.0 |
| yoke-derive | 0.8.4 | Unicode-3.0 |
| zerofrom | 0.1.8 | Unicode-3.0 |
| zerofrom-derive | 0.1.8 | Unicode-3.0 |
| zeroize | 1.9.2 | Apache-2.0 OR MIT |
| zerotrie | 0.2.5 | Unicode-3.0 |
| zerovec | 0.11.9 | Unicode-3.0 |
| zerovec-derive | 0.11.7 | Unicode-3.0 |
| zlib-rs | 0.6.10 | Zlib |
| zmij | 1.0.23 | MIT |
