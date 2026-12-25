import { describe, expect, it } from "vitest";
import { parseCSV } from "./csvParser";

describe("CSV slice parsing", () => {
  it("preserves CSV cell values across field and line forms", () => {
    expect([...parseCSV("plain,text").cells.values()].map((cell) => cell.value))
      .toEqual(["plain", "text"]);
    expect([...parseCSV(",x,").cells.values()].map((cell) => cell.value))
      .toEqual(["x"]);
    expect([...parseCSV('"a,b","line1\nline2","say ""hi"""').cells.values()].map((cell) => cell.value))
      .toEqual(["a,b", "line1\nline2", 'say "hi"']);
    expect(parseCSV("a,b\r\nc,d").rows).toBe(2);
    expect(parseCSV("a,b\nc,d").cells.get("1,1")?.value).toBe("d");
    expect(parseCSV("a;b", ";").cells.get("0,1")?.value).toBe("b");
    expect(parseCSV("a,b\n").rows).toBe(1);
    expect(parseCSV("\uFEFFa,b").cells.get("0,0")?.value).toBe("a");
    expect(parseCSV('a,"b c"').cells.get("0,1")?.value).toBe("b c");
    expect(parseCSV('"x""y"').cells.get("0,0")?.value).toBe('x"y');
    expect(parseCSV('"unfinished').cells.get("0,0")?.value).toBe("unfinished");
  });

  it("parses an 8 MiB input without character-by-character field building", () => {
    const input = "a,b\n" + "1".repeat(8 * 1024 * 1024 - 4);
    const started = performance.now();
    parseCSV(input);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
