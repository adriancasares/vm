import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { audit, readSnapshot, reconcile } from "../sources/callthemap/index.ts";
import { readSupplements, supplementRace } from "../sources/returns2026/index.ts";
import { cache, readInputs } from "../sources/minnesota/files.ts";
import { minnesotaTables } from "../sources/minnesota/index.ts";

const geography = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes")).county.rows;
const races = readSnapshot();
const { coverage, tables } = audit(races, geography);

it("accounts for all 506 contests without creating votes for an unopposed winner", () => {
  expect(new Set(coverage.filter(r => r.table).map(r => r.state)).size).toBe(50);
  expect(coverage.filter(r => r.held)).toEqual([]);
  for (const [office, expected, accepted] of [
    ["House", 435, 434], ["Senate", 35, 35], ["Governor", 36, 36],
  ] as const) {
    const group = coverage.filter(r => r.office === office);
    expect(group).toHaveLength(expected);
    expect(group.filter(r => r.table)).toHaveLength(accepted);
  }
  expect(coverage.filter(r => !r.table)).toMatchObject([
    { id: "FL-10", rows: 0, unopposed: { candidate: "Maxwell Frost" } },
  ]);
  expect(coverage.filter(r => r.table && r.unfinished)).toHaveLength(273);
  expect(tables.every(t => t.metadata.coverage === "partial")).toBe(true);
  expect(new Set(tables.map(t => t.metadata.id)).size).toBe(505);
  expect(coverage.find(r => r.id === "SEN-OH")?.table).toBe("senate-2026-oh-special-county");
  expect(coverage.find(r => r.id === "DE-AL")?.table).toBe("house-2026-de-al-county");
  expect(() => audit(races.slice(1), geography)).toThrow(/Missing races/);
  expect(() => audit([races[0], races[0]], geography)).toThrow(/duplicate race/);
});

it("retains the original failures, checks supplements, and isolates federal ballots", async () => {
  const base = audit(races, geography, new Map());
  expect(base.tables).toHaveLength(481);
  expect(base.coverage.filter(r => r.held)).toHaveLength(24);
  const reason = (id: string) => coverage.find(r => r.id === id)?.originalHold;
  expect(reason("AK-AL")).toBe("Reporting geography");
  expect(reason("FL-10")).toBe("No reported vote total");
  expect(reason("RI-01")).toBe("County total differs");
  expect(reason("SEN-MT")).toBe("Party totals differ");
  expect(coverage.flatMap(r => r.separate.map(x => [r.id, x.total]))).toEqual([
    ["AK-AL", 264], ["RI-01", 462], ["RI-02", 317], ["SEN-AK", 265], ["SEN-RI", 778],
  ]);
  for (const [id, unit, total] of [
    ["AK-AL", "02-HD01", 7034], ["MI-06", "26115", 1075], ["NC-01", "37133", 2173],
    ["CO-07", "08123", 2], ["NV-04", "32001", 1], ["CT-02", "09170", 9437],
  ] as const) {
    const table = tables.find(t => t.metadata.id === coverage.find(r => r.id === id)?.table)!;
    const byId = new Map();
    for await (const row of table.rows) byId.set(row.id, row.total);
    expect(byId.get(unit)).toBe(total);
    expect(byId.has("HD99")).toBe(false);
  }
});

it("refuses adjustments that change prior unit totals, double-count extras or misallocate party votes", () => {
  const data = readSupplements();
  const race = races.find(r => r.id === "SEN-RI")!;
  const ri = data.get(race.id)!;
  ri.rows[0][1]++;
  expect(() => supplementRace(race, ri)).toThrow(/conflicting/);
  ri.rows[0][1]--;
  ri.separate.push(ri.separate[0]);
  expect(() => supplementRace(race, ri)).toThrow(/non-county/);
  ri.separate.pop();
  ri.separate[0][1]--;
  ri.separate[0][2]++;
  expect(audit(races, geography, data).coverage.find(r => r.id === race.id)?.held).toBe("Party totals differ");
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
