import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { inject } from "vitest";
import Sqlite from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import type { Database } from "../app/server/store/schema";

/** Fresh, empty in-memory databases for each dialect the Store must support. */
export const dialects = {
  sqlite: () => new Kysely<Database>({ dialect: new SqliteDialect({ database: new Sqlite(":memory:") }) }),
  postgres: () => new Kysely<Database>({ dialect: new PGliteDialect(new PGlite({ loadDataDir: new Blob([readFileSync(inject("postgresSnapshot"))]) })) }),
} as const;

export type DialectName = keyof typeof dialects;
