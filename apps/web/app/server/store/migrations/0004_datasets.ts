import type { Migration } from "kysely/migration";

export const m0004_datasets: Migration = {
  async up(db) {
    await db.schema.createTable("dataset")
      .addColumn("id", "text", c => c.primaryKey())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("name", "text", c => c.notNull())
      .addColumn("bytes", "integer", c => c.notNull())
      .addColumn("rows", "integer", c => c.notNull())
      .addColumn("columns", "integer", c => c.notNull())
      .addColumn("status", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .execute();
    for (const field of ["owner_id", "status"]) {
      await db.schema.createIndex("dataset_" + field).on("dataset").columns([field, "created_at"]).execute();
    }
  },
  async down(db) {
    await db.schema.dropTable("dataset").execute();
  },
};
