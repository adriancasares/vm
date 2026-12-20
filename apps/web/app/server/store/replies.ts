import type { Kysely } from "kysely";
import type { Database } from "./schema";
import { newId } from "./id";

export function chatReplies(db: Kysely<Database>) {
  return {
    // One temporary reply per model. Reopening replaces the old code and
    // late cleanup from another tab can only delete its own code.
    async open(ownerId: string, artifactId: string) {
      const code = newId(24);
      const expires = Date.now() + 15 * 60_000;
      const slot = { code, expires, owner_id: ownerId, source: null };
      await db.deleteFrom("chat_reply").where("expires", "<=", Date.now()).execute();
      await db.insertInto("chat_reply").values({ ...slot, artifact_id: artifactId })
        .onConflict(oc => oc.column("artifact_id").doUpdateSet(slot)).execute();
      return { code, expires };
    },
    async submit(code: string, source: string) {
      const result = await db.updateTable("chat_reply").set({ source })
        .where("code", "=", code).where("source", "is", null)
        .where("expires", ">", Date.now()).executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
    read(ownerId: string, code: string) {
      return db.selectFrom("chat_reply").select("source")
        .where("code", "=", code).where("owner_id", "=", ownerId)
        .where("expires", ">", Date.now()).executeTakeFirst();
    },
    close(ownerId: string, code: string) {
      return db.deleteFrom("chat_reply").where("owner_id", "=", ownerId).where("code", "=", code).execute();
    },
  };
}
