import type { Migration } from "kysely/migration";

export const m0015_run_inputs: Migration = {
  async up(db) {
    await db.schema.alterTable("notebook_run").addColumn("input_versions", "text").execute();
  },
  async down(db) {
    await db.schema.alterTable("notebook_run").dropColumn("input_versions").execute();
  },
};
