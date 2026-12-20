import type { Migration } from "kysely/migration";

export const m0003_presentation: Migration = {
  async up(db) {
    await db.schema.alterTable("artifact").addColumn("presentation", "text").execute();
  },
  async down(db) {
    await db.schema.alterTable("artifact").dropColumn("presentation").execute();
  },
};
