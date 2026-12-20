import type { Migration } from "kysely/migration";

export const m0005_dataset_inputs: Migration = {
  async up(db) {
    await db.schema.createTable("dataset_input")
      .addColumn("ticket", "text", c => c.primaryKey())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("dataset_id", "text", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull())
      .execute();
    await db.schema.createIndex("dataset_input_expiry").on("dataset_input").column("expires").execute();
  },
  async down(db) {
    await db.schema.dropTable("dataset_input").execute();
  },
};
