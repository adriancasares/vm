import { expect, it } from "vitest";
import { compile } from "../src/index.ts";

const build = (source: string) => compile({ "model.tsx": source }, { entry: "model.tsx" });

it("emits deterministic JSX modules and tracks named imports without evaluating them", async () => {
  const src = `import { Map as US } from "@models/map";
    const id: string = "AZ";
    throw Error("never execute me");
    export default () => <US focus={id} />`;
  const result = await build(src);
  expect(result).toEqual(await build(src));
  if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
  expect(result.draft.files["model.js"]).toContain("react/jsx-runtime");
  expect(result.draft.files["model.js"]).not.toContain(": string");
  expect(result.usedExports).toEqual(["@models/map/Map"]);
  expect(result.codeHash).toMatch(/^[a-f0-9]{64}$/);
});

it.each(['import "other"', 'export * from "other"', 'import(name)', 'import React from "https://example.com/react"'])(
  "reports unsupported module syntax %s", async (src) => {
    expect(await build(src)).toMatchObject({ ok: false, diagnostics: [{ file: "model.tsx" }] });
  },
);
it("reports bad TSX on the source line", async () => {
  expect(await build("const x = 1;\nconst bad = ;")).toMatchObject({ ok: false, diagnostics: [{ line: 2 }] });
});

it("recognizes only a static first-line Polymarket binding and preserves large token IDs", async () => {
  const tokenId = (2n ** 256n - 1n).toString();
  const model = "export default () => <div />;";
  expect(await build("// @market weight polymarket " + tokenId + "\r\n" + model)).toMatchObject({
    ok: true, draft: { market: { name: "weight", tokenId } },
  });
  const ordinary = await build(model + "\n// @market weight polymarket 12");
  expect(ordinary.ok && ordinary.draft.market).toBeUndefined();
  for (const bad of ["01", "0", "https://example.com", String(2n ** 256n), "12 extra"]) {
    expect(await build("// @market weight polymarket " + bad + "\n" + model))
      .toMatchObject({ ok: false, diagnostics: [{ line: 1 }] });
  }
});

it("requires a default export in emitted JavaScript, including aliases", async () => {
  expect(await build('export const text = "export default";')).toMatchObject({
    ok: false, diagnostics: [{ message: expect.stringContaining("default export") }],
  });
  expect(await build("export default interface Props {}")).toMatchObject({ ok: false });
  expect(await build("function Model() { return null } export { Model as default }")).toMatchObject({ ok: true });
});
