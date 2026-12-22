import type { Migration } from "kysely/migration";

export const m0017_notebook_avatar: Migration = {
  async up(db) {
    await db.schema.createTable("notebook_avatar")
      .addColumn("owner_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("notebook_id", "text", c => c.notNull())
      .addColumn("icon", "text", c => c.notNull())
      .addPrimaryKeyConstraint("notebook_avatar_key", ["owner_id", "notebook_id"])
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("notebook_avatar").execute();
  },
};
