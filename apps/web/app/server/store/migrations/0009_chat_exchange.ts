import type { Migration } from "kysely/migration";

export const m0009_chat_exchange: Migration = {
  async up(db) {
    await db.schema.alterTable("chat_reply").addColumn("snapshot", "text").execute();
    await db.schema.alterTable("chat_reply").addColumn("digest", "text").execute();
    await db.schema.createIndex("chat_reply_digest").unique().on("chat_reply").column("digest").execute();
  },
  async down(db) {
    await db.schema.dropIndex("chat_reply_digest").execute();
    await db.schema.alterTable("chat_reply").dropColumn("digest").execute();
    await db.schema.alterTable("chat_reply").dropColumn("snapshot").execute();
  },
};
