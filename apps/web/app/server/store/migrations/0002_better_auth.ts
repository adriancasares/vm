import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { sqlFamily } from "../dialect";

/**
 * Better Auth core tables + `apikey` plugin table, hand-written to match what
 * `getMigrations()` from better-auth@1.7 emits for our config (see
 * test/auth.test.ts, which diffs against it).
 *
 * The one deliberate exception to the portable-types rule: Better Auth chooses
 * its own encodings per dialect (dates as ISO text and booleans as 0/1 on
 * SQLite; `timestamptz` and `boolean` on Postgres), so date/bool column types
 * follow it. Our own tables never do this.
 */
export const m0002_better_auth: Migration = {
  async up(db: Kysely<any>) {
    const pg = sqlFamily(db) === "postgres";
    const date = pg ? "timestamptz" : "date";
    const bool = pg ? "boolean" : "integer";

    await db.schema
      .createTable("user")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("email", "text", (c) => c.notNull().unique())
      .addColumn("emailVerified", bool, (c) => c.notNull())
      .addColumn("image", "text")
      .addColumn("createdAt", date, (c) => c.notNull())
      .addColumn("updatedAt", date, (c) => c.notNull())
      .execute();

    await db.schema
      .createTable("session")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("expiresAt", date, (c) => c.notNull())
      .addColumn("token", "text", (c) => c.notNull().unique())
      .addColumn("createdAt", date, (c) => c.notNull())
      .addColumn("updatedAt", date, (c) => c.notNull())
      .addColumn("ipAddress", "text")
      .addColumn("userAgent", "text")
      .addColumn("userId", "text", (c) =>
        c.notNull().references("user.id").onDelete("cascade"),
      )
      .execute();

    await db.schema
      .createTable("account")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("accountId", "text", (c) => c.notNull())
      .addColumn("providerId", "text", (c) => c.notNull())
      .addColumn("userId", "text", (c) =>
        c.notNull().references("user.id").onDelete("cascade"),
      )
      .addColumn("accessToken", "text")
      .addColumn("refreshToken", "text")
      .addColumn("idToken", "text")
      .addColumn("accessTokenExpiresAt", date)
      .addColumn("refreshTokenExpiresAt", date)
      .addColumn("scope", "text")
      .addColumn("password", "text")
      .addColumn("createdAt", date, (c) => c.notNull())
      .addColumn("updatedAt", date, (c) => c.notNull())
      .execute();

    await db.schema
      .createTable("verification")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("identifier", "text", (c) => c.notNull())
      .addColumn("value", "text", (c) => c.notNull())
      .addColumn("expiresAt", date, (c) => c.notNull())
      .addColumn("createdAt", date, (c) => c.notNull())
      .addColumn("updatedAt", date, (c) => c.notNull())
      .execute();

    await db.schema
      .createTable("apikey")
      .addColumn("id", "text", (c) => c.notNull().primaryKey())
      .addColumn("configId", "text", (c) => c.notNull())
      .addColumn("name", "text")
      .addColumn("start", "text")
      .addColumn("referenceId", "text", (c) => c.notNull())
      .addColumn("prefix", "text")
      .addColumn("key", "text", (c) => c.notNull())
      .addColumn("refillInterval", "integer")
      .addColumn("refillAmount", "integer")
      .addColumn("lastRefillAt", date)
      .addColumn("enabled", bool)
      .addColumn("rateLimitEnabled", bool)
      .addColumn("rateLimitTimeWindow", "integer")
      .addColumn("rateLimitMax", "integer")
      .addColumn("requestCount", "integer")
      .addColumn("remaining", "integer")
      .addColumn("lastRequest", date)
      .addColumn("expiresAt", date)
      .addColumn("createdAt", date, (c) => c.notNull())
      .addColumn("updatedAt", date, (c) => c.notNull())
      .addColumn("permissions", "text")
      .addColumn("metadata", "text")
      .execute();

    const indexes: [string, string, string][] = [
      ["session_userId_idx", "session", "userId"],
      ["account_userId_idx", "account", "userId"],
      ["verification_identifier_idx", "verification", "identifier"],
      ["apikey_configId_idx", "apikey", "configId"],
      ["apikey_referenceId_idx", "apikey", "referenceId"],
      ["apikey_key_idx", "apikey", "key"],
    ];
    for (const [name, table, column] of indexes) {
      await db.schema.createIndex(name).on(table).column(column).execute();
    }
  },

  async down(db: Kysely<any>) {
    for (const t of ["apikey", "verification", "account", "session", "user"]) {
      await db.schema.dropTable(t).execute();
    }
  },
};
