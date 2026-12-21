import type { Migration } from "kysely/migration";

export const m0010_edit_sessions: Migration = {
  async up(db) {
    await db.schema.createTable("edit_session")
      .addColumn("id", "text", c => c.primaryKey().notNull())
      .addColumn("digest", "text", c => c.unique().notNull())
      .addColumn("parent_key", "text", c => c.references("apikey.id").onDelete("cascade"))
      .addColumn("artifact_id", "text", c => c.notNull())
      .addColumn("base_hash", "text")
      .addColumn("fork_hash", "text")
      .addColumn("remaining", "integer", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull())
      .execute();
    await db.schema.createIndex("edit_expiry").on("edit_session").column("expires").execute();
    await db.schema.createIndex("edit_parent").on("edit_session").column("parent_key").execute();
    await db.schema.createTable("edit_revision")
      .addColumn("session_id", "text", c => c.notNull().references("edit_session.id").onDelete("cascade"))
      .addColumn("hash", "text", c => c.notNull())
      .addColumn("source", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .addPrimaryKeyConstraint("edit_revision_pk", ["session_id", "hash"]).execute();
    await db.schema.createTable("edit_budget")
      .addColumn("bucket", "text", c => c.notNull().primaryKey())
      .addColumn("uses", "integer", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull()).execute();
  },
  async down(db) {
    await db.schema.dropTable("edit_budget").execute();
    await db.schema.dropTable("edit_revision").execute();
    await db.schema.dropTable("edit_session").execute();
  },
};
