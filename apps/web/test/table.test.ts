import { compile } from "@models/compile";
import { expect, it } from "vitest";
import { parseTable } from "../app/lib/table";

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
it("preserves identifiers, embedded newlines and literal cell contents", () => {
  const content = bytes('\ufeffid,label\r\n01001,"A, B\nC"\r\n01002,=1+2\r\n');
  expect(parseTable("data.csv", content, 1)).toEqual({
    columns: ["id", "label"], rows: [{ id: "01001", label: "A, B\nC" }], total: 2,
  });
  expect(parseTable("data.csv", content).rows[1].label).toBe("=1+2");
  expect(parseTable("data.json", bytes('[{"a":1,"b":true},{"b":null,"a":0}]')).rows[1]).toEqual({ a: 0, b: null });
});

it("rejects malformed and inconsistent tables even beyond the preview rows", () => {
  for (const text of ["", "id\n", "a,a\n1,2", "a,b\n1,2\n3", 'a,b\n1,"two', "a\n\0"]) {
    expect(() => parseTable("x.csv", bytes(text), 0)).toThrow();
  }
  for (const text of ['{"pipeline":"x"}', '[]', '[{"a":{}}]', '[{"a":1},{"b":2}]', 'not JSON']) {
    expect(() => parseTable("x.json", bytes(text), 0)).toThrow();
  }
});
