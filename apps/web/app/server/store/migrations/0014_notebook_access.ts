import type { Migration } from "kysely/migration";

export const m0014_notebook_access: Migration = {
  async up(db) {
    await db.schema.createTable("notebook_access")
      .addColumn("digest", "text", c => c.primaryKey().notNull())
      .addColumn("owner_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("notebook_id", "text", c => c.notNull())
      .addColumn("worker_id", "text")
      .addColumn("scopes", "text", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull()).execute();
    await db.schema.createIndex("notebook_expiry").on("notebook_access").column("expires").execute();
    await db.schema.createIndex("notebook_grants").on("notebook_access").columns(["owner_id", "notebook_id"]).execute();
  },
  async down(db) {
    await db.schema.dropTable("notebook_access").execute();
  },
};
