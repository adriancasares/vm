import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { tableFromIPC } from "@uwdata/flechette";
import { afterEach, beforeEach, expect, it } from "vitest";
import { writeRelease } from "../publish/release.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";
import type { Row, TableFragment } from "../sources/contract.ts";
import { demoTable } from "../sources/demo/index.ts";
import { checkTotals, historicalTables } from "../sources/snapshot/index.ts";
import { voteTable } from "../sources/votes.ts";
import { validatedRows } from "../validate/table.ts";

const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "models-release-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = (path: string) => readFileSync(join(dir, path));
const readArrow = (path: string) => tableFromIPC(read(path)).toArray() as Row[];
const latest = () => JSON.parse(read("manifest.json").toString());

it("rebuilds an identical demo from shuffled rows with complete, resolvable shape and Arrow files", async () => {
  const table = demoTable();
  const first = await writeRelease(dir, boundaries, [table]);
  const rows = await validatedRows(table, boundaries.state);
  const second = await writeRelease(dir, boundaries, [{ ...table, rows: rows.reverse() }]);
  expect(first).toEqual(second);
  expect(latest()).toEqual(first);
  expect(first.tables.map(t => t.id)).toEqual(["demo-state"]);
  expect(first.tables[0].source).toMatch(/Synthetic/);
  expect(readArrow(first.tables[0].file)).toEqual(rows.reverse());
  for (const level of ["state", "county", "cd"] as const) {
    expect(readArrow(first.geographies[level].file)).toEqual(boundaries[level].rows);
    expect(read(first.shapes.national[level].file).equals(boundaries[level].national)).toBe(true);
  }
  const detail = first.shapes.detail.county!;
  for (const { id } of boundaries.state.rows) {
    expect(read(detail.file.replace("{state}", id)).equals(boundaries.county.detail![id])).toBe(true);
  }
});

it("requires a new table revision for corrections and preserves earlier manifests and bytes", async () => {
  const table = demoTable();
  const first = await writeRelease(dir, boundaries, [table]);
  const rows = await validatedRows(table, boundaries.state);
  const before = readArrow(first.tables[0].file);
  const { dem, rep } = before[0];
  rows[0] = { ...rows[0], dem: rep, rep: dem, margin: -Number(before[0].margin) };
  table.rows = rows;
  await expect(writeRelease(dir, boundaries, [table])).rejects.toThrow(/revision/);
  expect(latest()).toEqual(first);
  table.metadata.revision = "2";
  const next = await writeRelease(dir, boundaries, [table]);
  expect(next.geographies).toEqual(first.geographies);
  expect(next.release).not.toBe(first.release);
  expect(readArrow(next.tables[0].file)).toEqual(rows);
  expect(latest()).toEqual(next);
  expect(JSON.parse(read(`manifest-${first.release}.json`).toString())).toEqual(first);
  expect(readArrow(first.tables[0].file)).toEqual(before);
});

it("rejects a changed plan under an existing vintage and stale rows under a new plan even with identical IDs", async () => {
  const first = await writeRelease(dir, boundaries, [demoTable()]);
  const topology = JSON.parse(new TextDecoder().decode(boundaries.cd.national));
  topology.arcs[0][0][0]++;
  const cd = { ...boundaries.cd, national: Buffer.from(JSON.stringify(topology)) };
  await expect(writeRelease(dir, { ...boundaries, cd }, [demoTable()])).rejects.toThrow(/new vintage/);
  cd.vintage = "example-redraw";
  const table = voteTable({
    ...demoTable().metadata, id: "district-sample", coverage: "partial",
    geography: { level: "cd", vintage: boundaries.cd.vintage },
  }, [{ id: cd.rows[0].id, dem: 0, rep: 0, other: 0, total: 0 }]);
  await expect(writeRelease(dir, { ...boundaries, cd }, [table])).rejects.toThrow(/example-redraw/);
  expect(latest()).toEqual(first);
  table.metadata.geography.vintage = cd.vintage;
  const next = await writeRelease(dir, { ...boundaries, cd }, [table]);
  expect(next.shapes.national.cd.file).not.toBe(first.shapes.national.cd.file);
  expect(readArrow(next.tables[0].file)).toEqual([{ id: cd.rows[0].id, dem: 0, rep: 0, other: 0, total: 0, margin: null }]);
});

