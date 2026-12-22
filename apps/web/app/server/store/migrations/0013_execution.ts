import type { Migration } from "kysely/migration";

export const m0013_execution: Migration = {
  async up(db) {
    await db.schema.createTable("personal_worker")
      .addColumn("id", "text", c => c.primaryKey().notNull())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("name", "text", c => c.notNull())
      .addColumn("digest", "text", c => c.notNull().unique())
      .addColumn("last_seen", "bigint").execute();
    await db.schema.createIndex("worker_owner").on("personal_worker").column("owner_id").execute();
    // Runs, including completed outputs, outlive device registration.
    await db.schema.createTable("notebook_run")
      .addColumn("id", "text", c => c.primaryKey().notNull())
      .addColumn("owner_id", "text", c => c.notNull())
      .addColumn("worker_id", "text", c => c.notNull())
      .addColumn("notebook_id", "text", c => c.notNull())
      .addColumn("revision", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .addColumn("status", "text", c => c.notNull())
      .addColumn("plan", "text")
      .addColumn("lease", "text")
      .addColumn("expires", "bigint")
      .addColumn("error", "text")
      .addColumn("outputs", "text")
      .addColumn("output_prefix", "text").execute();
    await db.schema.createIndex("worker_queue").on("notebook_run")
      .columns(["owner_id", "worker_id", "status", "created_at"]).execute();
    await db.schema.createIndex("run_history").on("notebook_run")
      .columns(["owner_id", "notebook_id", "created_at"]).execute();
  },
  async down(db) {
    await db.schema.dropTable("notebook_run").execute();
    await db.schema.dropTable("personal_worker").execute();
  },
};
