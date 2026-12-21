import { createHash } from "node:crypto";
import type { Kysely, Selectable } from "kysely";
import { newId } from "./id";
import type { Database } from "./schema";
import { DraftConflict, hashFiles } from "./store";

export type EditSession = Selectable<Database["edit_session"]>;
export const editLifetime = 60 * 60 * 1000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function editSessions(db: Kysely<Database>) {
  const active = () => db.selectFrom("edit_session").selectAll().where("expires", ">", Date.now());

  // A fixed hourly budget across Workers. Consume atomically, including on D1.
  async function reserve(key: string, limit: number) {
    const expires = (Math.floor(Date.now() / editLifetime) + 1) * editLifetime;
    const row = await db.insertInto("edit_budget").values({ bucket: expires + ":" + key, uses: 1, expires })
      .onConflict(oc => oc.column("bucket").doUpdateSet(eb => ({ uses: eb("edit_budget.uses", "+", 1) }))
        .where("edit_budget.uses", "<", limit)).returning("uses").executeTakeFirst();
    return !!row;
  }

  async function record(id: string, hash: string, source: string) {
    await db.insertInto("edit_revision").values({ session_id: id, hash, source, created_at: Date.now() })
      .onConflict(oc => oc.columns(["session_id", "hash"]).doNothing()).execute();
  }

  return {
    async reserveFork(ip: string | null) {
      if (ip && !await reserve(digest(ip), 10)) return false;
      return reserve("global", 100);
    },

    async open(artifactId: string, parent: { id: string; expiresAt: number } | null,
               fork?: { hash: string; source: string }) {
      const id = newId(24);
      const editToken = "mdl_edit_" + newId(48);
      const expires = Math.min(Date.now() + editLifetime, parent?.expiresAt ?? Infinity);
      await db.deleteFrom("edit_session").where("expires", "<=", Date.now()).execute();
      await db.deleteFrom("edit_budget").where("expires", "<=", Date.now()).execute();
      await db.insertInto("edit_session").values({
        id, digest: digest(editToken), artifact_id: artifactId, parent_key: parent?.id ?? null,
        base_hash: fork?.hash ?? null, fork_hash: fork?.hash ?? null, remaining: 50, expires,
      }).execute();
      if (fork) await record(id, fork.hash, fork.source);
      return { id, editToken, expiresAt: expires };
    },

    byToken(token: string) {
      return active().where("digest", "=", digest(token)).executeTakeFirst();
    },
    byGrant(id: string, key: string) {
      return active().where("id", "=", id).where("parent_key", "=", key).executeTakeFirst();
    },
    preview(id: string) {
      return active().where("id", "=", id).where("fork_hash", "is not", null).executeTakeFirst();
    },
    async consume(id: string) {
      const result = await db.updateTable("edit_session").set(eb => ({ remaining: eb("remaining", "-", 1) }))
        .where("id", "=", id).where("expires", ">", Date.now()).where("remaining", ">", 0).executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
    async source(id: string, hash: string) {
      const row = await db.selectFrom("edit_revision").select("source").where("session_id", "=", id)
        .where("hash", "=", hash).executeTakeFirst();
      return row?.source;
    },
    history(id: string) {
      return db.selectFrom("edit_revision").select("hash").where("session_id", "=", id)
        .orderBy("created_at", "desc").execute();
    },
    async save(id: string, baseHash: string, entry: string, source: string) {
      const hash = await hashFiles({ [entry]: source });
      await record(id, hash, source);
      const result = await db.updateTable("edit_session").set({ fork_hash: hash })
        .where("id", "=", id).where("fork_hash", "=", baseHash).where("expires", ">", Date.now()).executeTakeFirst();
      if (!result.numUpdatedRows) throw new DraftConflict("The fork changed. Read it again before saving.");
      return hash;
    },
    async close(id: string, hash: string) {
      const result = await db.deleteFrom("edit_session").where("id", "=", id)
        .where("fork_hash", "=", hash).executeTakeFirst();
      return result.numDeletedRows === 1n;
    },
  };
}