it("accepts a declared redrawing of the same units and rejects one that changes them", async () => {
  const first = await writeRelease(dir, boundaries, [demoTable()]);
  const topology = JSON.parse(new TextDecoder().decode(boundaries.cd.national));
  topology.arcs[0][0][0]++;
  const cd = { ...boundaries.cd, national: Buffer.from(JSON.stringify(topology)), drawing: "sharper" };
  const next = await writeRelease(dir, { ...boundaries, cd }, [demoTable()]);
  expect(next.geographies.cd).toMatchObject({ vintage: first.geographies.cd.vintage, drawing: "sharper", file: first.geographies.cd.file });
  expect(next.shapes.national.cd.file).not.toBe(first.shapes.national.cd.file);
  // The same drawing name cannot hide a second change.
  topology.arcs[0][0][0]++;
  const again = { ...cd, national: Buffer.from(JSON.stringify(topology)) };
  await expect(writeRelease(dir, { ...boundaries, cd: again }, [demoTable()])).rejects.toThrow(/new vintage or drawing/);
  // A drawing cannot change the units: names and ids stay with the vintage.
  const renamed = { ...cd, drawing: "renamed", rows: cd.rows.map((r, i) => i ? r : { ...r, name: r.name + " (new)" }) };
  await expect(writeRelease(dir, { ...boundaries, cd: renamed }, [demoTable()])).rejects.toThrow(/units changed/);
  expect(latest()).toEqual(next);
});

it("fails on corrupt immutable content before advancing latest", async () => {
  const first = await writeRelease(dir, boundaries, [demoTable()]);
  writeFileSync(join(dir, first.geographies.cd.file), "corrupted");
  const update = demoTable();
  update.metadata.revision = "2";
  await expect(writeRelease(dir, boundaries, [update])).rejects.toThrow(/Corrupt/);
  expect(latest()).toEqual(first);
});

it("rejects duplicate and unknown IDs, incomplete coverage, changed columns and bad counts", async () => {
  const table = demoTable();
  const [row] = await validatedRows(table, boundaries.state);
  const check = (rows: TableFragment["rows"]) => validatedRows({ ...table, rows }, boundaries.state);
  await expect(check([row, row])).rejects.toThrow(/duplicate/);
  await expect(check([{ ...row, id: "1" }])).rejects.toThrow(/unknown/);
  await expect(check([row])).rejects.toThrow(/expected 51/);
  await expect(check([{ ...row, votes: 10 }])).rejects.toThrow(/columns/);
  await expect(check([{ ...row, dem: -1 }])).rejects.toThrow(/invalid count/);
  await expect(check([{ ...row, margin: Infinity }])).rejects.toThrow(/invalid fraction/);
  await expect(writeRelease(dir, boundaries, [table, table])).rejects.toThrow(/Duplicate table/);
});

it("checks reported totals and party counts independently", () => {
  const state = { id: "01", dem: 1, rep: 2, other: 0, total: 3 };
  const county = { ...state, id: "01001" };
  expect(() => voteTable(demoTable().metadata, [{ ...state, other: -1, total: 2 }])).toThrow(/invalid vote/);
  expect(() => checkTotals(2024, 4, [state], [county])).toThrow(/national total/);
  expect(() => checkTotals(2024, 3, [state], [{ ...county, dem: 2, rep: 1 }])).toThrow(/county dem/);
});

// A CI checkout with fetch-depth: 1 has no access to the historical files.
const hasSnapshot = spawnSync("git", ["cat-file", "-e", "6e6b7bc:data/manifest.json"]).status === 0;
it.skipIf(!hasSnapshot)("builds all presidential tables and preserves old AK/CT gaps", async () => {
  const manifest = await writeRelease(dir, boundaries, historicalTables());
  expect(manifest.tables).toHaveLength(10);
  for (const table of manifest.tables) {
    const rows = readArrow(table.file);
    if (table.geography.level === "state") {
      expect(rows).toHaveLength(51);
    } else if (table.id === "president-2024-county") {
      expect(rows).toHaveLength(3153);
    } else {
      expect(table.coverage).toBe("partial");
      expect(rows).toHaveLength(3104);
      expect(rows.some(row => /^(02|09)/.test(row.id))).toBe(false);
    }
  }
});

it("publishes water beside the shapes when there is some, without changing geographies", async () => {
  const { water: _, ...land } = boundaries;
  const without = await writeRelease(dir, land, [demoTable()]);
  expect(without.shapes.detail.water).toBeUndefined();
  const states = boundaries.state.rows.map(r => r.id);
  const water = { detail: Object.fromEntries(states.map(id => [id, Buffer.from(`{"s":"${id}"}`)])) };
  const next = await writeRelease(dir, { ...land, water }, [demoTable()]);
  expect(next.geographies).toEqual(without.geographies);
  expect(read(next.shapes.detail.water!.file.replace("{state}", "36")).toString()).toBe('{"s":"36"}');
});

it("publishes every metro in the index, without changing geographies", async () => {
  const { metros, ...rest } = boundaries;
  const without = await writeRelease(dir, rest, [demoTable()]);
  expect(without.shapes.metros).toBeUndefined();
  const next = await writeRelease(dir, { ...rest, metros }, [demoTable()]);
  expect(next.geographies).toEqual(without.geographies);
  const { index, file } = next.shapes.metros!;
  const areas: { id: string }[] = JSON.parse(read(index).toString()).metros;
  expect(areas.length).toBeGreaterThan(150);
  for (const { id } of areas) expect(JSON.parse(read(file.replace("{metro}", id)).toString()).id).toBe(id);
});
