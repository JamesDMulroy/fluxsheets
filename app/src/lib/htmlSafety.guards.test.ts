import { describe, it, expect } from "vitest";
import { safeCssNumber, safeImageSrc } from "./htmlSafety";

describe("safeCssNumber", () => {
  it("keeps a finite number in range", () => {
    expect(safeCssNumber(0.75, 1)).toBe(0.75);
  });
  it("replaces text, NaN and missing values with the fallback", () => {
    expect(safeCssNumber("1in} body{display:none", 0.5)).toBe(0.5);
    expect(safeCssNumber(Number.NaN, 0.5)).toBe(0.5);
    expect(safeCssNumber(undefined, 0.5)).toBe(0.5);
  });
  it("clamps to the range", () => {
    expect(safeCssNumber(-3, 1)).toBe(0);
    expect(safeCssNumber(5000, 1)).toBe(100);
  });
});

describe("safeImageSrc", () => {
  it("allows inline image data and local blobs", () => {
    expect(safeImageSrc("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(safeImageSrc("blob:http://localhost/1")).toBe("blob:http://localhost/1");
  });
  it("refuses remote, script and file sources", () => {
    expect(safeImageSrc("https://example.com/a.png")).toBeNull();
    expect(safeImageSrc("javascript:alert(1)")).toBeNull();
    expect(safeImageSrc("file:///c:/a.png")).toBeNull();
    expect(safeImageSrc("data:text/html;base64,AAAA")).toBeNull();
    expect(safeImageSrc("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(safeImageSrc(undefined)).toBeNull();
  });
});
