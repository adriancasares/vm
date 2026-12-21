import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { audit, readSnapshot, reconcile } from "../sources/callthemap/index.ts";
import { cache, readInputs } from "../sources/minnesota/files.ts";
import { minnesotaTables } from "../sources/minnesota/index.ts";

const geography = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes")).county.rows;
const races = readSnapshot();
const { coverage, tables } = audit(races, geography);

it("accounts for the full 2026 slate and partitions every race into a table or a hold", () => {
  expect(new Set(coverage.map(r => r.state)).size).toBe(50);
  for (const [office, expected, accepted] of [
    ["House", 435, 416], ["Senate", 35, 32], ["Governor", 36, 33],
  ] as const) {
    const group = coverage.filter(r => r.office === office);
    expect(group).toHaveLength(expected);
    expect(group.filter(r => r.table)).toHaveLength(accepted);
  }
  const states = new Set(coverage.filter(r => r.table).map(r => r.state));
  expect([...new Set(coverage.filter(r => !states.has(r.state)).map(r => r.state))]).toEqual(["AK", "RI"]);
  expect(coverage.filter(r => r.table && r.unfinished)).toHaveLength(265);
  expect(tables.every(t => t.metadata.coverage === "partial")).toBe(true);
  expect(new Set(tables.map(t => t.metadata.id)).size).toBe(481);
  expect(coverage.find(r => r.id === "SEN-OH")?.table).toBe("senate-2026-oh-special-county");
  expect(coverage.find(r => r.id === "DE-AL")?.table).toBe("house-2026-de-al-county");
  expect(() => audit(races.slice(1), geography)).toThrow(/Missing races/);
  expect(() => audit([races[0], races[0]], geography)).toThrow(/duplicate race/);
});

it("holds geography, missing count, aggregate and party discrepancies separately", () => {
  const held = (id: string) => coverage.find(r => r.id === id)?.held;
  expect(held("AK-AL")).toBe("Reporting geography");
  expect(held("FL-10")).toBe("No reported vote total");
  expect(held("RI-01")).toBe("County total differs");
  expect(held("SEN-MT")).toBe("Party totals differ");
});

it("adds same-party candidates and rejects duplicated or invalid county parts", () => {
  const race = races.find(r => r.id === "CA-04")!;
  const ids = new Set(race.counties.map(row => row[0]));
  const rows = reconcile(race, ids);
  if (typeof rows === "string") throw Error(rows);
  expect(rows.reduce((sum, row) => sum + row.dem, 0)).toBe(race.total);
  expect(rows.every(row => row.rep === 0)).toBe(true);
  expect(() => reconcile({ ...race, counties: [...race.counties, race.counties[0]] }, ids)).toThrow(/duplicate county/);
  const invalid = structuredClone(race);
  invalid.counties[0][2] = -1;
  expect(() => reconcile(invalid, ids)).toThrow(/Invalid 2026 vote/);
});

it.skipIf(!existsSync(join(cache, "20261103/ussenate.txt")))("matches all ten 2026 Minnesota contests against direct state files", async () => {
  const files = (await readInputs(cache, true)).get("20261103")!;
  const direct = minnesotaTables("20261103", files, geography);
  expect(direct).toHaveLength(10);
  for (const t of direct) {
    const national = tables.find(entry => entry.metadata.id === t.metadata.id)!;
    const expected = new Map();
    for await (const row of t.rows) expected.set(row.id, row);
    for await (const row of national.rows) {
      expect(row).toEqual(expected.get(row.id));
      expected.delete(row.id);
    }
    expect(expected.size).toBe(0);
  }
});
