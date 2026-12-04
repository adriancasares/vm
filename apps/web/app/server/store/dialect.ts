import { type Kysely, sql } from "kysely";

export type SqlFamily = "sqlite" | "postgres";

/**
 * Which SQL family a Kysely instance talks to, using only public API: Postgres
 * compiles parameters as `$1`, SQLite as `?`. Only Better Auth needs this (its
 * column encodings differ per dialect); our own tables never branch on it.
 */
export function sqlFamily(db: Kysely<any>): SqlFamily {
  return sql`${1}`.compile(db).sql === "$1" ? "postgres" : "sqlite";
}
