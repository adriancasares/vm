import { publicTables } from "../publish/catalog.ts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Dataset } from "@models/data";
import { expect, it } from "vitest";
import { writeRelease } from "../publish/release.ts";
import { readBoundaries } from "../sources/boundaries/index.ts";
import { demoTable } from "../sources/demo/index.ts";
import { countyTables } from "../sources/medsl/index.ts";

it("ships comparable MEDSL counties alongside the fictional state table", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "models-medsl-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const boundaries = readBoundaries(resolve(import.meta.dirname, "../../apps/components/public/geo/shapes"));
  await writeRelease(dir, boundaries, [demoTable(), ...countyTables()]);
  const ds = await Dataset.open({ read: async file => readFileSync(join(dir, file)) });
  const published = await publicTables();
  for (const { file } of [...Object.values(ds.manifest.geographies), ...ds.manifest.tables]) {
    const bytes = readFileSync(join(dir, file));
    expect(Object.values(published).some(table => bytes.equals(table))).toBe(true);
  }
  expect(ds.manifest.tables.map(t => t.license)).toEqual([
    "Project-authored synthetic fixture", "CC0-1.0", "CC0-1.0", "CC0-1.0",
  ]);
  const results = await Promise.all([2016, 2020, 2024].map(year =>
    ds.results({ office: "president", year }, "county")));
  const [first, middle, last] = results;
  const geo = last.geography;
  expect(results.map(r => Object.keys(r.margins).length)).toEqual([3104, 3104, 3144]);
  expect(results.map(r => r.votes!.total.reduce((sum, n) => sum + (n || 0), 0)))
    .toEqual([134527515, 156294910, 153450141]);
  expect(results.map(r => r.votes!.total[geo.indexOf("29095")])).toEqual([301876, 333063, 318017]);
  expect(results.every(r => r.margins["09110"] === undefined)).toBe(true);
  expect(last.margins["02-HD01"]).toBeCloseTo((3367 - 4861) / 8584);
  const change = geo.keyed(last.marginShift(middle));
  expect(change["02-HD01"]).toBeUndefined();
  expect(change["04013"] * 100).toBeCloseTo(-5.65);
  expect(middle.marginShift(first)[geo.indexOf("04013")] * 100).toBeCloseTo(5.02);
});
