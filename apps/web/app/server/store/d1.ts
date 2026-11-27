import {
  type CompiledQuery,
  type DatabaseConnection,
  type Dialect,
  type Driver,
  Kysely,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from "kysely";
import type { Database } from "./schema";

/**
 * Minimal Kysely dialect for Cloudflare D1. Written here instead of depending
 * on `kysely-d1` (unmaintained since early 2025, and ~40 lines anyway).
 * D1 has no interactive transactions, so `db.transaction()` throws; the Store
 * never uses it.
 */
export class D1Dialect implements Dialect {
  constructor(private readonly d1: D1Database) {}
  createAdapter() {
    return new SqliteAdapter();
  }
  createDriver(): Driver {
    return new D1Driver(this.d1);
  }
  createQueryCompiler() {
    return new SqliteQueryCompiler();
  }
  createIntrospector(db: Kysely<any>) {
    return new SqliteIntrospector(db);
  }
}

class D1Driver implements Driver {
  constructor(private readonly d1: D1Database) {}
  async init() {}
  async acquireConnection(): Promise<DatabaseConnection> {
    return new D1Connection(this.d1);
  }
  async beginTransaction(): Promise<void> {
    throw new Error("D1 does not support interactive transactions");
  }
  async commitTransaction(): Promise<void> {
    throw new Error("D1 does not support interactive transactions");
  }
  async rollbackTransaction(): Promise<void> {
    throw new Error("D1 does not support interactive transactions");
  }
  async releaseConnection() {}
  async destroy() {}
}

class D1Connection implements DatabaseConnection {
  constructor(private readonly d1: D1Database) {}

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const res = await this.d1
      .prepare(query.sql)
      .bind(...query.parameters)
      .all<R>();
    return {
      rows: res.results ?? [],
      numAffectedRows: BigInt(res.meta.changes ?? 0),
      insertId:
        res.meta.last_row_id == null ? undefined : BigInt(res.meta.last_row_id),
    };
  }

  async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error("D1 does not support streaming");
  }
}

export function createD1Db(d1: D1Database): Kysely<Database> {
  return new Kysely<Database>({ dialect: new D1Dialect(d1) });
}
