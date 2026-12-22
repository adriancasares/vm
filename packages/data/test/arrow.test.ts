import { int64, tableFromArrays, tableToIPC } from "@uwdata/flechette";
import { expect, it } from "vitest";
import { openArrowTable, readArrowTable } from "../src/index.ts";
import { arrow } from "./fixture.ts";

it("preserves source order, repeated IDs and missing cells across Arrow batches", () => {
  const bytes = tableToIPC(tableFromArrays({
    id: ["01001", "01001", "02013"], votes: [0n, null, 100n], done: [false, null, true], comment: ["", "hold", null],
  }, { types: { votes: int64() }, maxBatchRows: 2 }), { format: "file" })!;
  const all = readArrowTable(bytes);
  expect(all).toEqual({
    columns: ["id", "votes", "done", "comment"], total: 3, rows: [
      { id: "01001", votes: 0, done: false, comment: "" },
      { id: "01001", votes: null, done: null, comment: "hold" },
      { id: "02013", votes: 100, done: true, comment: null },
    ],
  });
  const result = openArrowTable(bytes);
  expect(result.read(1, 2)).toEqual({ ...all, rows: all.rows.slice(1) });
  expect(result.read(2, 100).rows).toEqual(all.rows.slice(2));
  expect(result.read(3, 10).rows).toEqual([]);
  expect(result.read(5, 10).rows).toEqual([]);
  expect(() => result.read(-1, 1)).toThrow("offset");
  expect(readArrowTable(bytes, 1)).toEqual({ ...all, rows: [all.rows[0]] });
  expect(readArrowTable(bytes, 0)).toEqual({ ...all, rows: [] });
  expect(() => readArrowTable(bytes, -1)).toThrow("limit");
});

it("supports tables without geography and rejects invalid columns and lossy values", () => {
  expect(readArrowTable(arrow({ estimate: [0.25] })).rows).toEqual([{ estimate: 0.25 }]);
  expect(() => readArrowTable(arrow({ " ": [42] }))).toThrow("column names");
  expect(() => readArrowTable(arrow({ x: [Infinity] }))).toThrow("Invalid Arrow value");
  const bytes = tableToIPC(tableFromArrays({ x: [9007199254740993n] }, { types: { x: int64() } }), { format: "file" })!;
  expect(() => readArrowTable(bytes)).toThrow("Unsafe integer");
});
