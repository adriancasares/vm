import { advance, publicationById, readSnapshot } from "../app/server/publications";
import { markdownViewer } from "../app/server/markdown-viewer";
import { createHash } from "node:crypto";
import { canUseModelMarket, enabledMarkets, marketQuotes, modelQuote } from "../app/server/api/quotes";
import { readInput } from "../app/server/api/datasets";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { artifactFrameUrl } from "../app/lib/urls";
import type { ArtifactMeta, Revision } from "@models/protocol";
import { getPublicPreview, getThumbnail } from "../app/server/api/artifacts";
import { compiledKey, publishedModule } from "../app/server/compiled";
import { devSignIn } from "../app/server/api/dev";
import { pathProblem, validateFiles } from "../app/server/api/validate";
import type { ErrorBody } from "../app/server/http";
import { type BlobBucket, createServices, type Services } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import type { Database } from "../app/server/store/schema";
import { dialects } from "./dialects";

const ORIGIN = "http://localhost:2700";
const env = { BETTER_AUTH_URL: ORIGIN, USERCONTENT_ORIGIN: "http://localhost:8788" };

/** In-memory stand-in for the R2 binding. */
class FakeBucket implements BlobBucket {
  objects = new Map<string, { value: string | ArrayBuffer; contentType?: string }>();
  async get(key: string) {
    const value = this.objects.get(key)?.value;
    if (value === undefined) return null;
    return { arrayBuffer: async () => typeof value === "string" ? new TextEncoder().encode(value).buffer : value };
  }
  async delete(key: string) { this.objects.delete(key); }
  async head(key: string) {
    return this.objects.has(key) ? { key } : null;
  }
  async put(key: string, value: string | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
    this.objects.set(key, { value, contentType: options?.httpMetadata?.contentType });
    return { key };
  }
}

const cookieHeader = (res: Response) =>
  res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

