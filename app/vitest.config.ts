import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["src/test/localStorageShim.ts"],
    // e2e/ holds Playwright specs (*.spec.ts, run by Playwright) alongside pure
    // vitest tests ABOUT that harness (*.test.ts) — the config discovery guard.
    // The two suffixes keep them from ever running under the wrong runner.
    // scripts/ holds build/CI tooling with its own offline guards (the SheetJS
    // supply-chain pin check).
    include: ["src/**/*.test.ts", "e2e/**/*.test.ts", "scripts/**/*.test.ts"],
    globals: false,
  },
});
