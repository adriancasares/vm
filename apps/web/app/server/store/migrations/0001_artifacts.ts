import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Portable types only: text ids (app-generated), bigint epoch ms (INTEGER on
// SQLite, int8 on Postgres), JSON as text.
export const m0001_artifacts: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("artifact")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("owner_id", "text", (c) => c.notNull())
      .addColumn("title", "text", (c) => c.notNull())
      .addColumn("visibility", "text", (c) => c.notNull())
      .addColumn("runtime", "text", (c) => c.notNull())
      .addColumn("entry", "text", (c) => c.notNull())
      .addColumn("draft_hash", "text")
      .addColumn("published_hash", "text")
      .addColumn("forked_from", "text")
      .addColumn("created_at", "bigint", (c) => c.notNull())
      .addColumn("updated_at", "bigint", (c) => c.notNull())
      .execute();

    await db.schema
      .createIndex("artifact_owner_updated_idx")
      .on("artifact")
      .columns(["owner_id", "updated_at"])
      .execute();

    await db.schema
      .createTable("revision")
      .addColumn("artifact_id", "text", (c) => c.notNull())
      .addColumn("hash", "text", (c) => c.notNull())
      .addColumn("author_id", "text", (c) => c.notNull())
      .addColumn("message", "text")
      .addColumn("created_at", "bigint", (c) => c.notNull())
      .addColumn("files", "text", (c) => c.notNull())
      .addPrimaryKeyConstraint("revision_pk", ["artifact_id", "hash"])
      .execute();

    await db.schema
      .createTable("revision_file")
      .addColumn("artifact_id", "text", (c) => c.notNull())
      .addColumn("hash", "text", (c) => c.notNull())
      .addColumn("path", "text", (c) => c.notNull())
      .addColumn("source", "text", (c) => c.notNull())
      .addPrimaryKeyConstraint("revision_file_pk", ["artifact_id", "hash", "path"])
      .execute();
  },

  async down(db: Kysely<any>) {
    await db.schema.dropTable("revision_file").execute();
    await db.schema.dropTable("revision").execute();
    await db.schema.dropTable("artifact").execute();
  },
};
