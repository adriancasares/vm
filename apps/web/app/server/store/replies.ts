import { createHash } from "node:crypto";
import type { Kysely } from "kysely";
import type { Database } from "./schema";
import { newId } from "./id";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function chatReplies(db: Kysely<Database>) {
  return {
    // Only the owner gets the stable id. The chat credential changes at
    // redemption and disappears on submission, with one expiry for both.
    async open(ownerId: string, artifactId: string, snapshot: string, minutes: number) {
      const id = newId(24);
      const code = newId(24);
      const expires = Date.now() + minutes * 60_000;
      const slot = { code: id, digest: digest(code), snapshot, expires, owner_id: ownerId, source: null };
      await db.deleteFrom("chat_reply").where("expires", "<=", Date.now()).execute();
      await db.insertInto("chat_reply").values({ ...slot, artifact_id: artifactId })
        .onConflict(oc => oc.column("artifact_id").doUpdateSet(slot)).execute();
      return { id, code, expires };
    },
    async redeem(code: string) {
      const hash = digest(code);
      const row = await db.selectFrom("chat_reply").innerJoin("artifact", "artifact.id", "chat_reply.artifact_id")
        .select(["chat_reply.code", "snapshot", "artifact.entry", "expires"])
        .where("digest", "=", hash).where("expires", ">", Date.now()).executeTakeFirst();
      if (!row || row.snapshot === null) return;
      // Only the winner of this conditional update may return the snapshot.
      // Closing, replacing or redeeming the slot invalidates a concurrent read.
      const replyToken = newId(32);
      const result = await db.updateTable("chat_reply").set({ snapshot: null, digest: digest(replyToken) })
        .where("code", "=", row.code).where("digest", "=", hash)
        .where("expires", ">", Date.now()).executeTakeFirst();
      if (result.numUpdatedRows === 1n) return { entry: row.entry, source: row.snapshot, replyToken, expires: Number(row.expires) };
    },
    async submit(token: string, source: string) {
      const result = await db.updateTable("chat_reply").set({ source, digest: null })
        .where("digest", "=", digest(token)).where("snapshot", "is", null).where("source", "is", null)
        .where("expires", ">", Date.now()).executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
    async read(ownerId: string, id: string) {
      const row = await db.selectFrom("chat_reply").select(["source", eb => eb("snapshot", "is", null).as("redeemed")])
        .where("code", "=", id).where("owner_id", "=", ownerId)
        .where("expires", ">", Date.now()).executeTakeFirst();
      if (row) return { source: row.source, redeemed: Boolean(row.redeemed) };
    },
    close(ownerId: string, id: string) {
      return db.deleteFrom("chat_reply").where("owner_id", "=", ownerId).where("code", "=", id).execute();
    },
  };
}
