import type { Migration } from "kysely/migration";

/** When a worker claimed and finished a run, and what it reported doing. */
export const m0016_run_progress: Migration = {
  async up(db) {
    await db.schema.alterTable("notebook_run").addColumn("started_at", "bigint").execute();
    await db.schema.alterTable("notebook_run").addColumn("finished_at", "bigint").execute();
    await db.schema.alterTable("notebook_run").addColumn("progress", "text").execute();
  },
  async down(db) {
    await db.schema.alterTable("notebook_run").dropColumn("progress").execute();
    await db.schema.alterTable("notebook_run").dropColumn("finished_at").execute();
    await db.schema.alterTable("notebook_run").dropColumn("started_at").execute();
  },
};
