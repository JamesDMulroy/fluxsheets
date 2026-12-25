/**
 * Export Fidelity Lab (B1) — real-node harness, GROUND TRUTH via styles.xml.
 *
 * Proves the XLSX moat: xlsx-js-style WRITES cell styles into the .xlsx (xl/styles.xml) that
 * the community `xlsx` package SILENTLY DROPS on export. We verify by unzipping the written
 * workbook and inspecting styles.xml directly — NOT by re-reading with the library (its reader
 * does not faithfully reconstruct cell `.s`, which would be a false witness).
 *
 * Uses the app's actual worksheet-construction pattern (manual ws + nested `.s` exactly as
 * src/services/xlsxStyle.ts buildXlsxStyle emits). Self-asserting; exits non-zero on failure.
 *   Run:  cd app && node scripts/xlsx-fidelity.mjs
 */
import { createRequire } from "module";
import zlib from "zlib";
const require = createRequire(import.meta.url);
const fork = require("xlsx-js-style");
const community = require("xlsx");

// The exact nested shape buildXlsxStyle(...) produces for a richly-styled cell.
const S = {
  font: { bold: true, italic: true, sz: 14, name: "Georgia", color: { rgb: "FF0000" } },
  fill: { patternType: "solid", fgColor: { rgb: "00FF00" } },
  border: { bottom: { style: "thin", color: { rgb: "0000FF" } } },
  alignment: { horizontal: "center", vertical: "center", wrapText: true },
};

function stylesXml(lib) {
  const ws = {}; ws["!ref"] = "A1:A1"; ws["A1"] = { t: "n", v: 1234.5, s: S };
  const wb = lib.utils.book_new();
  lib.utils.book_append_sheet(wb, ws, "S1");
  const buf = Buffer.from(lib.write(wb, { bookType: "xlsx", type: "array" }));
  for (let i = 0; i < buf.length - 4; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const nL = buf.readUInt16LE(i + 26), eL = buf.readUInt16LE(i + 28);
      const name = buf.toString("utf8", i + 30, i + 30 + nL);
      if (name.includes("styles.xml")) {
        const cs = buf.readUInt32LE(i + 18), m = buf.readUInt16LE(i + 8), ds = i + 30 + nL + eL;
        return m === 8 ? zlib.inflateRawSync(buf.slice(ds, ds + cs)).toString() : buf.slice(ds, ds + cs).toString();
      }
    }
  }
  return "";
}

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

const fx = stylesXml(fork);
const cx = stylesXml(community);

// xlsx-js-style writes every style facet into styles.xml...
check("xlsx-js-style writes solid fill (00FF00) to styles.xml", fx.includes("00FF00"));
check("xlsx-js-style writes font family (Georgia) to styles.xml", fx.includes("Georgia"));
check("xlsx-js-style writes border color (0000FF) to styles.xml", fx.includes("0000FF"));
check("xlsx-js-style writes a non-default fill record", /patternType="solid"/.test(fx));
// ...community xlsx drops them (the bug B1 fixes).
check("community xlsx DROPS the fill on export", !cx.includes("00FF00"));
check("community xlsx DROPS the font on export", !cx.includes("Georgia"));

console.log(`\n${failed === 0 ? "ALL PASS — XLSX style fidelity moat verified" : failed + " FAILED"}`);
process.exit(failed === 0 ? 0 : 1);
