import { getMigrations } from "better-auth/db/migration";
import Sqlite from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Auth,
  createAuth,
  DEV_USER,
  devSignIn,
  getUser,
  isDevSignInEnabled,
} from "../app/server/auth";
import { migrateToLatest } from "../app/server/store/migrations";
import type { Database } from "../app/server/store/schema";
import { dialects } from "./dialects";

const env = { BETTER_AUTH_URL: "http://localhost:2700" };
const req = (headers: Record<string, string>) => new Request("http://localhost:2700/api/v1/x", { headers });

/** `Set-Cookie` response headers → a `Cookie` request header. */
const cookieHeader = (res: Response) =>
  res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

it("skips auth without a session token and verifies cached sessions without SQL on a fresh request", async () => {
  const queries: string[] = [];
  const db = new Kysely<Database>({
    dialect: new SqliteDialect({ database: new Sqlite(":memory:") }),
    log: event => { queries.push(event.query.sql); },
  });
  try {
    await migrateToLatest(db);
    const cookie = cookieHeader(await devSignIn(env, createAuth(env, db)));
    const cache = cookie.split("; ").find(part => part.includes("session_data="))!;
    expect(cache).toBeDefined();
    queries.length = 0;
    const anonymous = { db, get auth(): Auth { throw new Error("Unexpected auth initialization"); } };
    expect(await getUser(req({}), anonymous)).toBeNull();
    expect(await getUser(req({ cookie: cache }), anonymous)).toBeNull();
    expect(await getUser(req({ cookie }), { db, auth: createAuth(env, db) })).toMatchObject({ email: DEV_USER.email });
    expect(queries).toEqual([]);
  } finally {
    await db.destroy();
  }
});

describe.each(Object.keys(dialects) as (keyof typeof dialects)[])("auth on %s", (name) => {
  let db: Kysely<Database>;
  let auth: Auth;

  beforeAll(async () => {
    db = dialects[name]();
    await migrateToLatest(db);
    auth = createAuth(env, db);
  });
  afterAll(() => db.destroy());

  it("hand-written migration matches Better Auth's expected schema", async () => {
    const plan = await getMigrations(auth.options);
    expect(plan.toBeCreated.map((t) => t.table)).toEqual([]);
    expect(plan.toBeAdded.map((t) => t.table)).toEqual([]);
    expect(plan.toBeAddedIndexes.map((i) => i.name)).toEqual([]);
    expect(plan.schemaProblems).toEqual([]);
  });

  it("dev sign-in → session cookie → API key → Bearer", async () => {
    const res = await devSignIn(env, auth);
    expect(res.ok).toBe(true);
    const cookie = cookieHeader(res);
    expect(cookie).toContain("session_token");

    // Second call signs the existing dev user in rather than failing.
    expect((await devSignIn(env, auth)).ok).toBe(true);

    const viaCookie = await getUser(req({ cookie }), { db, auth });
    expect(viaCookie).toMatchObject({ email: DEV_USER.email, name: DEV_USER.name });

    const created = await auth.api.createApiKey({ body: { userId: viaCookie!.id, name: "agent" } });
    expect(created.key).toMatch(/^mdl_/);

    // Repeated use must not hit the plugin's default 10/day rate limit.
    for (let i = 0; i < 12; i++) {
      expect(await getUser(req({ authorization: `Bearer ${created.key}` }), { db, auth })).toEqual({
        id: viaCookie!.id,
        email: DEV_USER.email,
        name: DEV_USER.name,
      });
    }

    expect(await getUser(req({ authorization: "Bearer mdl_not-a-real-key" }), { db, auth })).toBeNull();
    // A bad key never falls back to the cookie.
    expect(await getUser(req({ cookie, authorization: "Bearer nope" }), { db, auth })).toBeNull();
    expect(await getUser(req({}), { db, auth })).toBeNull();
  });
});

describe("dev sign-in guard", () => {
  it("is only enabled for a localhost baseURL without Google creds", () => {
    expect(isDevSignInEnabled({ BETTER_AUTH_URL: "http://localhost:2700" })).toBe(true);
    expect(isDevSignInEnabled({ BETTER_AUTH_URL: "http://127.0.0.1:8787" })).toBe(true);
    expect(isDevSignInEnabled({ BETTER_AUTH_URL: "https://models.app" })).toBe(false);
    expect(isDevSignInEnabled({ BETTER_AUTH_URL: "https://localhost.models.app" })).toBe(false);
    expect(
      isDevSignInEnabled({ BETTER_AUTH_URL: "http://localhost:2700", GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }),
    ).toBe(false);
  });

  it("requires a real secret and disables email sign-up off localhost", async () => {
    const db = dialects.sqlite();
    await migrateToLatest(db);
    expect(() => createAuth({ BETTER_AUTH_URL: "https://models.app" }, db)).toThrow(/BETTER_AUTH_SECRET/);
    const prodEnv = { BETTER_AUTH_URL: "https://models.app", BETTER_AUTH_SECRET: "s".repeat(48) };
    const auth = createAuth(prodEnv, db);
    await expect(devSignIn(prodEnv, auth)).rejects.toThrow(/disabled/);
    await expect(auth.api.signUpEmail({ body: { ...DEV_USER } })).rejects.toThrow();
    await db.destroy();
  });
});
