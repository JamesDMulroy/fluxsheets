import { describe, expect, it } from "vitest";
import { isSafeLink } from "./safeLink";

describe("isSafeLink", () => {
  it("allows web and mail links", () => {
    expect(isSafeLink("https://example.com/a?b=1")).toBe(true);
    expect(isSafeLink("http://example.com")).toBe(true);
    expect(isSafeLink("mailto:someone@example.com")).toBe(true);
    expect(isSafeLink("  HTTPS://EXAMPLE.COM  ")).toBe(true);
  });

  it("refuses every other scheme", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///C:/Windows/system32/calc.exe",
      "data:text/html,<script>1</script>",
      "ms-msdt:/id",
      "vbscript:x",
      "//example.com",
      "example.com",
      "",
      "   ",
    ]) {
      expect(isSafeLink(url)).toBe(false);
    }
    expect(isSafeLink(undefined)).toBe(false);
    expect(isSafeLink(42)).toBe(false);
  });
});
