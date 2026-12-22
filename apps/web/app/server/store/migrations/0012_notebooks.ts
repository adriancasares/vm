import type { Migration } from "kysely/migration";

export const m0012_notebooks: Migration = {
  async up(db) {
    await db.schema.createTable("notebook_revision")
      .addColumn("id", "text", c => c.notNull())
      .addColumn("version", "integer", c => c.notNull())
      .addColumn("owner_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("entry", "text", c => c.notNull())
      .addColumn("title", "text", c => c.notNull())
      .addColumn("files", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .addPrimaryKeyConstraint("notebook_version", ["id", "version"])
      .execute();
    await db.schema.createIndex("notebook_owner").on("notebook_revision")
      .columns(["owner_id", "id", "version"]).execute();
  },
  async down(db) {
    await db.schema.dropTable("notebook_revision").execute();
  },
};
