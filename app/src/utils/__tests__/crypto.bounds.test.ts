import { describe, expect, it } from "vitest";
import { hashSecret, verifySecret } from "../crypto";

describe("verifySecret PBKDF2 bounds", () => {
  it("returns false for excessive, invalid iterations and malformed base64", async () => {
    const salt = "AAAAAAAAAAAAAAAAAAAAAA==";
    const hash = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
    for (const iters of ["2147483648", "0", "-1", "nope"]) {
      await expect(verifySecret("password", `pbkdf2$${iters}$${salt}$${hash}`)).resolves.toBe(false);
    }
    await expect(verifySecret("password", "pbkdf2$1$%%%=$" + hash)).resolves.toBe(false);
    await expect(verifySecret("password", `pbkdf2$1$${salt}$%%%=`)).resolves.toBe(false);
  });

  it("verifies a normal envelope and rejects a wrong password", async () => {
    const envelope = await hashSecret("correct horse");
    expect(await verifySecret("correct horse", envelope)).toBe(true);
    expect(await verifySecret("wrong horse", envelope)).toBe(false);
  });
});
