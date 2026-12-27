import type { Kysely } from "kysely";
import { newId } from "./id";
import type { Database } from "./schema";

export function datasetStore(db: Kysely<Database>) {
  return {
    // Host-only, called with the authorized immutable R2 key.
    async issueOutput(owner: string, key: string) {
      if (!key.startsWith("runs/") && !key.startsWith("releases/")) throw Error("Expected a run output");
      await db.deleteFrom("dataset_input").where("expires", "<=", Date.now()).execute();
      const ticket = newId(32);
      await db.insertInto("dataset_input").values({
        ticket, owner_id: owner, dataset_id: key, expires: Date.now() + 30_000,
      }).execute();
      return ticket;
    },
    async consumeInput(ticket: string) {
      const grant = await db.deleteFrom("dataset_input").where("ticket", "=", ticket)
        .where("expires", ">", Date.now()).returningAll().executeTakeFirst();
      if (!grant) return;
      if (grant.dataset_id.startsWith("runs/") || grant.dataset_id.startsWith("releases/")) return { outputKey: grant.dataset_id };
    },
    /** A file that was made public before uploads were removed. */
    publicFile(id: string) {
      return db.selectFrom("dataset").select(["id", "name"]).where("id", "=", id)
        .where("status", "=", "public").executeTakeFirst();
    },
  };
}
