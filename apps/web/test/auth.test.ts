import { createHash } from "node:crypto";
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
    const anonymous = { get auth(): Auth { throw new Error("Unexpected auth initialization"); } };
    expect(await getUser(req({}), anonymous)).toBeNull();
    expect(await getUser(req({ cookie: cache }), anonymous)).toBeNull();
    expect(await getUser(req({ cookie }), { auth: createAuth(env, db) })).toMatchObject({ email: DEV_USER.email });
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

  it("dev sign-in → session cookie, and legacy API keys no longer authenticate", async () => {
    const res = await devSignIn(env, auth);
    expect(res.ok).toBe(true);
    const cookie = cookieHeader(res);
    expect(cookie).toContain("session_token");

    // Second call signs the existing dev user in rather than failing.
    expect((await devSignIn(env, auth)).ok).toBe(true);

    const user = await getUser(req({ cookie }), { auth });
    expect(user).toMatchObject({ email: DEV_USER.email, name: DEV_USER.name });

    // A full-account key issued before tokens were removed. Better Auth stored
    // the unpadded base64url SHA-256 of the key.
    const key = "mdl_" + "k".repeat(64);
    const digest = createHash("sha256").update(key).digest("base64url");
    const now = new Date().toISOString();
    await db.insertInto("apikey").values({
      id: "legacy", configId: "default", referenceId: user!.id, name: "agent", prefix: "mdl_", key: digest,
      enabled: name === "sqlite" ? 1 : true, rateLimitEnabled: name === "sqlite" ? 0 : false, requestCount: 0, createdAt: now, updatedAt: now,
    } as never).execute();
    for (const authorization of [`Bearer ${key}`, "Bearer mdl_agent_key", "Bearer nope", "Basic eDp5"]) {
      expect(await getUser(req({ authorization }), { auth })).toBeNull();
      // A token never falls back to the cookie.
      expect(await getUser(req({ cookie, authorization }), { auth })).toBeNull();
    }
    expect(await getUser(req({ "x-api-key": key }), { auth })).toBeNull();
    const created = await auth.handler(new Request(env.BETTER_AUTH_URL + "/api/auth/api-key/create", {
      method: "POST", headers: { cookie, origin: env.BETTER_AUTH_URL, "content-type": "application/json" }, body: "{}",
    }));
    expect(created.status).toBe(404);
    expect(await getUser(req({}), { auth })).toBeNull();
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
