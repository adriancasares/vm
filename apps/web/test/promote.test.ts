import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import * as data from "@models/data";
import { compile } from "@models/compile";
import { freezeTable, saveArtifact, saveTable } from "../app/notebook/Promote";

const input = { runId: "private-run", name: "clusters.groups" };
const table = { columns: ["id", "cluster"], rows: [{ id: "01001", cluster: 0 }, { id: "01001", cluster: null }], total: 2 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("mock-arrow"))
    .mockResolvedValueOnce(Response.json({ id: "saved" }, { status: 201 }));
  vi.spyOn(data, "readArrowTable").mockReturnValue(table);
  vi.stubGlobal("fetch", request);
  return request;
}

it("saves all rows in a private JSON upload without publishing", async () => {
  const request = setup();
  expect(await saveTable(input)).toBe("/datasets");
  expect(request.mock.calls[0][0]).toBe("/api/v1/runs?id=private-run&output=clusters.groups");
  expect(request.mock.calls[1][0]).toBe("/api/v1/datasets?name=clusters.groups.json");
  expect(request.mock.calls[1][1]?.body).toBe(JSON.stringify(table.rows));
  expect(request).toHaveBeenCalledTimes(2);
});

it("creates a standalone private artifact that still accepts viewer-selected data", async () => {
  const request = setup();
  const source = `// import { selectedTable } from "@models/data";
import { Dataset, selectedTable as read } from '@models/data';
const viewerTable = await read();
export default function View() { return <div>{viewerTable.total}</div>; }`;
  expect(await saveArtifact({ title: "Example", source, input })).toBe("/edit/saved");
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toBe("/api/v1/artifacts");
  const draft = JSON.parse(request.mock.calls[1][1]!.body as string);
  expect(draft.visibility).toBe("private");
  const code = draft.files["model.tsx"];
  expect(code).not.toContain(input.runId);
  expect(code).toContain("// import { selectedTable }");
  expect(code).toContain("selectedTable as viewerTable_");
  expect(code).toContain("async function read()");
  expect(code).toContain("if (selected) return selected;");
  expect(await compile(draft.files, { entry: draft.entry })).toMatchObject({
    ok: true, usedExports: expect.arrayContaining(["@models/data/selectedTable"]),
  });
});

it("keeps a county-scale snapshot inside the draft size limit and round-trips every value", async () => {
  const source = readFileSync(new URL("../../../examples/notebooks/county-clusters/map.tsx", import.meta.url), "utf8");
  const rows = Array.from({ length: 3104 }, (_, i) => ({
    id: String(i).padStart(5, "0"), cluster: i % 6, swing20: Math.sin(i), swing24: Math.cos(i),
  }));
  const snapshot = { columns: Object.keys(rows[0]), rows, total: rows.length };
  const code = await freezeTable(source, snapshot);
  expect(Buffer.byteLength(code)).toBeLessThan(256 * 1024);
  const encoded = code.match(/atob\("([^"]+)"\)/)![1];
  expect(JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString())).toEqual(snapshot);
  expect(await compile({ "model.tsx": code }, { entry: "model.tsx" })).toMatchObject({ ok: true });
});

it("requires a real value import to embed sensitive rows and stops on denied reads", async () => {
  await expect(freezeTable(`const example = 'import { selectedTable } from "@models/data"';`, table)).rejects.toThrow("Import");
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", request);
  await expect(saveTable(input)).rejects.toThrow("Check access");
  expect(request).toHaveBeenCalledTimes(1);
});
