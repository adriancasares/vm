import type { Migration } from "kysely/migration";

export const m0006_artifact_stars: Migration = {
  async up(db) {
    await db.schema.createTable("artifact_star")
      .addColumn("user_id", "text", c => c.notNull())
      .addColumn("artifact_id", "text", c => c.notNull())
      .addColumn("created_at", "bigint", c => c.notNull())
      .addPrimaryKeyConstraint("artifact_star_pk", ["user_id", "artifact_id"])
      .execute();
    await db.schema.createIndex("artifact_star_recent").on("artifact_star")
      .columns(["user_id", "created_at"]).execute();
  },
  async down(db) {
    await db.schema.dropTable("artifact_star").execute();
  },
};
