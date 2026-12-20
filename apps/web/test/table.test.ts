import { compile } from "@models/compile";
import { expect, it } from "vitest";
import { parseTable } from "../app/lib/table";
import { stateMapStarter, tableStarter } from "../app/lib/table-starter";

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

it("enables a personal file picker only for starters without a public file", async () => {
  const entry = "model.tsx";
  for (const starter of [tableStarter, stateMapStarter]) {
    for (const id of [undefined, "a1234567890b"]) {
      const result = await compile({ [entry]: starter(id) }, { entry });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.usedExports.filter(path => path.startsWith("@models/data/"))).toEqual([
          id ? "@models/data/publicTable" : "@models/data/selectedTable",
        ]);
      }
    }
  }
});

it("compiles both market starters with a named outcome and only the intended file access", async () => {
  const market = { name: "outcome", tokenId: "1234567890123456789012345" };
  for (const id of [undefined, "a1234567890b"]) {
    const entry = "model.tsx";
    const result = await compile({ [entry]: stateMapStarter(id, market) }, { entry });
    expect(result).toMatchObject({ ok: true, draft: { market } });
    if (result.ok) {
      expect(result.usedExports).toContain("@models/ui/useMarket");
      expect(result.usedExports.filter(path => path.startsWith("@models/data/"))).toEqual([
        id ? "@models/data/publicTable" : "@models/data/selectedTable",
      ]);
    }
  }
});
