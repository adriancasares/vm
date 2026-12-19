import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Manifest, ShapeFile } from "@models/data";
import { DEFAULT_SHAPE_FILES, type ShapeFiles } from "@models/map";
import { expect, it } from "vitest";
import type { TableFragment } from "../sources/contract.ts";
import { fixture } from "../fixtures/manifest.ts";

const root = resolve(import.meta.dirname, "../..");
const components = resolve(root, "apps/components");

function ids({ file, object }: ShapeFile, state = ""): string[] {
  const path = resolve(components, "public", file.replace("{state}", state));
  const topology = JSON.parse(readFileSync(path, "utf8"));
  return topology.objects[object].geometries.map((g: { id: string }) => g.id);
}

it("accepts the manifest's shape index directly in the map SDK", () => {
  const manifest: Manifest = fixture;
  const files: ShapeFiles = manifest.shapes;
  expect(files).toEqual(DEFAULT_SHAPE_FILES);
});

it("keeps canonical ids unique and preserves leading zeros and special reporting units", () => {
  const { state, county, cd } = fixture.shapes.national;
  for (const [shape, pattern] of [
    [state, /^\d{2}$/],
    [county, /^(\d{5}|02-HD\d{2})$/],
    [cd, /^\d{4}$/],
  ] as const) {
    const keys = ids(shape);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every(key => typeof key === "string" && pattern.test(key))).toBe(true);
  }
});

it("joins every county in the example release to both national and detail shapes", () => {
  const { tables: [table], geographies, shapes } = fixture;
  expect(table.geography.vintage).toBe(geographies[table.geography.level].vintage);
  const { file, ...metadata } = table;
  const margins: Record<string, number> = JSON.parse(readFileSync(resolve(root, table.source), "utf8"));
  const fragment = {
    metadata,
    rows: Object.entries(margins).map(([id, margin]) => ({ id, margin })),
  } satisfies TableFragment;
  expect(fragment.rows.every(row => Number.isFinite(row.margin) && Math.abs(row.margin) <= 1)).toBe(true);
  expect(Object.keys(fragment.rows[0]).sort()).toEqual(Object.keys(fragment.metadata.columns).sort());
  const national = ids(shapes.national.county).sort();
  expect(fragment.rows.map(row => row.id).sort()).toEqual(national);
  for (const state of ids(shapes.national.state)) {
    const detail = ids(shapes.detail.county, state);
    expect(detail.sort()).toEqual(national.filter(id => id.startsWith(state)));
  }
});
