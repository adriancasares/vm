import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { backfill, cache, reportingUnits, roster } from "../sources/backfill/index.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";

const geography = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes")).county.rows;

it("enumerates the regular House seats by apportionment, off-year governors and Senate specials", () => {
  const seats = roster();
  expect(seats.size).toBe(2469);
  for (const year of [2016, 2018, 2020, 2022, 2024]) {
    expect([...seats].filter(key => key.startsWith(`house-${year}-`))).toHaveLength(435);
  }
  expect(seats.has("house-2020-MT-al")).toBe(true);
  expect(seats.has("house-2022-MT-al")).toBe(false);
  expect(seats.has("house-2022-MT-02")).toBe(true);
  expect(seats.has("governor-2025-NJ")).toBe(true);
  expect(seats.has("senate-2024-NE")).toBe(true);
  expect(seats.has("senate-2024-NE-special")).toBe(true);
  expect(reportingUnits("CT", 2024, geography).size).toBe(8);
  expect(reportingUnits("AK", 2020, geography).has("02-HD01")).toBe(false);
  expect(reportingUnits("AK", 2024, geography).has("02-HD01")).toBe(true);
});

it("rejects missing races, misplaced units, and partial statewide returns", () => {
  const sample = { winner: null, sources: [], units: { "10001": [1, 2, 3] as [number, number, number] } };
  const build = (key: string) => backfill({ references: {}, unassigned: [], races: { [key]: sample } }, geography);
  expect(() => build("house-2018-DE-al")).toThrow(/Missing races/);
  expect(() => build("house-2018-MT-al")).toThrow(/invalid unit/);
  expect(() => build("senate-2018-DE")).toThrow(/missing 1000/);
});

it.skipIf(!existsSync(cache))("audits the pinned backfill, including separate ballots and discrepant totals", () => {
  const input = JSON.parse(readFileSync(cache, "utf8"));
  const { tables, coverage, unassigned } = backfill(input, geography);
  expect(coverage).toHaveLength(2472);
  expect(tables).toHaveLength(2424);
  expect(coverage.filter(r => !r.table && r.historical.length)).toHaveLength(37);
  expect(coverage.filter(r => "winner" in r && r.winner)).toHaveLength(11);
  expect(coverage.filter(r => "difference" in r && r.difference === 0)).toHaveLength(1554);
  expect(coverage.filter(r => "difference" in r && r.difference)).toHaveLength(784);
  expect(coverage.find(r => r.id === "house-2020-ak-al")?.historical).toHaveLength(40);
  expect(coverage.find(r => r.id === "house-2020-ak-al")?.separate).toMatchObject([{ id: "HD99", total: 408 }]);
  expect(coverage.find(r => r.id === "senate-2018-de")).toMatchObject({ rows: 3, difference: 0 });
  expect(coverage.find(r => r.id === "house-2016-nh-02")).toMatchObject({ difference: 284 });
  expect(unassigned.reduce((sum, r) => sum + Number(r.votes), 0)).toBe(3343);
  delete input.races["house-2022-AR-01"].units["05107"];
  expect(() => backfill(input, geography)).toThrow(/no district accounts for 05107/);
});