function req(method: string, path: string, opts: { headers?: Record<string, string>; body?: unknown } = {}) {
  const headers = new Headers(opts.headers);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

describe.each(Object.keys(dialects) as (keyof typeof dialects)[])("/api/v1 on %s", (name) => {
  let db: Kysely<Database>;
  let s: Services;
  let bucket: FakeBucket;
  let cookie: string;
  let devUserId: string;

  beforeAll(async () => {
    db = dialects[name]();
    await migrateToLatest(db);
    bucket = new FakeBucket();
    s = createServices(env, db, bucket);

    const signIn = await devSignIn(req("POST", "/api/dev/sign-in", { body: {} }), s);
    expect(signIn.status).toBe(200);
    cookie = cookieHeader(signIn);
    devUserId = ((await signIn.json()) as { user: { id: string } }).user.id;
  });
  afterAll(() => db.destroy());

  it("loads only the current public compiled revision and rechecks visibility", async () => {
    const a = await s.store.createArtifact({ ownerId: devUserId, title: "Viewer", entry: "model.tsx", runtime: "v0" });
    const files = (label: string) => ({ "model.tsx": "export default () => <p>" + label + "</p>" });
    const first = await s.store.saveRevision(a.id, devUserId, files("First"));
    const next = await s.store.saveRevision(a.id, devUserId, files("Next"));
    const get = (hash: string) => getPublicPreview(s, a.id, hash);
    expect((await get(first.hash)).status).toBe(404);
    await s.store.publish(a.id, first.hash, { visibility: "public" });
    expect((await get(next.hash)).status).toBe(404);
    const current = await get(first.hash);
    expect(current.headers.get("cache-control")).toContain("no-store");
    expect(await current.json()).toMatchObject({ ok: true, draft: { entry: "model.js" } });
    await s.store.publish(a.id, next.hash);
    expect((await get(first.hash)).status).toBe(404);
    expect((await get(next.hash)).status).toBe(200);
    for (const visibility of ["unlisted", "private"] as const) {
      await s.store.publish(a.id, next.hash, { visibility });
      expect((await get(next.hash)).status).toBe(404);
    }
  });

  it("describes public releases without retrieving code", async () => {
    const a = await s.store.createArtifact({ ownerId: devUserId, title: "Map", entry: "model.tsx", runtime: "v0",
      description: "Demo\n# Heading <script>" });
    const path = "/m/map-" + a.id;
    const read = (url = path) => markdownViewer(req("GET", url, { headers: { cookie } }), s, a.id);
    const revision = await s.store.saveRevision(a.id, devUserId, { "model.tsx": "large source" });
    const denied = await read("/m/" + a.id);
    expect(denied.status).toBe(404);
    expect(denied.headers.has("location")).toBe(false);
    await s.store.publish(a.id, revision.hash, { visibility: "unlisted" });
    expect((await read()).status).toBe(404);
    await s.store.publish(a.id, revision.hash, { visibility: "public" });
    await s.store.saveRevision(a.id, devUserId, { "model.tsx": "private draft" });
    const redirect = await read("/m/old-" + a.id + "?format=markdown");
    expect(redirect.headers.get("location")).toBe(path + "?format=markdown");
    const source = vi.spyOn(s.store, "getRevisionFiles");
    const response = await read();
    const text = await response.text();
    expect(source).not.toHaveBeenCalled();
    source.mockRestore();
    expect(text).toContain("](" + ORIGIN + path + ")");
    expect(text).not.toMatch(/mcp|token/i);
    expect(text).toContain("Demo \\# Heading \\<script\\>");
    expect(text).not.toMatch(/large source|private draft|<script>/);
  });

  it("restricts both Polymarket transports and event lookup to a verified production owner", async () => {
    const hosted = { ...env, BETTER_AUTH_URL: "https://models.example", MODEL_MARKET_PROVIDER: "polymarket",
      MARKET_DATA_PROVIDERS: "polymarket", POLYMARKET_OWNER_EMAIL: "Owner@example.org" };
    const owner = { id: "1", email: "owner@example.org", name: "Owner", emailVerified: true };
    expect(canUseModelMarket(hosted, owner)).toBe(true);
    expect(enabledMarkets(hosted, owner)).toEqual(["polymarket"]);
    expect(canUseModelMarket({ ...hosted, POLYMARKET_OWNER_EMAIL: undefined }, owner)).toBe(false);
    for (const user of [{ ...owner, emailVerified: false }, { ...owner, email: "other@example.org" }]) {
      expect(canUseModelMarket(hosted, user)).toBe(false);
      expect(enabledMarkets(hosted, user)).toEqual([]);
    }
    const transport = vi.fn<typeof fetch>();
    for (const call of [modelQuote, marketQuotes]) {
      const response = await call(req("POST", "/api/v1/markets", {
        body: { polymarket: "14" }, headers: { cookie, origin: hosted.BETTER_AUTH_URL },
      }), { ...s, env: hosted }, transport);
      expect(response.status).toBe(403);
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it("checks model feed permission separately on every cookie-authenticated read", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({
      asset_id: "14", asks: [{ price: "0.55", size: "10" }], bids: [{ price: "0.45", size: "10" }],
    }));
    const read = (headers: Record<string, string> = { cookie, origin: ORIGIN }, provider = "polymarket", body: unknown = { polymarket: "14" }) =>
      modelQuote(req("POST", "/api/v1/markets/input", { body, headers }), {
        ...s, env: { ...env, MARKET_DATA_PROVIDERS: "polymarket", MODEL_MARKET_PROVIDER: provider },
      }, transport);
    expect((await read({})).status).toBe(401);
    expect((await read({ cookie, origin: "null" })).status).toBe(403);
    expect((await read(undefined, "")).status).toBe(403);
    expect((await read(undefined, "kalshi", { kalshi: "TEST" })).status).toBe(403);
    expect((await read(undefined, "polymarket", { polymarket: "https://example.org" })).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
    const res = await read();
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toMatchObject([{ id: "14", bid: 0.45, ask: 0.55, unavailable: false }]);
    expect((await read({})).status).toBe(401);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("restricts quotes to signed-in viewers and enabled sources before requesting any data", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ asset_id: "14", asks: [], bids: [] }));
    const quotes = (body: unknown, headers: Record<string,string> = { cookie, origin: ORIGIN }, allow = "polymarket") =>
      marketQuotes(req("POST", "/api/v1/markets", { body, headers }), {
        ...s, env: { ...env, MARKET_DATA_PROVIDERS: allow },
      }, fetcher);
    const body = { polymarket: "14" };
    expect((await quotes(body, {})).status).toBe(401);
    expect((await quotes(body, { cookie, origin: "null" })).status).toBe(403);
    expect((await quotes(body, undefined, "")).status).toBe(403);
    expect((await quotes({ ...body, kalshi: "EXAMPLE" })).status).toBe(403);
    expect((await quotes({ polymarket: "https://example.test" })).status).toBe(400);
    expect((await quotes({ url: "https://example.test" })).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    const response = await quotes(body);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toMatchObject([{ provider: "polymarket", id: "14", unavailable: false, bid: null, ask: null }]);
    fetcher.mockRejectedValueOnce(new Error("provider not available"));
    const error = await quotes(body);
    expect(await error.json()).toMatchObject([{ provider: "polymarket", unavailable: true }]);
  });

  it("reads public files without a session and keeps private ones hidden", async () => {
    const seed = (id: string, status: "pending" | "private" | "public") => Promise.all([
      db.insertInto("dataset").values({ id, owner_id: devUserId, name: "places.csv", bytes: 3, rows: 1, columns: 1, status, created_at: Date.now() }).execute(),
      bucket.put("datasets/" + id, "a\n1"),
    ]);
    await seed("open", "public");
    await seed("closed", "private");
    await seed("partial", "pending");
    const read = (id: string, headers = {}) => readInput(req("GET", "/x", { headers }), s, id);
    const res = await read("open");
    expect(await res.text()).toBe("a\n1");
    expect(res.headers.get("X-Table-Format")).toBe("csv");
    for (const id of ["closed", "partial", "missing"]) expect((await read(id, { cookie })).status).toBe(404);
  });

  it("spends each table ticket once and expires it", async () => {
    const key = "releases/example/rows.arrow";
    await bucket.put(key, "rows");
    const read = (body: string) => readInput(new Request(ORIGIN, { method: "POST", body }), s, "selected");
    const ticket = await s.store.datasets.issueOutput(devUserId, key);
    expect(await (await read(ticket)).text()).toBe("rows");
    expect((await read(ticket)).status).toBe(404);
    const late = await s.store.datasets.issueOutput(devUserId, key);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    try { expect(await s.store.datasets.consumeInput(late)).toBeUndefined(); }
    finally { clock.mockRestore(); }
  });

  it("dev sign-in redirects form posts with cookies, and is 404 when disabled", async () => {
    const form = new Request(`${ORIGIN}/api/dev/sign-in`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "userId=casey",
    });
    const res = await devSignIn(form, s);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(cookieHeader(res)).toContain("session_token");

    const prod = createServices(
      { ...env, BETTER_AUTH_URL: "https://models.app", BETTER_AUTH_SECRET: "s".repeat(48) },
      db,
      bucket,
    );
    expect((await devSignIn(req("POST", "/x", { body: {} }), prod)).status).toBe(404);
  });
});

describe("validation helpers", () => {
  it("rejects unsafe paths", () => {
    for (const bad of ["../x", "a/../b", "/abs", "a\\b", "", "a//b", "./a", "a/", "sp ace.ts", "a?b"]) {
      expect(pathProblem(bad), bad).not.toBeNull();
    }
    for (const ok of ["model.tsx", "lib/util.ts", "data/2024-results.csv", "@scope/x.js"]) {
      expect(pathProblem(ok), ok).toBeNull();
    }
  });

  it("caps file count and total size", () => {
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`f${i}.ts`, ""]));
    expect(() => validateFiles({ ...many, "model.tsx": "" }, "model.tsx")).toThrow(/at most 50/);
    const big = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`f${i}.ts`, "x".repeat(250 * 1024)]));
    expect(() => validateFiles({ ...big, "model.tsx": "" }, "model.tsx")).toThrow(/total/);
  });
});

describe("usercontent URLs", () => {
  it("puts host params in the fragment", () => {
    expect(artifactFrameUrl("http://localhost:8788/", "abc", "h1", "swing=3&x=a b")).toBe(
      "http://localhost:8788/a/abc/@h1/#swing=3&x=a+b",
    );
    expect(artifactFrameUrl("http://localhost:8788", "abc", "h1")).toBe("http://localhost:8788/a/abc/@h1/");
  });
});
