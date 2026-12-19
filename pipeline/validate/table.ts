import type { Boundaries } from "../sources/boundaries/index.ts";
import type { Row, TableFragment } from "../sources/contract.ts";

/** Reject a mismatched plan before considering IDs, which may survive a redraw. */
export async function validatedRows({ metadata, rows }: TableFragment, boundaries: Boundaries): Promise<Row[]> {
  const { id, geography, columns } = metadata;
  if (!geography.vintage || geography.vintage !== boundaries.vintage) {
    throw new Error(`${id}: expected ${boundaries.vintage} boundaries, received ${geography.vintage}`);
  }
  if (![id, metadata.revision, metadata.source, metadata.sourceVersion, metadata.license].every(s => s?.trim())) {
    throw new Error(`${id}: missing table identity, source or license`);
  }
  const names = Object.keys(columns);
  const known = new Set(boundaries.rows.map(row => row.id));
  const byId = new Map<string, Row>();
  for await (const row of rows) {
    if (!known.has(row.id) || byId.has(row.id)) throw new Error(`${id}: unknown or duplicate id ${row.id}`);
    if (Object.keys(row).length !== names.length || !names.every(name => Object.hasOwn(row, name))) {
      throw new Error(`${id}: unexpected columns for ${row.id}`);
    }
    for (const name of names) {
      const value = row[name];
      if (value === null) continue;
      const { kind } = columns[name];
      const valid = kind === "count" ? typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        : kind === "fraction" ? typeof value === "number" && Math.abs(value) <= 1
        : typeof value === "string";
      if (!valid) throw new Error(`${id}: invalid ${kind} for ${row.id}.${name}`);
    }
    byId.set(row.id, row);
  }
  if (!byId.size || (metadata.coverage === "complete" && known.size !== byId.size)) {
    throw new Error(`${id}: expected ${known.size} rows, got ${byId.size}`);
  }
  // Canonicalize adapter order and preserve absent rows for partial tables.
  return [...known].filter(key => byId.has(key)).map(key => byId.get(key)!);
}
