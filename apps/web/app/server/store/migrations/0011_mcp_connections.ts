import type { Migration } from "kysely/migration";

export const m0011_mcp_connections: Migration = {
  async up(db) {
    await db.schema.createTable("mcp_connection")
      .addColumn("parent_key", "text", c => c.primaryKey().notNull().references("apikey.id").onDelete("cascade"))
      .addColumn("owner_id", "text", c => c.notNull().references("user.id").onDelete("cascade"))
      .addColumn("client", "text", c => c.notNull())
      .addColumn("resource", "text", c => c.notNull())
      .addColumn("family", "text", c => c.notNull().unique())
      .addColumn("refresh_digest", "text", c => c.notNull())
      .addColumn("access_digest", "text", c => c.notNull().unique())
      .addColumn("access_expires", "bigint", c => c.notNull())
      .addColumn("expires", "bigint", c => c.notNull())
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("mcp_connection").execute();
  },
};
