import { beforeEach, describe, expect, it } from "vitest";
import { handleRequest } from "./bridge";
import { useSheetStore } from "../store/sheetStore";
import { hashSecret } from "../utils/crypto";

// Regression for: POST /api/protection/sheet, /api/protection/workbook, and
// /api/protection/cell-lock dispatch to "protection:sheet", "protection:workbook",
// and "protection:cell_lock" — methods with no case in the bridge's switch, so every
// call fell through to `default: throw new Error("Unknown method: ...")`, which
// api.rs maps to HTTP 500 for a route that is live in the frontend build.
describe("api bridge protection routes", () => {
  beforeEach(() => {
    const sheetId = useSheetStore.getState().activeSheetId;
    useSheetStore.setState({
      sheets: useSheetStore.getState().sheets.map(s =>
        s.id === sheetId ? { ...s, protection: undefined, cells: new Map(s.cells) } : s
      ),
    });
  });

  it("no longer reports Unknown method for any of the three routes", async () => {
    for (const method of ["protection:sheet", "protection:workbook", "protection:cell_lock"]) {
      const res = await handleRequest({ id: 1, method, params: { row: 0, col: 0 } });
      expect(res.error ?? "").not.toMatch(/unknown method/i);
    }
  });

  describe("protection:sheet", () => {
    it("reads the active sheet's current protection when no 'protection' param is given", async () => {
      const res = await handleRequest({ id: 1, method: "protection:sheet", params: {} });
      expect(res.error).toBeUndefined();
      expect(res.result).toMatchObject({ enabled: false });
    });

    it("sets protection on the active sheet and enforces it end-to-end", async () => {
      const res = await handleRequest({
        id: 2,
        method: "protection:sheet",
        params: { protection: { enabled: true, allowSort: false } },
      });
      expect(res.error).toBeUndefined();
      expect(res.result).toMatchObject({ ok: true });
      expect(useSheetStore.getState().activeSheet().protection?.enabled).toBe(true);
    });

    it("rejects a malformed protection payload instead of silently coercing it", async () => {
      const res = await handleRequest({
        id: 3,
        method: "protection:sheet",
        params: { protection: { enabled: "yes" } },
      });
      expect(res.result).toBeUndefined();
      expect(res.error).toMatch(/boolean/i);
    });

    it("requires the current password to change an already password-protected sheet", async () => {
      const passwordHash = await hashSecret("secret1");
      const sheetId = useSheetStore.getState().activeSheetId;
      useSheetStore.setState({
        sheets: useSheetStore.getState().sheets.map(s =>
          s.id === sheetId
            ? { ...s, protection: { enabled: true, passwordHash, allowSelectLocked: true, allowSelectUnlocked: true, allowFormatCells: false, allowFormatColumns: false, allowFormatRows: false, allowInsertColumns: false, allowInsertRows: false, allowDeleteColumns: false, allowDeleteRows: false, allowSort: false, allowFilter: true } }
            : s
        ),
      });

      const wrong = await handleRequest({
        id: 4,
        method: "protection:sheet",
        params: { protection: { enabled: false }, password: "wrong" },
      });
      // Audit 20260826 D3: a refused protection change must be an ERROR envelope, not a
      // 200 { ok:false } "result" — api.rs only maps `error` to a non-2xx status.
      expect(wrong.result).toBeUndefined();
      expect(wrong.error).toMatch(/incorrect password/i);
      expect(useSheetStore.getState().activeSheet().protection?.enabled).toBe(true);

      const right = await handleRequest({
        id: 5,
        method: "protection:sheet",
        params: { protection: { enabled: false }, password: "secret1" },
      });
      expect(right.result).toMatchObject({ ok: true });
      expect(useSheetStore.getState().activeSheet().protection?.enabled).toBe(false);
    });
  });

  describe("set_protection", () => {
    it("refuses a wrong password with an error envelope and does not mutate the sheet", async () => {
      const passwordHash = await hashSecret("secret1");
      const sheetId = useSheetStore.getState().activeSheetId;
      const protection = { enabled: true, passwordHash, allowSelectLocked: true, allowSelectUnlocked: true, allowFormatCells: false, allowFormatColumns: false, allowFormatRows: false, allowInsertColumns: false, allowInsertRows: false, allowDeleteColumns: false, allowDeleteRows: false, allowSort: false, allowFilter: true };
      useSheetStore.setState({
        sheets: useSheetStore.getState().sheets.map(s => (s.id === sheetId ? { ...s, protection } : s)),
      });

      const wrong = await handleRequest({
        id: 10,
        method: "set_protection",
        params: { protection: { enabled: true, allowSort: true }, password: "wrong" },
      });
      expect(wrong.result).toBeUndefined();
      expect(wrong.error).toMatch(/incorrect password/i);
      expect(useSheetStore.getState().activeSheet().protection).toMatchObject({ enabled: true, allowSort: false });

      const right = await handleRequest({
        id: 11,
        method: "set_protection",
        params: { protection: { ...protection, allowSort: true }, password: "secret1" },
      });
      expect(right.error).toBeUndefined();
      expect(right.result).toMatchObject({ ok: true });
      expect(useSheetStore.getState().activeSheet().protection?.allowSort).toBe(true);
    });
  });

  describe("protection:cell_lock", () => {
    it("toggles the cell's locked flag when no explicit target is given", async () => {
      const res1 = await handleRequest({ id: 1, method: "protection:cell_lock", params: { row: 2, col: 3 } });
      expect(res1.result).toMatchObject({ ok: true, locked: false });
      const res2 = await handleRequest({ id: 2, method: "protection:cell_lock", params: { row: 2, col: 3 } });
      expect(res2.result).toMatchObject({ ok: true, locked: true });
    });

    it("sets an explicit locked state", async () => {
      const res = await handleRequest({ id: 3, method: "protection:cell_lock", params: { row: 5, col: 5, locked: false } });
      expect(res.result).toMatchObject({ ok: true, locked: false });
      expect(useSheetStore.getState().activeSheet().cells.get("5,5")?.locked).toBe(false);
    });

    it("rejects non-integer row/col instead of silently coercing", async () => {
      const res = await handleRequest({ id: 4, method: "protection:cell_lock", params: { row: "0", col: 0 } });
      expect(res.result).toBeUndefined();
      expect(res.error).toMatch(/row/i);
    });

    describe("on an already password-protected sheet", () => {
      beforeEach(async () => {
        const passwordHash = await hashSecret("secret1");
        const sheetId = useSheetStore.getState().activeSheetId;
        useSheetStore.setState({
          sheets: useSheetStore.getState().sheets.map(s =>
            s.id === sheetId
              ? { ...s, protection: { enabled: true, passwordHash, allowSelectLocked: true, allowSelectUnlocked: true, allowFormatCells: false, allowFormatColumns: false, allowFormatRows: false, allowInsertColumns: false, allowInsertRows: false, allowDeleteColumns: false, allowDeleteRows: false, allowSort: false, allowFilter: true } }
              : s
          ),
        });
      });

      it("refuses to mutate lock state with a wrong password", async () => {
        const res = await handleRequest({ id: 6, method: "protection:cell_lock", params: { row: 1, col: 1, locked: false, password: "wrong" } });
        expect(res.result).toBeUndefined();
        expect(res.error).toMatch(/incorrect password/i);
        expect(useSheetStore.getState().activeSheet().cells.get("1,1")?.locked).not.toBe(false);
      });

      it("refuses to mutate lock state with a missing password", async () => {
        const res = await handleRequest({ id: 7, method: "protection:cell_lock", params: { row: 1, col: 1, locked: false } });
        expect(res.result).toBeUndefined();
        expect(res.error).toMatch(/incorrect password/i);
        expect(useSheetStore.getState().activeSheet().cells.get("1,1")?.locked).not.toBe(false);
      });

      it("mutates lock state once the correct password is given", async () => {
        const res = await handleRequest({ id: 8, method: "protection:cell_lock", params: { row: 1, col: 1, locked: false, password: "secret1" } });
        expect(res.result).toMatchObject({ ok: true, locked: false });
        expect(useSheetStore.getState().activeSheet().cells.get("1,1")?.locked).toBe(false);
      });

      it("allows an explicit no-op request (already-matching state) without a password", async () => {
        // Cell 2,2 starts unlocked=false → locked defaults to true (see toggling test above).
        const res = await handleRequest({ id: 9, method: "protection:cell_lock", params: { row: 2, col: 2, locked: true } });
        expect(res.result).toMatchObject({ ok: true, locked: true });
      });
    });
  });

  describe("protection:workbook", () => {
    it("returns an explicit not-implemented ERROR, never a 200-shaped fake success", async () => {
      const res = await handleRequest({ id: 1, method: "protection:workbook", params: {} });
      expect(res.result).toBeUndefined();
      expect(res.error).toMatch(/not yet implemented/i);
    });
  });
});
