// Helpers shared by the results build scripts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tableFromArrays, tableToIPC, utf8 } from '@uwdata/flechette';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RAW = join(ROOT, 'pipeline', 'raw');
export const OUT = join(ROOT, 'data');

/**
 * County FIPS changes since 2008, mapped onto the current geography:
 * Shannon County, SD was renamed Oglala Lakota (2015); Bedford city, VA merged into
 * Bedford County (2013); Kansas City, MO reports separately but lies (for its own
 * election board) entirely in Jackson County.
 */
export const COUNTY_RENAMES: Record<string, string> = { '46113': '46102', '51515': '51019', '2938000': '29095' };

/** Downloads `url` into pipeline/raw once; returns the local path. */
export async function cachedPath(file: string, url: string): Promise<string> {
  const path = join(RAW, file);
  if (!existsSync(path)) {
    await mkdir(RAW, { recursive: true });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url} failed: ${res.status}`);
    await writeFile(path, new Uint8Array(await res.arrayBuffer()));
  }
  return path;
}

export async function cached(file: string, url: string): Promise<string> {
  return readFile(await cachedPath(file, url), 'utf8');
}

export function resultsTable(rows: { id: string; dem: number; rep: number; total: number }[]) {
  return tableFromArrays(
    {
      id: rows.map(r => r.id),
      dem: Int32Array.from(rows, r => r.dem),
      rep: Int32Array.from(rows, r => r.rep),
      other: Int32Array.from(rows, r => r.total - r.dem - r.rep),
      total: Int32Array.from(rows, r => r.total),
    },
    { types: { id: utf8() } },
  );
}

export async function write(path: string, table: ReturnType<typeof tableFromArrays>) {
  const full = join(OUT, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, tableToIPC(table, { format: 'file' })!);
}

/**
 * Replaces one office's entries in manifest.json, keeping other offices and sections
 * owned by other scripts (e.g. `shapes`). `extra` sets further top-level keys.
 */
export async function updateManifest(office: string, entries: { office: string; year: number }[], extra: Record<string, unknown> = {}) {
  const path = join(OUT, 'manifest.json');
  const previous = existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : {};
  const others = (previous.results ?? []).filter((r: { office: string }) => r.office !== office);
  const results = [...others, ...entries].sort((a, b) => a.office.localeCompare(b.office) || b.year - a.year);
  await writeFile(path, JSON.stringify({ ...previous, version: 1, ...extra, results }, null, 2) + '\n');
}
