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

  async function issueTicket(owner: string, target: string) {
    await db.deleteFrom("dataset_input").where("expires", "<=", Date.now()).execute();
    const ticket = newId(32);
    await db.insertInto("dataset_input").values({
      ticket, owner_id: owner, dataset_id: target, expires: Date.now() + 30_000,
    }).execute();
    return ticket;
  }

  async function visibleNames(ids: string[], owner?: string) {
    if (!ids.length) return new Map<string, string>();
    const rows = await db.selectFrom("dataset").select(["id", "name"])
      .where("status", "!=", "pending")
      .where(eb => owner ? eb.or([eb("status", "=", "public"), eb("owner_id", "=", owner)])
        : eb("status", "=", "public")).where("id", "in", ids).execute();
    return new Map(rows.map(row => [row.id, row.name]));
  }

  return {
    usage, remove, visibleNames,
    async unavailable(ids: string[], owner?: string) {
      const available = await visibleNames(ids, owner);
      return ids.filter(id => !available.has(id));
    },
    // Host-only, called with the authorized immutable R2 key. Upload IDs never contain slashes.
    issueOutput(owner: string, key: string) {
      if (!key.startsWith("runs/") && !key.startsWith("releases/")) throw Error("Expected a run output");
      return issueTicket(owner, key);
    },
    // One read for a single chosen file. A sandbox never receives a session or a
    // permanent link to private storage, even across repeated preview runs.
    async issueInput(owner: string, id: string) {
      const file = await owned(owner).where("id", "=", id).where("status", "!=", "pending")
        .select("id").executeTakeFirst();
      if (!file) return;
      return issueTicket(owner, id);
    },
    async consumeInput(ticket: string) {
      const grant = await db.deleteFrom("dataset_input").where("ticket", "=", ticket)
        .where("expires", ">", Date.now()).returningAll().executeTakeFirst();
      if (!grant) return;
      if (grant.dataset_id.startsWith("runs/") || grant.dataset_id.startsWith("releases/")) return { outputKey: grant.dataset_id };
      const file = await owned(grant.owner_id).where("id", "=", grant.dataset_id)
        .where("status", "!=", "pending").selectAll().executeTakeFirst();
      return file && metadata(file);
    },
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
