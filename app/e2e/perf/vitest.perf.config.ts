import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Dedicated config for the performance baseline harness. The default gate
// (`npm run test` / `npm run gate`) uses vitest.config.ts with include
// `src/**/*.test.ts` and never picks up e2e/perf/*.perf.ts — benchmarks only
// run when explicitly invoked via `npm run perf:baseline`.
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  test: {
    environment: "node",
    include: ["e2e/perf/*.perf.ts"],
    globals: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
