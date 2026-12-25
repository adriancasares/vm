import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { float64, tableFromArrays, tableToIPC, utf8 } from "@uwdata/flechette";
import type { Level, Manifest, TableInfo } from "@models/data";
import type { BoundarySet } from "../sources/boundaries/index.ts";
import type { Row, TableFragment } from "../sources/contract.ts";
import { validatedRows } from "../validate/table.ts";

function hash(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

export function arrow(rows: Record<string, string | number | null>[], columns?: TableInfo["columns"]) {
  const names = Object.keys(columns ?? rows[0]);
  const arrays = Object.fromEntries(names.map(name => [name, rows.map(row => row[name])]));
  const types = Object.fromEntries(names.map(name => {
    const kind = columns?.[name].kind;
    const numeric = kind ? kind === "count" || kind === "fraction" : typeof rows[0][name] === "number";
    return [name, numeric ? float64() : utf8()];
  }));
  return tableToIPC(tableFromArrays(arrays, { types }), { format: "file" })!;
}

const levels = ["state", "county", "cd"] as const;

/**
 * Published identities remain immutable, even when an older vintage is reintroduced.
 * Identical ids can hide a redistricting, so changed shapes under one vintage
 * also fail unless they declare a new drawing of the same units.
 */
export function checkHistory(previous: Manifest, next: Manifest) {
  for (const level of levels) {
    const before = previous.geographies[level];
    const after = next.geographies[level];
    if (before.vintage !== after.vintage) continue;
    if (before.file !== after.file) throw new Error(`${level} units changed without a new vintage`);
    const redrawn = previous.shapes.national[level].file !== next.shapes.national[level].file ||
      previous.shapes.detail[level]?.file !== next.shapes.detail[level]?.file;
    if (redrawn && before.drawing === after.drawing) {
      throw new Error(`${level} boundaries changed without a new vintage or drawing`);
    }
  }
  for (const table of next.tables) {
    const before = previous.tables.find(t => t.id === table.id && t.revision === table.revision);
    if (before && JSON.stringify(before) !== JSON.stringify(table)) {
      throw new Error(`${table.id} changed without a new revision`);
    }
  }
}

/** Local, single-writer release. No external uploads. Only manifest.json is mutable. */
export async function writeRelease(dir: string, boundaries: BoundarySet, fragments: TableFragment[]) {
  const assets = new Map<string, Uint8Array>();
  function asset(data: Uint8Array, ext: string) {
    const file = `objects/${hash(data)}.${ext}`;
    assets.set(file, data);
    return file;
  }
  const shapes: Manifest["shapes"] = { national: {} as Manifest["shapes"]["national"], detail: {} };
  const geographies = {} as Manifest["geographies"];
  for (const level of levels) {
    const { national, detail, vintage, drawing, rows, object } = boundaries[level];
    geographies[level] = { vintage, ...drawing && { drawing }, file: asset(arrow(rows), "arrow") };
    shapes.national[level] = { object, file: asset(national, "topojson") };
    if (detail) {
      const states = boundaries.state.rows.map(r => r.id);
      const digest = hash(states.map(id => id + hash(detail[id])).join());
      const file = `objects/${digest}/{state}.topojson`;
      for (const id of states) assets.set(file.replace("{state}", id), detail[id]);
      shapes.detail[level] = { object, file };
    }
  }

  if (boundaries.water) {
    const { detail } = boundaries.water;
    const states = boundaries.state.rows.map(r => r.id);
    const digest = hash(states.map(id => id + hash(detail[id])).join());
    const file = `objects/${digest}/{state}.topojson`;
    for (const id of states) assets.set(file.replace("{state}", id), detail[id]);
    shapes.detail.water = { object: "water", file };
  }

  if (boundaries.metros) {
    const { index, areas } = boundaries.metros;
    const ids = Object.keys(areas).sort();
    const digest = hash(ids.map(id => id + hash(areas[id])).join());
    const file = `objects/${digest}/{metro}.json`;
    for (const id of ids) assets.set(file.replace("{metro}", id), areas[id]);
    shapes.metros = { index: asset(index, "json"), file };
  }

  const tables: TableInfo[] = [];
  for (const fragment of fragments) {
    const { metadata } = fragment;
    if (tables.some(t => t.id === metadata.id)) throw new Error(`Duplicate table ${metadata.id}`);
    const rows = await validatedRows(fragment, boundaries[metadata.geography.level]);
    tables.push({ ...metadata, file: asset(arrow(rows, metadata.columns), "arrow") });
  }
  tables.sort((a, b) => a.id < b.id ? -1 : 1);
  const body = { geographies, shapes, tables };
  const manifest: Manifest = { version: 2, release: hash(JSON.stringify(body)), ...body };
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");

  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (/^manifest-[0-9a-f]{64}\.json$/.test(file)) {
      checkHistory(JSON.parse(readFileSync(join(dir, file), "utf8")), manifest);
    }
  }

  // Check any existing content-addressed file before making the snapshot discoverable.
  assets.set(`manifest-${manifest.release}.json`, bytes);
  for (const [file, data] of assets) {
    const path = join(dir, file);
    if (existsSync(path)) {
      if (!readFileSync(path).equals(data)) throw new Error(`Corrupt asset: ${file}`);
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data, { flag: "wx" });
    }
  }
  const temp = join(dir, `manifest-${randomUUID()}.tmp`);
  writeFileSync(temp, bytes);
  renameSync(temp, join(dir, "manifest.json"));
  return manifest;
}
