// The D1 migration files in `apps/web/migrations/` are file snapshots of the
// Kysely migrations compiled for SQLite. `pnpm db:generate` (vitest -u)
// rewrites them; plain `pnpm test` fails if they drift from the TS source.
import Sqlite from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { describe, expect, it } from "vitest";
import { migrations } from "../app/server/store/migrations";

describe("D1 migration SQL", () => {
  it.each(Object.keys(migrations))("migrations/%s.sql is up to date", async (name) => {
    const statements: string[] = [];
    let capture = false;
    const db = new Kysely<any>({
      dialect: new SqliteDialect({ database: new Sqlite(":memory:") }),
      log: (event) => {
        if (!capture || event.level !== "query") return;
        expect(event.query.parameters).toEqual([]);
        statements.push(`${event.query.sql};`);
      },
    });
    // Apply earlier migrations silently so this one runs against real state.
    for (const [prev, m] of Object.entries(migrations)) {
      capture = prev === name;
      await m.up(db);
      if (capture) break;
    }
    await db.destroy();
    const header = `-- Generated from app/server/store/migrations/${name}.ts by \`pnpm db:generate\`. Do not edit.\n`;
    await expect(header + statements.join("\n") + "\n").toMatchFileSnapshot(`../migrations/${name}.sql`);
  });
});
