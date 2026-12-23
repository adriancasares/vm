import type { Kysely } from "kysely";
import type { Run } from "@models/protocol";
import type { Database } from "./schema";
import type { BlobBucket } from "../services";
import { DraftConflict } from "./store";

export type SavedTable = { run: string; name: string; key: string; bytes: number };
export type Inventory = { id: string; version: number; tables: SavedTable[] };

/** The newest successful run owns the notebook's working set. One statement
 * commits the lease, results and quota together, including on D1. */
export async function inventory(db: Kysely<Database>, owner: string, notebook: string): Promise<Inventory | undefined> {
  const row = await db.selectFrom("notebook_run").select(["id", "storage_version", "retained"])
    .where("owner_id", "=", owner).where("notebook_id", "=", notebook)
    .where("storage_version", "is not", null).orderBy("storage_version", "desc").limit(1).executeTakeFirst();
  if (row?.retained) return { id: row.id, version: row.storage_version!, tables: JSON.parse(row.retained) };
}

// Legacy runs have no sizes. Resolve them once on the first change, using
// object metadata so even a large history doesn't load the tables into RAM.
export async function workingSet(db: Kysely<Database>, bucket: BlobBucket, owner: string, notebook: string, replacingAll = false): Promise<Inventory> {
  const current = await inventory(db, owner, notebook);
  if (current) return current;
  const rows = await db.selectFrom("notebook_run").select(["id", "output_prefix", "outputs"])
    .where("owner_id", "=", owner).where("notebook_id", "=", notebook)
    .where("status", "=", "completed").orderBy("created_at", "desc").execute();
  const tables: SavedTable[] = [];
  for (const row of rows) {
    if (!row.output_prefix || !row.outputs) continue;
    for (const name of JSON.parse(row.outputs) as string[]) {
      const key = row.output_prefix + name;
      if (replacingAll) {
        // Only the key is needed to retire a previous full working set.
        tables.push({ name, key, run: row.id, bytes: 0 });
        continue;
      }
      const head = await bucket.head(key);
      if (!head) continue;
      const bytes = typeof head === "object" && "size" in head && typeof head.size === "number"
        ? head.size : (await (await bucket.get(key))?.arrayBuffer())?.byteLength;
      if (bytes !== undefined) tables.push({ name, key, run: row.id, bytes });
    }
  }
  return { id: rows[0]?.id ?? "", version: 0, tables };
}

export function available(run: Run, current?: Inventory): Run {
  if (!current || run.status !== "completed") return run;
  const kept = current.tables.filter(t => t.run === run.id);
  const outputs = kept.map(t => t.name);
  const cleared = run.outputs.filter(name => !outputs.includes(name));
  return { ...run, outputs, sizes: Object.fromEntries(kept.map(t => [t.name, t.bytes])),
    ...(cleared.length && { cleared }) };
}

export function storageUpdate(previous: Inventory, tables: SavedTable[]) {
  const keep = new Set(tables.map(t => t.key));
  const removed = previous.tables.filter(t => !keep.has(t.key)).map(t => t.key);
  return { storage_version: previous.version + 1, retained: JSON.stringify(tables),
    pending_delete: removed.length ? JSON.stringify(removed) : null };
}

// Delete only private, immutable run keys after a winning commit. Retain a
// retry list if the object store is unavailable. Releases use separate keys.
export async function sweep(db: Kysely<Database>, bucket: BlobBucket, owner: string, notebook: string) {
  const rows = await db.selectFrom("notebook_run").select(["id", "pending_delete"])
    .where("owner_id", "=", owner).where("notebook_id", "=", notebook)
    .where("pending_delete", "is not", null).execute();
  for (const row of rows) {
    const keys: string[] = JSON.parse(row.pending_delete!);
    for (let i = 0; i < keys.length; i += 10) {
      await Promise.all(keys.slice(i, i + 10).filter(key => key.startsWith("runs/")).map(key => bucket.delete(key)));
    }
    await db.updateTable("notebook_run").set({ pending_delete: null }).where("id", "=", row.id)
      .where("pending_delete", "=", row.pending_delete).execute();
  }
}

export async function clearTables(db: Kysely<Database>, owner: string, notebook: string, revision: string,
  previous: Inventory, keep: SavedTable[]) {
  const updated = await db.updateTable("notebook_run").set(storageUpdate(previous, keep))
    .where("owner_id", "=", owner).where("notebook_id", "=", notebook).where("id", "=", previous.id)
    .where("storage_version", previous.version ? "=" : "is", previous.version || null)
    .where("pending_delete", "is", null)
    .where(eb => eb.not(eb.exists(eb.selectFrom("notebook_revision").select("id")
      .where("id", "=", notebook).where("version", ">", Number(revision)))))
    .where(eb => eb.not(eb.exists(eb.selectFrom("notebook_run as newer").select("id")
      .where("notebook_id", "=", notebook).where("owner_id", "=", owner)
      .where("storage_version", ">", previous.version))))
    .returning("id").executeTakeFirst();
  if (!updated) throw new DraftConflict("Results changed. Review the tables again.");
}
