import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  clearScreen: false,
  server: {
    port: 1427,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1428 } : undefined,
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  optimizeDeps: {
    // Keep Tauri APIs out of the dep pre-bundle so safeTauri.ts dynamic imports
    // are actually lazy — pre-bundling them runs the IPC bridge wiring at top of
    // the entry chunk, which throws in non-Tauri contexts (browser/iframe QC).
    exclude: ["@tauri-apps/api", "@tauri-apps/api/core", "@tauri-apps/api/event", "@tauri-apps/api/window"],
  },
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/\/(react|react-dom|scheduler)\//.test(id)) return "react-vendor";
          if (/\/(xlsx|xlsx-js-style|exceljs|sheetjs)\//.test(id)) return "spreadsheet-vendor";
          if (/\/(hyperformula|formula|solver)\//.test(id)) return "formula-vendor";
          if (/\/(papaparse|pdfjs-dist|jspdf|pdf-lib)\//.test(id)) return "import-export-vendor";
          if (/\/(recharts|chart\.js|chartjs|d3-[^/]+)\//.test(id)) return "charts-vendor";
        },
      },
    },
  },
});
