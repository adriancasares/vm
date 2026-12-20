import type { Kysely, Selectable } from "kysely";
import { storageLimit, type DatasetFile } from "../../lib/datasets";
import { newId } from "./id";
import { type Database, type DatasetTable, toMs } from "./schema";

type Row = Selectable<DatasetTable>;

function metadata(row: Row): DatasetFile {
  const { id, name, status, rows, columns, bytes } = row;
  if (status === "pending") throw Error("Dataset is still uploading");
  return { id, name, status, rows, columns, bytes, createdAt: toMs(row.created_at) };
}

export function datasetStore(db: Kysely<Database>) {
  const owned = (owner: string) => db.selectFrom("dataset").where("owner_id", "=", owner);
  async function usage(owner: string) {
    const total = await owned(owner).select(eb => eb.fn.sum("bytes").as("used")).executeTakeFirstOrThrow();
    return Number(total.used ?? 0);
  }
  async function remove(owner: string, id: string) {
    await db.deleteFrom("dataset").where("owner_id", "=", owner).where("id", "=", id).execute();
  }

  return {
    usage, remove,
    // Commit the reservation *before* counting. Concurrent writers see either each
    // other's reservations or their completed uploads. Neither can overspend.
    async reserve(owner: string, file: Pick<DatasetFile, "name" | "bytes" | "rows" | "columns">) {
      const id = newId();
      await db.insertInto("dataset").values({
        ...file, id, owner_id: owner, status: "pending", created_at: Date.now(),
      }).execute();
      let keep = false;
      try {
        keep = await usage(owner) <= storageLimit;
        return keep ? id : null;
      } finally {
        if (!keep) await remove(owner, id);
      }
    },
    async finish(owner: string, id: string) {
      return metadata(await db.updateTable("dataset").set({ status: "private" })
        .where("owner_id", "=", owner).where("id", "=", id).where("status", "=", "pending")
        .returningAll().executeTakeFirstOrThrow());
    },
    async visibility(owner: string, id: string, status: DatasetFile["status"]) {
      const row = await db.updateTable("dataset").set({ status }).where("id", "=", id)
        .where("owner_id", "=", owner).where("status", "!=", "pending").returningAll().executeTakeFirst();
      return row && metadata(row);
    },
    async get(id: string, owner?: string) {
      const row = await db.selectFrom("dataset").selectAll().where("id", "=", id).executeTakeFirst();
      if (!row || row.status === "pending" || (row.owner_id !== owner && row.status !== "public")) return;
      return { file: metadata(row), mine: row.owner_id === owner };
    },
    async list(owner: string | null, offset = 0, limit = 21) {
      const query = owner === null ? db.selectFrom("dataset").where("status", "=", "public")
        : owned(owner).where("status", "!=", "pending");
      return (await query.selectAll().orderBy("created_at", "desc").orderBy("id")
        .offset(offset).limit(limit).execute()).map(metadata);
    },
  };
}
