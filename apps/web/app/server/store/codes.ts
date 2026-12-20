import type { Insertable, Kysely } from "kysely";
import type { Database } from "./schema";

export function authorizationCodes(db: Kysely<Database>) {
  return {
    async issue(row: Insertable<Database["agent_code"]>) {
      await db.deleteFrom("agent_code").where("expires", "<=", Date.now()).execute();
      await db.insertInto("agent_code").values(row).execute();
    },
    // The single registered client and callback are fixed at the protocol boundary.
    consume(digest: string, challenge: string, resource: string) {
      return db.deleteFrom("agent_code")
        .where("digest", "=", digest)
        .where("challenge", "=", challenge)
        .where("resource", "=", resource)
        .where("expires", ">", Date.now())
        .returning(["owner_id", "artifact_id", "scope"]).executeTakeFirst();
    },
  };
}
