import { describe, expect, it } from "vitest";
import { parseTSV } from "../clipboard";
import { SmilePlus } from "../icons";

describe("clipboard and icon gate 34", () => {
  it("parses quoted TSV fields containing tabs and newlines", () => {
    expect(parseTSV('"a\tb"\t"line 1\nline 2"\nnext\tcell').values).toEqual([
      ["a\tb", "line 1\nline 2"],
      ["next", "cell"],
    ]);
  });

  it("exposes an accessible label on factory icons", () => {
    const icon = SmilePlus({ "aria-label": "Add reaction" });
    expect(icon.props["aria-label"]).toBe("Add reaction");
    expect(icon.props["aria-hidden"]).not.toBe("true");
  });

  it("renders dot marks as circles instead of zero-length lines", () => {
    const icon = SmilePlus({});
    const body = icon.props.children;
    const children = body.props.children as unknown[];
    const dotLines = children.filter((child: any) => child.type === "line" && child.props.x1 === child.props.x2 && child.props.y1 === child.props.y2);
    const dots = children.filter((child: any) => child.type === "circle" && child.props.r > 0);
    expect(dotLines).toHaveLength(0);
    expect(dots).toHaveLength(2);
  });
});
