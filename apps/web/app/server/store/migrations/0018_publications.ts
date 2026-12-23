import type { Migration } from "kysely/migration";

export const m0018_publications: Migration = {
  async up(db) {
    await db.schema.createTable("publication")
      .addColumn("id", "text", c => c.primaryKey().notNull())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("notebook_id", "text", c => c.notNull())
      .addColumn("kind", "text", c => c.notNull())
      .addColumn("uid", "text")
      .addColumn("output", "text")
      .addColumn("title", "text", c => c.notNull())
      .addColumn("description", "text", c => c.notNull())
      .addColumn("visibility", "text", c => c.notNull())
      .addColumn("sharing", "text", c => c.notNull())
      .addColumn("version", "integer", c => c.notNull())
      .addColumn("updated_at", "bigint", c => c.notNull()).execute();
    await db.schema.createIndex("publication_source").on("publication").columns(["owner_id", "notebook_id"]).execute();
    await db.schema.createIndex("publication_catalog").on("publication").columns(["kind", "visibility", "updated_at"]).execute();
    await db.schema.createTable("publication_release")
      .addColumn("publication_id", "text", c => c.notNull().references("publication.id").onDelete("cascade"))
      .addColumn("version", "integer", c => c.notNull())
      .addColumn("revision", "text", c => c.notNull())
      .addColumn("snapshot", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .addPrimaryKeyConstraint("release_version", ["publication_id", "version"]).execute();
    await db.schema.createTable("frozen_input")
      .addColumn("id", "text", c => c.primaryKey().notNull())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("object_key", "text", c => c.notNull()).execute();
  },
  async down(db) {
    await db.schema.dropTable("frozen_input").execute();
    await db.schema.dropTable("publication_release").execute();
    await db.schema.dropTable("publication").execute();
  },
};
