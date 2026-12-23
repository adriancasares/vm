import type { Migration } from "kysely/migration";

export const m0019_notebook_storage: Migration = {
  async up(db) {
    await db.schema.alterTable("notebook_run").addColumn("storage_version", "integer").execute();
    await db.schema.alterTable("notebook_run").addColumn("retained", "text").execute();
    await db.schema.alterTable("notebook_run").addColumn("pending_delete", "text").execute();
    // Competing completions cannot both spend the same free space.
    await db.schema.createIndex("notebook_storage_version").unique().on("notebook_run")
      .columns(["owner_id", "notebook_id", "storage_version"]).execute();
  },
  async down(db) {
    await db.schema.dropIndex("notebook_storage_version").execute();
    for (const name of ["pending_delete", "retained", "storage_version"]) {
      await db.schema.alterTable("notebook_run").dropColumn(name).execute();
    }
  },
};
