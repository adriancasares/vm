import type { Migration } from "kysely/migration";

export const m0008_chat_replies: Migration = {
  async up(db) {
    await db.schema.createTable("chat_reply")
      .addColumn("artifact_id", "text", c => c.primaryKey().references("artifact.id").onDelete("cascade"))
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("code", "text", c => c.notNull().unique())
      .addColumn("expires", "bigint", c => c.notNull())
      .addColumn("source", "text")
      .execute();
    await db.schema.createIndex("chat_reply_expiry").on("chat_reply").column("expires").execute();
  },
  async down(db) {
    await db.schema.dropTable("chat_reply").execute();
  },
};
