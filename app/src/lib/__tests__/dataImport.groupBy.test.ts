import { describe, expect, it } from "vitest";
import { applyTransforms } from "../dataImport";

describe("groupBy transform", () => {
  it("groupBy max over 300k rows in one group returns correct max", () => {
    const rows: (string | number | null)[][] = Array.from({ length: 300_001 }, (_, index) => ["one", index]);
    const result = applyTransforms(
      { sourceName: "large", headers: ["group", "value"], rows },
      [{ id: "group-max", type: "groupBy", config: "group|value|max" }],
    );

    expect(result.headers).toEqual(["group", "MAX_value"]);
    expect(result.rows).toEqual([["one", 300_000]]);
  });
});
