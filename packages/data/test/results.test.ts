import { expect, it } from "vitest";
import { Dataset, memorySource, project } from "../src/index.ts";
import { arrow, files, fixture } from "./fixture.ts";

async function counted(partial = false) {
  const manifest = fixture();
  const table = manifest.tables[0];
  table.coverage = partial ? "partial" : "complete";
  table.columns = { id: table.columns.id };
  for (const name of ["dem", "rep", "total"]) {
    table.columns[name] = { kind: "count", description: name, units: "votes" };
  }
  const source = files(manifest);
  source["tables/results.arrow"] = arrow(partial
    ? { id: ["0101", "0200"], dem: [4, 20], rep: [5, 20], total: [10, 40] }
    : { id: ["0101", "0200", "0102"], dem: [4, 20, 60], rep: [5, 20, 40], total: [10, 40, 100] });
  const ds = await Dataset.open(memorySource(source));
  return ds.results({ office: "president", year: 2024 }, "cd");
}

it("applies swing in points while preserving other votes and the original results", async () => {
  const base = await counted();
  const next = base.swing(2);
  expect(next.projected).toBe(true);
  expect(next.margins["0101"]).toBeCloseTo(-0.08);
  expect(next.votes!.dem[0]).toBeCloseTo(4.1);
  expect(next.votes!.rep[0]).toBeCloseTo(4.9);
  expect(next.votes!.total[0]).toBe(10);
  expect(base.margins["0101"]).toBe(-0.1);
  expect(base.votes!.dem[0]).toBe(4);
  expect(base.swing(200).margins["0101"]).toBe(0.9);
  expect(next.marginShift(base)[0]).toBeCloseTo(0.02);
});

it("composes swings and adjusts turnout by party", async () => {
  const base = await counted();
  const result = project(base, { swings: [{ type: "uniform", margin: 20 }, { type: "turnout", rep: -50 }] });
  expect(result.votes!.dem[0]).toBe(5);
  expect(result.votes!.rep[0]).toBe(2);
  expect(result.votes!.total[0]).toBe(8);
  expect(result.margins["0101"]).toBe(3 / 8);
  expect(() => project(base, { swings: [{ type: "turnout", other: -101 }] })).toThrow("Invalid turnout");
  expect(() => base.swing(Infinity)).toThrow("finite");
});

it("aggregates by votes and never undercounts a state when a district is missing", async () => {
  const full = (await counted()).aggregate("state");
  expect(full.margins["01"]).toBeCloseTo((64 - 45) / 110);
  const partial = (await counted(true)).swing(2).aggregate("state");
  expect(partial.margins["01"]).toBeUndefined();
  expect(partial.margins["02"]).toBeCloseTo(0.02);
});

it("loads a margin-only release and guards against redistricting with reused IDs", async () => {
  const manifest = fixture();
  const base = await (await Dataset.open(memorySource(files(manifest)))).results("president-2024", "cd");
  expect(base.swing(2).margins["0102"]).toBeCloseTo(-0.08);
  expect(() => base.aggregate("state")).toThrow("vote counts");
  manifest.geographies.cd.vintage = "120";
  manifest.tables[0].geography.vintage = "120";
  const next = await (await Dataset.open(memorySource(files(manifest)))).results("president-2024", "cd");
  expect(() => next.marginShift(base)).toThrow("vintages");
});
