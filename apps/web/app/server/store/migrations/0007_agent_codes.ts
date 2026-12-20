import type { Migration } from "kysely/migration";

export const m0007_agent_codes: Migration = {
  async up(db) {
    await db.schema.createTable("agent_code")
      .addColumn("digest", "text", c => c.primaryKey())
      .addColumn("challenge", "text", c => c.notNull())
      .addColumn("resource", "text", c => c.notNull())
      .addColumn("owner_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("artifact_id", "text", c => c.notNull())
      .addColumn("scope", "text", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull())
      .execute();
    await db.schema.createIndex("agent_code_expiry").on("agent_code").column("expires").execute();
  },
  async down(db) {
    await db.schema.dropTable("agent_code").execute();
  },
};
