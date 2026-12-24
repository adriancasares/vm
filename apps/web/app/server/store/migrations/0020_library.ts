import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const m0020_library: Migration = {
  async up(db) {
    await db.schema.createTable("library_activity")
      .addColumn("user_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("content_id", "text", c => c.notNull())
      .addColumn("starred", "bigint", c => c.notNull().defaultTo(0))
      .addColumn("viewed", "bigint", c => c.notNull().defaultTo(0))
      .addPrimaryKeyConstraint("library_key", ["user_id", "content_id"]).execute();
    await sql`insert into library_activity (user_id, content_id, starred)
      select user_id, artifact_id, created_at from artifact_star
      where user_id in (select id from "user")`.execute(db);
  },
  async down(db) {
    await db.schema.dropTable("library_activity").execute();
  },
};
