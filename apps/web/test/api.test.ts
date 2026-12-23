import { advance, artifactBinding, publicationById, readSnapshot } from "../app/server/publications";
import { notebooks } from "../app/server/store/notebooks";
import { markdownViewer } from "../app/server/agent-viewer";
import { reviewDecision } from "../app/server/api/review";
import { editApi } from "../app/server/api/edit";
import { chatApi } from "../app/server/api/chat";
import { createHash } from "node:crypto";
import { consent, discovery, exchange } from "../app/server/api/oauth";
import { canUseModelMarket, enabledMarkets, marketQuotes, modelQuote } from "../app/server/api/quotes";
import { changeDataset, downloadDataset, issueInput, readInput, uploadDataset } from "../app/server/api/datasets";
import { fileLimit, storageLimit } from "../app/lib/datasets";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { artifactFrameUrl } from "../app/lib/urls";
import type { ArtifactMeta, Revision } from "@models/protocol";
import { createArtifact, getArtifact, getPublicPreview, getThumbnail, publishArtifact, putFiles, r2Key } from "../app/server/api/artifacts";
import { compiledKey, publishedModule } from "../app/server/compiled";
import { devSignIn } from "../app/server/api/dev";
import { modelApi } from "../app/server/api/model";
import { connectAccount, connectedProviders, refreshAccount } from "../app/server/api/connections";
import { mcp } from "../app/server/api/mcp";
import { createApiKey, listKeys, revokeKey } from "../app/server/api/keys";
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
  let bearer: { authorization: string };
  let otherBearer: { authorization: string };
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

    // Existing unscoped keys still work. New keys require an explicit grant.
    const { key } = await s.auth.api.createApiKey({ body: { userId: devUserId } });
    expect(key).toMatch(/^mdl_/);
    bearer = { authorization: `Bearer ${key}` };

    // A second user, for ownership checks.
    const other = await s.auth.api.signUpEmail({
      body: { email: "other@localhost.test", password: "other-password-123", name: "Other" },
    });
    const otherKey = await s.auth.api.createApiKey({ body: { userId: other.user.id } });
    otherBearer = { authorization: `Bearer ${otherKey.key}` };
  });
  afterAll(() => db.destroy());

  const upload = (name: string, body: string | Uint8Array<ArrayBuffer>, headers: Record<string, string>) =>
    uploadDataset(new Request(ORIGIN + "/api/v1/datasets?name=" + name, { method: "POST", headers, body }), s);

  const mint = (body: object) => createApiKey(req("POST", "/api/v1/keys", { headers: { cookie }, body }), s);
  const token = async (body: object) => {
    const res = await mint(body);
    expect(res.status).toBe(201);
    const { key, id, expiresAt } = await res.json() as { key: string; id: string; expiresAt: number };
    expect(expiresAt).toBeGreaterThan(Date.now());
    return { headers: { authorization: "Bearer " + key }, id, key };
  };

  it("limits chat access to the selected duration across both exchange steps", async () => {
    const model = await s.store.createArtifact({ ownerId: devUserId, title: "Chat", runtime: "v0", entry: "model.tsx" });
    const open = (minutes?: unknown) => chatApi(req("POST", "/api/v1/chat", {
      headers: { cookie }, body: { artifactId: model.id, source: "", minutes },
    }), s);
    for (const invalid of [0, -1, 1.5, 61, "5", null, [15]]) {
      expect((await open(invalid)).status).toBe(400);
    }
    for (const minutes of [undefined, 5, 15, 30, 60]) {
      const before = Date.now();
      const res = await open(minutes);
      expect(res.status).toBe(201);
      const { code, expires } = await res.json() as { code: string; expires: number };
      const ttl = (minutes ?? 15) * 60_000;
      expect(expires - before).toBeGreaterThanOrEqual(ttl);
      expect(expires - Date.now()).toBeLessThanOrEqual(ttl);
      const clock = vi.spyOn(Date, "now").mockReturnValue(expires - 1);
      try {
        const redeemed = await chatApi(req("POST", "/api/v1/chat", { headers: { "X-Reply-Code": code } }), s);
        const exchange = await redeemed.json() as { replyToken: string; expires: number };
        expect(exchange.expires).toBe(expires);
        clock.mockReturnValue(expires);
        const late = await chatApi(req("PUT", "/api/v1/chat", {
          headers: { "X-Reply-Token": exchange.replyToken }, body: "late",
        }), s);
        expect(late.status).toBe(404);
      } finally { clock.mockRestore(); }
    }
  });

  it("exchanges one chat code for one snapshot and a single write-only proposal", async () => {
    const input = { ownerId: devUserId, title: "Chat", runtime: "v0", entry: "model.tsx" };
    const mine = await s.store.createArtifact(input);
    const theirs = await s.store.createArtifact({ ...input, ownerId: "someone" });
    const path = "/api/v1/chat";
    const open = (artifactId = mine.id, headers: Record<string, string> = { cookie }, source = "unsaved") =>
      chatApi(req("POST", path, { headers, body: { artifactId, source } }), s);
    expect((await open(theirs.id)).status).toBe(404);
    expect((await open(mine.id, bearer)).status).toBe(403);
    expect((await open(mine.id, { cookie, origin: "null" })).status).toBe(403);
    expect((await open(mine.id, { cookie }, "é".repeat(128 * 1024 + 1))).status).toBe(413);
    const start = async (source?: string) => {
      const res = await open(mine.id, { cookie }, source);
      expect(res.status).toBe(201);
      return await res.json() as { id: string; code: string; expires: number };
    };
    const redeem = (code: string) => chatApi(req("POST", path, { headers: { "X-Reply-Code": code } }), s);
    const send = (token: string, body: string) => chatApi(new Request(ORIGIN + path, {
      method: "PUT", headers: { "X-Reply-Token": token }, body,
    }), s);
    const check = (id: string, method = "GET", headers: Record<string, string> = { cookie }) =>
      chatApi(req(method, path, { headers: { ...headers, "X-Reply-Id": id } }), s);
    const row = () => db.selectFrom("chat_reply").selectAll().where("artifact_id", "=", mine.id).executeTakeFirstOrThrow();

    const stale = await start();
    const { id, code } = await start();
    expect(JSON.stringify(await row())).not.toContain(code);
    expect((await redeem(stale.code)).status).toBe(404);
    await check(stale.id, "DELETE");
    expect((await check(id, "GET", {})).status).toBe(401);
    expect((await check(id, "GET", bearer)).status).toBe(403);
    const other = await devSignIn(req("POST", "/api/dev/sign-in", { body: { userId: "other-chat" } }), s);
    const stranger = { cookie: cookieHeader(other) };
    expect((await check(id, "GET", stranger)).status).toBe(404);
    await check(id, "DELETE", stranger);
    expect(await (await check(id)).json()).toEqual({ source: null, redeemed: false, tools: [] });
    expect((await redeem(id)).status).toBe(404);
    expect((await chatApi(req("PUT", path, { headers: { "X-Reply-Code": code }, body: "old" }), s)).status).toBe(404);
    const attempts = await Promise.all([redeem(code), redeem(code)]);
    expect(attempts.map(r => r.status).sort()).toEqual([200, 404]);
    const success = attempts.find(r => r.ok)!;
    expect(success.headers.get("cache-control")).toContain("no-store");
    expect(await attempts.find(r => !r.ok)!.text()).not.toContain("unsaved");
    const exchange = await success.json() as { replyToken: string };
    const tools = [{
      name: "submit_suggestion", method: "PUT", path, tokenHeader: "X-Reply-Token",
      title: expect.any(String), description: expect.any(String), maxBytes: 256 * 1024,
      contentType: "text/plain; charset=utf-8",
    }];
    expect(exchange).toEqual({
      entry: input.entry, source: "unsaved", replyToken: expect.any(String), expires: expect.any(Number),
      instructions: expect.stringContaining("submit_suggestion"), tools,
    });
    const token = exchange.replyToken;
    expect(await row()).toMatchObject({ snapshot: null, digest: expect.not.stringMatching(token) });
    expect(await (await check(id)).json()).toEqual({ source: null, redeemed: true, tools });
    expect((await check(code)).status).toBe(404);
    expect((await redeem(token)).status).toBe(404);
    expect((await send(code, "old")).status).toBe(404);
    expect((await send(token, " ")).status).toBe(400);
    expect((await send(token, "x".repeat(256 * 1024 + 1))).status).toBe(413);
    const responses = await Promise.all(["first", "second"].map(source => send(token, source)));
    expect(responses.map(r => r.status).sort()).toEqual([200, 404]);
    expect(await responses.find(r => r.ok)!.json()).toEqual({ sent: true });
    expect((await row()).digest).toBeNull();
    const read = await check(id);
    expect(read.headers.get("cache-control")).toContain("no-store");
    expect(await read.json()).toEqual({ source: responses[0].ok ? "first" : "second", redeemed: true, tools: [] });
    expect(await s.store.listRevisions(mine.id)).toEqual([]);
    expect((await check(id, "DELETE")).status).toBe(204);
    expect((await check(id)).status).toBe(404);

    const blank = await start("");
    const loaded = await (await redeem(blank.code)).json() as { source: string; replyToken: string };
    expect(loaded.source).toBe("");
    await check(blank.id, "DELETE");
    expect((await send(loaded.replyToken, "closed")).status).toBe(404);
    const unused = await start();
    const after = vi.spyOn(Date, "now").mockReturnValue(unused.expires);
    try { expect((await redeem(unused.code)).status).toBe(404); }
    finally { after.mockRestore(); }
  });

  it("issues only explicit owner grants and isolates them from account routes", async () => {
    const existing = { ownerId: devUserId, title: "Private", runtime: "v0", entry: "model.tsx" };
    const mine = await s.store.createArtifact(existing);
    const other = await s.store.createArtifact({ ...existing, ownerId: "another", visibility: "public" });
    for (const body of [{}, { scope: "edit" }, { scope: "all" }, { scope: "create", artifactId: mine.id }]) {
      expect((await mint(body)).status).toBe(400);
    }
    expect((await mint({ scope: "edit", artifactId: other.id })).status).toBe(404);
    const direct = await s.auth.handler(req("POST", "/api/auth/api-key/create", {
      headers: { cookie, origin: ORIGIN }, body: { name: "unscoped" },
    }));
    expect(direct.ok).toBe(false);
    const read = await token({ scope: "read", artifactId: mine.id });
    const headers = { ...read.headers, cookie };
    expect((await modelApi(req("GET", "/", { headers: { cookie } }), s)).status).toBe(401);
    expect((await modelApi(req("GET", "/", { headers: bearer }), s)).status).toBe(401);
    expect((await modelApi(req("PATCH", "/", { headers, body: {} }), s)).status).toBe(403);
    expect((await modelApi(req("POST", "/", { headers, body: {} }), s)).status).toBe(403);
    expect((await getArtifact(req("GET", "/", { headers }), s, mine.id)).status).toBe(404);
    expect((await createArtifact(req("POST", "/", { headers }), s)).status).toBe(401);
    expect((await putFiles(req("PUT", "/", { headers }), s, mine.id)).status).toBe(401);
    expect((await publishArtifact(req("POST", "/", { headers }), s, mine.id)).status).toBe(401);
    expect((await upload("s.csv", "x\n1", headers)).status).toBe(401);
    expect((await createApiKey(req("POST", "/", { headers }), s)).status).toBe(401);
    const keys = await listKeys(req("GET", "/", { headers: { cookie } }), s);
    expect(keys).toContainEqual(expect.objectContaining({ id: read.id, artifactId: mine.id, scope: "read" }));
    expect(JSON.stringify(keys)).not.toContain(read.key);
    const remove = (auth: Record<string, string>) => revokeKey(req("DELETE", "/", { headers: auth, body: { id: read.id } }), s);
    expect((await remove(headers)).status).toBe(401);
    expect((await remove({ cookie, origin: "null" })).status).toBe(403);
    expect((await remove({ cookie })).status).toBe(204);
    expect((await modelApi(req("GET", "/", { headers }), s)).status).toBe(401);
  });

  it("creates one private model, preserves supporting files and rejects stale or redirected edits", async () => {
    const { headers } = await token({ scope: "create" });
    const call = (method: string, body?: object) => modelApi(req(method, "/", { headers, body }), s);
    const files = { "model.tsx": "original", "helper.ts": "kept" };
    expect(await (await call("GET")).json()).toMatchObject({ created: false });
    expect((await call("POST", { title: "One", files, visibility: "public" })).status).toBe(400);
    const created = await call("POST", { title: "One", files });
    expect(created.status).toBe(201);
    const { id, draftHash } = await created.json() as { id: string; draftHash: string };
    expect((await call("POST", { title: "Two", files })).status).toBe(409);
    await s.store.publish(id, draftHash);
    const edit = await token({ scope: "edit", artifactId: id });
    const changes = { baseHash: draftHash, files: { "model.tsx": "new" } };
    expect((await call("PATCH", { files })).status).toBe(400);
    expect((await call("PATCH", { ...changes, id: "another" })).status).toBe(400);
    expect((await modelApi(req("PATCH", "/", { headers: edit.headers, body: changes }), s)).status).toBe(200);
    expect((await call("PATCH", changes)).status).toBe(409);
    expect(await (await call("GET")).json()).toMatchObject({
      id, files: { ...files, ...changes.files }, publishedHash: draftHash,
    });
    expect(await s.store.getArtifact(id)).toMatchObject({ ownerId: devUserId, visibility: "private" });
  });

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

  it("describes public releases without retrieving code or issuing a credential", async () => {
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
    expect(text).toContain("POST " + ORIGIN + "/api/v1/models/" + a.id + "/edit");
    expect(text).toContain("Demo \\# Heading \\<script\\>");
    expect(text).not.toMatch(/large source|private draft|mdl_edit_|<script>/);
    expect(await db.selectFrom("edit_session").select("id").where("artifact_id", "=", a.id).execute()).toEqual([]);
  });

  it("forks only public releases and keeps edit credentials separate from preview, account and dataset access", async () => {
    const files = (label: string) => ({ "model.tsx": "export default () => <p>" + label + "</p>" });
    const a = await s.store.createArtifact({ ownerId: devUserId, title: "Forecast", entry: "model.tsx", runtime: "v0" });
    const published = await s.store.saveRevision(a.id, devUserId, files("public"));
    const draft = await s.store.saveRevision(a.id, devUserId, files("secret"));
    const start = (headers = {}, method = "POST") => editApi(req(method, "/", { headers }), s, a.id);
    expect((await start()).status).toBe(404);
    await s.store.publish(a.id, published.hash, { visibility: "unlisted" });
    expect((await start()).status).toBe(404);
    await s.store.publish(a.id, published.hash, { visibility: "public" });
    expect((await start({}, "GET")).status).toBe(405);
    expect((await start({ cookie, origin: "null" })).status).toBe(403);
    expect((await start({ cookie, authorization: "Bearer invalid" })).status).toBe(401);
    const read = await token({ scope: "read", artifactId: a.id });
    for (const headers of [otherBearer, { ...read.headers, cookie }]) {
      expect(await (await start(headers)).json()).toMatchObject({ mode: "fork" });
    }
    const response = await start();
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const { modelId, previewUrl, editToken, mode, expiresAt, operations, instructions } = await response.json();
    expect(operations).toEqual({
      read: { method: "GET", url: "/api/v1/model" },
      validate: { method: "POST", url: "/api/v1/model/validate" },
      save: { method: "PATCH", url: "/api/v1/model" },
    });
    expect(instructions).toContain("Authorization: Bearer");
    expect(mode).toBe("fork");
    expect(previewUrl).toBe(ORIGIN + "/review/" + modelId);
    expect(previewUrl).not.toContain(editToken);
    expect(expiresAt - Date.now()).toBeGreaterThan(3590000);
    const headers = { authorization: "Bearer " + editToken, cookie };
    const call = (method: string, body?: object, path = "/") => modelApi(req(method, path, { headers, body }), s);
    expect(await (await call("GET")).json()).toMatchObject({ files: files("public"), draftHash: published.hash });
    expect((await call("GET", undefined, "/?revision=" + draft.hash)).status).toBe(404);
    expect((await call("POST", { files: files("create") })).status).toBe(403);
    expect((await start(headers)).status).toBe(401);
    expect((await upload("demo.csv", "a\n1", headers)).status).toBe(401);
    expect((await publishArtifact(req("POST", "/", { headers }), s, a.id)).status).toBe(401);
    const change = { baseHash: published.hash, files: files("edit") };
    const invalid = { ...change, files: { "model.tsx": "export default <" } };
    expect(await (await modelApi(req("POST", "/", { headers, body: invalid }), s, true)).json())
      .toMatchObject({ ok: false, diagnostics: [{ file: "model.tsx" }] });
    expect((await call("PATCH", change)).status).toBe(200);
    expect((await call("PATCH", change)).status).toBe(409);
    expect(await (await call("GET")).json()).toMatchObject({ files: files("edit") });
    expect(await (await call("GET", undefined, "/?revision=" + published.hash)).json()).toMatchObject({ files: files("public") });
    expect(await s.store.getArtifact(a.id)).toMatchObject({ draftHash: draft.hash, publishedHash: published.hash });
    await s.store.publish(a.id, published.hash, { visibility: "private" });
    expect((await call("GET")).status).toBe(404);
  });

  it("issues direct credentials for the owner and honors scope, revocation and expiry", async () => {
    const a = await s.store.createArtifact({ ownerId: devUserId, title: "Direct", entry: "model.tsx", runtime: "v0" });
    const start = (headers: Record<string, string>) => editApi(req("POST", "/", { headers }), s, a.id);
    expect((await start((await token({ scope: "read", artifactId: a.id })).headers)).status).toBe(404);
    expect((await start((await token({ scope: "create" })).headers)).status).toBe(404);
    for (const headers of [{ cookie }, bearer]) {
      expect(await (await start(headers)).json()).toMatchObject({ mode: "direct", previewUrl: ORIGIN + "/edit/" + a.id });
    }
    const grant = await token({ scope: "edit", artifactId: a.id });
    const { editToken, modelId, mode } = await (await start(grant.headers)).json();
    expect([modelId, mode]).toEqual([a.id, "direct"]);
    const headers = { authorization: "Bearer " + editToken };
    const body = { baseHash: null, files: { "model.tsx": "export default () => null" } };
    const saved = await modelApi(req("PATCH", "/", { headers, body }), s);
    expect(saved.status).toBe(200);
    const { draftHash } = await saved.json();
    expect(await s.store.getArtifact(a.id)).toMatchObject({ draftHash, publishedHash: null });
    expect((await revokeKey(req("DELETE", "/", { headers: { cookie }, body: { id: grant.id } }), s)).status).toBe(204);
    expect((await modelApi(req("GET", "/", { headers }), s)).status).toBe(401);
    const next = await (await start({ cookie })).json();
    await db.updateTable("edit_session").set({ expires: 1 }).where("artifact_id", "=", a.id).execute();
    expect((await modelApi(req("GET", "/", { headers: { authorization: "Bearer " + next.editToken } }), s)).status).toBe(401);
    expect((await s.store.getArtifact(a.id))?.draftHash).toBe(draftHash);
  });

  it("requires a signed-in owner and matching source and destination revisions to apply or discard", async () => {
    const a = await s.store.createArtifact({ ownerId: devUserId, title: "Review", entry: "model.tsx", runtime: "v0" });
    const published = await s.store.saveRevision(a.id, devUserId, { "model.tsx": "original" });
    await s.store.publish(a.id, published.hash, { visibility: "public" });
    const { modelId, editToken } = await (await editApi(req("POST", "/", {}), s, a.id)).json();
    const decide = (intent: string, hash: string, headers: Record<string, string> = { cookie }) =>
      reviewDecision(new Request(ORIGIN + "/review/" + modelId, {
        method: "POST", headers, body: new URLSearchParams({ intent, hash }),
      }), s, modelId);
    await expect(decide("copy", published.hash, {})).rejects.toMatchObject({ status: 401 });
    await expect(decide("apply", published.hash, { cookie, origin: "null" })).rejects.toMatchObject({ status: 403 });
    const second = await devSignIn(req("POST", "/", { body: { userId: "review_reader" } }), s);
    const other = { cookie: cookieHeader(second) };
    await expect(decide("discard", published.hash, other)).rejects.toMatchObject({ status: 403 });
    await expect(decide("apply", published.hash, other)).rejects.toMatchObject({ status: 403 });
    const change = await modelApi(req("PATCH", "/", {
      headers: { authorization: "Bearer " + editToken }, body: { baseHash: published.hash, files: { "model.tsx": "change" } },
    }), s);
    const { draftHash } = await change.json();
    await expect(decide("copy", published.hash)).rejects.toThrow("preview changed");
    const next = await s.store.saveRevision(a.id, devUserId, { "model.tsx": "owner change" });
    await expect(decide("apply", draftHash)).rejects.toThrow("original changed");
    expect((await s.store.getArtifact(a.id))?.draftHash).toBe(next.hash);
    expect(await decide("discard", draftHash)).toBe("/m/" + a.id);
    await expect(decide("copy", draftHash)).rejects.toMatchObject({ status: 404 });
  });

  it("negotiates MCP, applies grants on every request and advertises only allowed tools", async () => {
    const { headers } = await token({ scope: "create" });
    const rpc = (method: string, params: object, auth: Record<string, string> = headers) =>
      mcp(req("POST", "/mcp", { headers: { ...auth, accept: "application/json, text/event-stream" },
        body: { jsonrpc: "2.0", id: 1, method, params } }), s);
    expect((await rpc("tools/list", {}, { cookie })).status).toBe(401);
    expect((await rpc("tools/list", {}, { ...headers, origin: "null" })).status).toBe(403);
    expect(await (await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {},
      clientInfo: { name: "test", version: "1" } })).json()).toMatchObject({ result: { capabilities: { tools: {} } } });
    const result = async (name: string, args: object) => {
      const res = await rpc("tools/call", { name, arguments: args });
      const body = await res.json() as { result: { content: { text: string }[] } };
      return JSON.parse(body.result.content[0]!.text);
    };
    const { id, draftHash } = await result("create_model", { title: "MCP", files: { "model.tsx": "first" } });
    expect(id).toBeTruthy();
    await result("save_model", { baseHash: draftHash, files: { "model.tsx": "second" } });
    expect(await result("read_model", {})).toMatchObject({ id, files: { "model.tsx": "second" } });
    expect(await result("start_edit", { modelId: "https://elsewhere.example/m/" + id })).toMatchObject({ code: "invalid_request" });
    const session = await result("start_edit", { modelId: ORIGIN + "/m/old-title-" + id + ".md?lite" });
    expect(session.mode).toBe("direct");
    expect(session.editToken).toBeUndefined();
    const { sessionId } = session;
    expect(sessionId).toBeTruthy();
    const current = await result("read_model", { sessionId });
    const input = { sessionId, baseHash: current.draftHash, files: { "model.tsx": "export default () => null" } };
    expect(await result("validate_model", input)).toMatchObject({ ok: true });
    expect(await result("save_model", input)).toMatchObject({ id });
    const other = await token({ scope: "edit", artifactId: id });
    const wrong = await rpc("tools/call", { name: "read_model", arguments: { sessionId } }, other.headers);
    expect(await wrong.text()).toContain("unauthorized");
    const reader = await token({ scope: "read", artifactId: id });
    expect(await (await rpc("tools/list", {}, reader.headers)).json()).toMatchObject({
      result: { tools: [{ name: "read_model" }] },
    });
    const denied = await rpc("tools/call", { name: "save_model", arguments: {} }, reader.headers);
    expect(await denied.text()).toContain("save_model");
  });

  it("keeps account MCP edits separate across models, users, rotation and revocation", async () => {
    const resource = ORIGIN + "/mcp";
    const client = "test-client";
    const connect = () => connectAccount(s, devUserId, client, "Test MCP", resource);
    const first = await connect();
    const second = await connect();
    const headers = (key: string) => ({ authorization: "Bearer " + key, accept: "application/json, text/event-stream" });
    const rpc = (key: string, method = "tools/list", params = {}) => mcp(req("POST", "/mcp", {
      headers: headers(key), body: { jsonrpc: "2.0", id: 1, method, params },
    }), s);
    const call = async (name: string, args: object, key = first.access_token) => {
      const response = await rpc(key, "tools/call", { name, arguments: args });
      const body = await response.json() as { result: { content: { text: string }[] } };
      return JSON.parse(body.result.content[0]!.text);
    };
    expect((await mint({ scope: "account" })).status).toBe(400);
    expect((await modelApi(req("GET", "/", { headers: headers(first.access_token) }), s)).status).toBe(401);
    expect((await rpc(first.refresh_token)).status).toBe(401);
    const tools = await (await rpc(first.access_token)).json() as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map(t => t.name).sort()).toEqual([
      "create_model", "list_models", "read_model", "save_model", "start_edit", "validate_model",
    ]);
    const files = (v: string) => ({ "model.tsx": "export default () => <p>" + v + "</p>" });
    const a = await call("create_model", { title: "First", files: files("1") });
    const b = await call("create_model", { title: "Second", files: files("2") });
    expect(a.id).not.toBe(b.id);
    expect((await s.store.getArtifact(a.id))?.visibility).toBe("private");
    const other = await createArtifact(req("POST", "/", { headers: otherBearer, body: { files: files("Foreign") } }), s);
    const foreign = await other.json() as ArtifactMeta;
    const listing = await call("list_models", {});
    expect(listing.models).toContainEqual(expect.objectContaining({ id: a.id }));
    expect(JSON.stringify(listing)).not.toContain(foreign.id);
    expect((await call("start_edit", { modelId: foreign.id })).code).toBe("not_found");
    await s.store.publish(foreign.id, foreign.draftHash!, { visibility: "public" });
    expect((await call("start_edit", { modelId: foreign.id })).mode).toBe("fork");
    const { sessionId, mode } = await call("start_edit", { modelId: ORIGIN + "/m/" + a.id });
    expect(mode).toBe("direct");
    expect((await call("read_model", { sessionId }, second.access_token)).code).toBe("unauthorized");
    const current = await call("read_model", { sessionId });
    expect(current.files).toEqual(files("1"));
    const change = { sessionId, baseHash: current.draftHash, files: files("updated") };
    expect(await call("validate_model", change)).toMatchObject({ ok: true });
    expect(await call("save_model", change)).toMatchObject({ id: a.id });
    expect((await call("read_model", { sessionId: b.sessionId })).files).toEqual(files("2"));
    const rotate = (token: string) => refreshAccount(s, token, client, resource);
    expect(await refreshAccount(s, first.refresh_token, "another-client", resource)).toBeNull();
    const fresh = await rotate(first.refresh_token);
    expect(fresh).toBeTruthy();
    expect((await rpc(first.access_token)).status).toBe(401);
    expect((await call("read_model", { sessionId }, fresh!.access_token)).files).toEqual(files("updated"));
    expect(await rotate(first.refresh_token)).toBeNull();
    expect((await rpc(fresh!.access_token)).status).toBe(401);
    const grant = await db.selectFrom("mcp_connection").select("parent_key").where("client", "=", client).executeTakeFirstOrThrow();
    const keys = await listKeys(req("GET", "/", { headers: { cookie } }), s);
    expect(keys).toContainEqual(expect.objectContaining({ id: grant.parent_key, scope: "account", name: "Test MCP" }));
    expect((await revokeKey(req("DELETE", "/", { headers: { cookie }, body: { id: grant.parent_key } }), s)).status).toBe(204);
    expect((await rpc(second.access_token)).status).toBe(401);
    expect(await rotate(second.refresh_token)).toBeNull();
  });

  it("reports only this account's unexpired MCP providers for the current host", async () => {
    const providers = () => connectedProviders(req("GET", "/", { headers: { cookie } }), s);
    await expect(connectedProviders(req("GET", "/", { headers: bearer }), s)).rejects.toMatchObject({ status: 403 });
    const resource = ORIGIN + "/mcp";
    const chat = "https://chatgpt.com/oauth/client.json";
    const claude = "https://claude.ai/oauth/mcp-oauth-client-metadata";
    const other = await devSignIn(req("POST", "/api/dev/sign-in", { body: { userId: "other-mcp" } }), s);
    const { user } = await other.json() as { user: { id: string } };
    await connectAccount(s, user.id, claude, "Claude", resource);
    await connectAccount(s, devUserId, claude, "Claude", "https://other.example/mcp");
    await token({ scope: "create", name: "ChatGPT" });
    expect(await providers()).toEqual([]);
    await connectAccount(s, devUserId, "models-chatgpt", "ChatGPT", resource);
    expect(await providers()).toEqual(["ChatGPT"]);
    await connectAccount(s, devUserId, chat, "ChatGPT", resource);
    await connectAccount(s, devUserId, claude, "Claude", resource);
    expect(await providers()).toEqual(["ChatGPT", "Claude"]);
    await db.updateTable("mcp_connection").set({ expires: Date.now() - 1 }).where("client", "=", claude)
      .where("owner_id", "=", devUserId).where("resource", "=", resource).execute();
    expect(await providers()).toEqual(["ChatGPT"]);
    const keys = await listKeys(req("GET", "/", { headers: { cookie } }), s);
    for (const key of keys.filter(k => k.scope === "account" && k.name === "ChatGPT")) {
      await revokeKey(req("DELETE", "/", { headers: { cookie }, body: { id: key.id } }), s);
    }
    expect(await providers()).toEqual([]);
  });

  it("connects ChatGPT and Claude via their public OAuth clients and binds each exchange to its client", async () => {
    const issuer = "https://models.example";
    const resource = issuer + "/mcp";
    const service = { ...s, env: { ...env, BETTER_AUTH_URL: issuer } };
    const clients = [
      { client_id: "https://chatgpt.com/oauth/client.json", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" },
      { client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback" },
    ];
    const code_verifier = "v".repeat(48);
    const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
    const authorize = (client: typeof clients[number], decision = "allow", account = devUserId) => {
      const params = new URLSearchParams({ ...client, resource, response_type: "code", state: "client-state",
        code_challenge_method: "S256", code_challenge });
      return consent(new Request(issuer + "/oauth/authorize?" + params, {
        method: "POST", headers: { cookie, origin: issuer },
        body: new URLSearchParams({ decision, account, scope: "account" }),
      }), service);
    };
    const token = (fields: Record<string, string>) => exchange(new Request(issuer + "/oauth/token", {
      method: "POST", body: new URLSearchParams({ resource, ...fields }),
    }), service);
    expect(await discovery(service.env, true).json()).toMatchObject({
      client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: ["none"],
      grant_types_supported: ["authorization_code", "refresh_token"],
    });
    const [chat, claude] = clients;
    expect((await authorize({ ...chat, client_id: issuer + "/unknown" })).status).toBe(400);
    expect((await authorize({ ...chat, redirect_uri: claude.redirect_uri })).status).toBe(400);
    expect((await authorize(chat, "allow", "wrong-user")).status).toBe(403);
    expect((await authorize(claude, "deny")).headers.get("location")).toContain("error=access_denied");
    for (const client of clients) {
      const other = client === chat ? claude : chat;
      const approved = await authorize(client);
      expect(approved.status).toBe(303);
      const location = new URL(approved.headers.get("location")!);
      expect(location.origin + location.pathname).toBe(client.redirect_uri);
      expect(location.searchParams.get("iss")).toBe(issuer);
      const code = location.searchParams.get("code")!;
      const fields = { ...client, code, code_verifier, grant_type: "authorization_code" };
      expect((await token({ ...fields, ...other })).status).toBe(400);
      expect((await token({ ...fields, code_verifier: "x".repeat(48) })).status).toBe(400);
      const exchanged = await token(fields);
      expect(exchanged.status).toBe(200);
      expect((await token(fields)).status).toBe(400);
      const pair = await exchanged.json() as { access_token: string; refresh_token: string };
      const rpc = (key: string) => mcp(new Request(resource, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
          authorization: "Bearer " + key },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }), service);
      expect(await (await rpc(pair.access_token)).text()).toContain("list_models");
      const refresh = { client_id: client.client_id, grant_type: "refresh_token", refresh_token: pair.refresh_token };
      expect((await token({ ...refresh, client_id: other.client_id })).status).toBe(400);
      expect((await token({ ...refresh, resource: issuer })).status).toBe(400);
      const next = await token(refresh);
      expect(next.status).toBe(200);
      expect((await rpc(pair.access_token)).status).toBe(401);
      expect((await rpc((await next.json() as typeof pair).access_token)).status).toBe(200);
    }
  });

  it("limits ChatGPT OAuth to an approved model, one code exchange and the MCP audience", async () => {
    const issuer = "https://models.example";
    const secret = "a".repeat(64);
    const service = { ...s, env: { ...env, BETTER_AUTH_URL: issuer, CHATGPT_CLIENT_SECRET: secret } };
    const resource = issuer + "/mcp";
    const client_id = "models-chatgpt";
    const redirect_uri = "https://chatgpt.com/connector_platform_oauth_redirect";
    const code_verifier = "v".repeat(48);
    const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
    const params = { client_id, redirect_uri, resource, scope: "model", response_type: "code",
      code_challenge_method: "S256", code_challenge, state: "random-client-state" };
    const target = await s.store.createArtifact({ ownerId: devUserId, title: "Private", entry: "model.tsx", runtime: "v0" });
    const authorize = (query = params, origin = issuer, decision = "allow") =>
      consent(new Request(issuer + "/oauth/authorize?" + new URLSearchParams(query), {
        method: "POST", headers: { cookie, origin },
        body: new URLSearchParams({ decision, scope: "read", artifactId: target.id, account: devUserId }),
      }), service);
    const rpc = (token?: string) => mcp(new Request(resource, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
        ...(token && { authorization: "Bearer " + token }) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }), service);
    expect(discovery(env, true).status).toBe(404);
    expect(await discovery(service.env, false).json()).toMatchObject({ resource, authorization_servers: [issuer] });
    expect((await rpc()).headers.get("www-authenticate")).toContain(issuer + "/.well-known/oauth-protected-resource/mcp");
    expect((await authorize({ ...params, redirect_uri: redirect_uri + "/fake" })).status).toBe(400);
    expect((await authorize({ ...params, code_challenge_method: "plain" })).status).toBe(400);
    expect((await authorize({ ...params, resource: issuer + "/api/v1/model" })).status).toBe(400);
    expect((await authorize(params, "https://elsewhere.example")).status).toBe(403);
    const denied = await authorize(params, issuer, "deny");
    expect(denied.headers.get("location")).toContain("error=access_denied");
    expect(denied.headers.get("location")).not.toContain("code=");
    const redirect = await authorize();
    expect(redirect.status).toBe(303);
    const location = new URL(redirect.headers.get("location")!);
    expect(location.origin + location.pathname).toBe(redirect_uri);
    expect(location.searchParams.get("iss")).toBe(issuer);
    expect(location.searchParams.get("state")).toBe(params.state);
    const code = location.searchParams.get("code")!;
    const redeem = (extra: Record<string, string> = {}) => exchange(new Request(issuer + "/oauth/token", {
      method: "POST", body: new URLSearchParams({ client_id, client_secret: secret, redirect_uri, resource,
        code, code_verifier, grant_type: "authorization_code", ...extra }),
    }), service);
    expect((await redeem({ client_secret: "b".repeat(64) })).status).toBe(400);
    expect((await redeem({ code_verifier: "w".repeat(48) })).status).toBe(400);
    expect((await redeem({ resource: issuer })).status).toBe(400);
    const responses = await Promise.all([redeem(), redeem()]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 400]);
    const { access_token } = await responses.find(r => r.ok)!.json() as { access_token: string };
    const headers = { authorization: "Bearer " + access_token };
    expect((await modelApi(req("GET", "/", { headers }), s)).status).toBe(401);
    expect(await (await rpc(access_token)).json()).toMatchObject({ result: { tools: [{ name: "read_model" }] } });
    const keys = await listKeys(req("GET", "/", { headers: { cookie } }), s);
    expect(keys).toContainEqual(expect.objectContaining({ name: "ChatGPT", artifactId: target.id, scope: "read" }));
    const expired = new URL((await authorize()).headers.get("location")!).searchParams.get("code")!;
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 121000);
    try { expect((await redeem({ code: expired })).status).toBe(400); }
    finally { clock.mockRestore(); }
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
    expect((await read(bearer)).status).toBe(403);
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
    expect((await quotes(body, bearer)).status).toBe(403);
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

  it("keeps uploads private until published, enforces ownership, and frees storage", async () => {
    const text = "id,city\n01,Montréal";
    const response = await upload("places.csv", text, bearer);
    expect(response.status).toBe(201);
    const { id } = await response.json() as { id: string };
    const read = (headers = {}) => downloadDataset(req("GET", "/x", { headers }), s, id);
    const change = (status: string, headers = bearer) => changeDataset(req("PATCH", "/x", { headers, body: { status } }), s, id);
    const remove = (headers = bearer) => changeDataset(req("DELETE", "/x", { headers }), s, id);
    expect(await s.store.datasets.usage(devUserId)).toBe(new TextEncoder().encode(text).byteLength);
    expect(await s.store.datasets.list(null)).toEqual([]);
    expect((await s.store.datasets.list(devUserId))[0]).toMatchObject({ status: "private", rows: 1, columns: 2 });
    expect((await read(otherBearer)).status).toBe(404);
    expect((await read()).status).toBe(404);
    expect(await (await read(bearer)).text()).toBe(text);
    expect((await change("public", otherBearer)).status).toBe(404);
    expect((await change("public")).status).toBe(200);
    expect((await s.store.datasets.list(null))[0].id).toBe(id);
    expect(await (await read()).text()).toBe(text);
    expect((await remove(otherBearer)).status).toBe(404);
    expect((await change("private")).status).toBe(200);
    expect((await read()).status).toBe(404);
    expect((await remove()).status).toBe(204);
    expect(await s.store.datasets.usage(devUserId)).toBe(0);
    expect(bucket.objects.has("datasets/" + id)).toBe(false);
  });

  it("rejects unauthorized, unsafe, oversized and invalid files before storing", async () => {
    expect((await upload("x.csv", "a\n1", {})).status).toBe(401);
    expect((await upload("x.csv", "a\n1", { cookie, origin: "null" })).status).toBe(403);
    expect((await upload("pipeline.js", "export default 1", bearer)).status).toBe(400);
    expect((await upload("x.json", "{}", bearer)).status).toBe(400);
    expect((await upload("x.csv", new Uint8Array(fileLimit + 1), bearer)).status).toBe(413);
    expect(await s.store.datasets.usage(devUserId)).toBe(0);
  });

  it("rolls back a failed write and rejects over-quota requests without touching R2", async () => {
    const store = s.store.datasets;
    const put = vi.spyOn(bucket, "put").mockRejectedValueOnce(new Error("storage unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await upload("x.csv", "a\n1", bearer)).status).toBe(500);
      expect(await store.usage(devUserId)).toBe(0);
      const reservation = await store.reserve(devUserId, { name: "used.csv", rows: 1, columns: 1, bytes: storageLimit });
      expect((await upload("x.csv", "a\n1", bearer)).status).toBe(413);
      expect(put).toHaveBeenCalledTimes(1);
      expect(await store.usage(devUserId)).toBe(storageLimit);
      await store.remove(devUserId, reservation!);
    } finally {
      log.mockRestore();
      put.mockRestore();
    }
  });

  it("requires the owner session for one-time file reads and ignores cookies on public inputs", async () => {
    const bytes = '[{"value":1}]';
    const res = await upload("input.json", bytes, bearer);
    const { id } = await res.json() as { id: string };
    const issue = (headers: Record<string, string>) => issueInput(req("POST", "/x", { headers }), s, id);
    expect((await issue(bearer)).status).toBe(403);
    expect((await issue({ cookie, origin: "null" })).status).toBe(403);
    expect((await readInput(req("GET", "/x", { headers: { cookie } }), s, id)).status).toBe(404);
    const ticket = await (await issue({ cookie, origin: ORIGIN })).text();
    const consume = () => readInput(new Request(ORIGIN, { method: "POST", body: ticket }), s, "selected");
    expect(await (await consume()).text()).toBe(bytes);
    expect((await consume()).status).toBe(404);
    const expired = await s.store.datasets.issueInput(devUserId, id);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    try { expect(await s.store.datasets.consumeInput(expired!)).toBeUndefined(); }
    finally { clock.mockRestore(); }
    const deleted = await s.store.datasets.issueInput(devUserId, id);
    await changeDataset(req("DELETE", "/x", { headers: bearer }), s, id);
    expect(await s.store.datasets.consumeInput(deleted!)).toBeUndefined();
  });

  it("counts in-flight files and never overbooks the account, even during concurrent reservations", async () => {
    const store = s.store.datasets;
    const file = { name: "big.csv", rows: 1, columns: 1, bytes: fileLimit };
    for (let n = 0; n < 9; n++) expect(await store.reserve("busy", file)).toBeTruthy();
    const results = await Promise.all([store.reserve("busy", file), store.reserve("busy", file)]);
    expect(results.filter(Boolean).length).toBeLessThanOrEqual(1);
    if (!results.some(Boolean)) expect(await store.reserve("busy", file)).toBeTruthy();
    expect(await store.usage("busy")).toBe(storageLimit);
    expect(await store.reserve("busy", { ...file, bytes: 1 })).toBeNull();
    expect(await store.list("busy")).toEqual([]);
    expect(await store.reserve("separate", file)).toBeTruthy();
  });

  it("keeps focused edits and the notebook on one working revision across renames", async () => {
    const entry = "map.tsx";
    const first = "export default () => <p>First</p>";
    const second = "export default () => <p>Changed in notebook</p>";
    const third = "export default () => <p>Changed in editor</p>";
    const { id, draftHash } = await (await createArtifact(req("POST", "/", {
      headers: bearer, body: { title: "Snapshot", entry, files: { [entry]: first } },
    }), s)).json() as ArtifactMeta;
    const binding = (await artifactBinding(s, id))!;
    const store = notebooks(db, devUserId);
    const source = await store.read(binding.notebookId);
    expect(source.files[entry]).toBe(first);
    expect(source.files[source.entry]).toContain(binding.uid);
    const publish = () => publishArtifact(req("POST", "/", { headers: bearer, body: { visibility: "public" } }), s, id);
    expect((await publish()).status).toBe(200);
    const saved = await store.save({ ...source, files: {
      ...source.files, [entry]: second,
      [source.entry]: source.files[source.entry].replace('id="main"', 'id="renamed"'),
      "unrelated.md": "private notes",
    } }, source);
    const draft = (await s.store.getArtifact(id))!;
    expect(draft.publishedHash).toBe(draftHash);
    expect(await s.store.getRevisionFiles(id, draft.draftHash!)).toEqual({ [entry]: second });
    const update = (baseHash: string | null, files: Record<string, string>) =>
      putFiles(req("PUT", "/", { headers: bearer, body: { baseHash, files } }), s, id);
    expect((await update(draftHash, { [entry]: third })).status).toBe(409);
    expect((await update(draft.draftHash, { [entry]: third, "unrelated.md": "overwritten" })).status).toBe(409);
    expect(await store.head(source.id)).toBe(saved.revision);
    expect((await update(draft.draftHash, { [entry]: third })).status).toBe(200);
    const edited = await store.read(source.id);
    expect(edited.files).toEqual({ ...saved.files, [entry]: third });
    const publication = (await publicationById(s, id))!;
    expect(publication.version).toBe(1);
    expect((await readSnapshot(s, publication))?.source.files["model.tsx"]).toBe(first);
    expect((await publish()).status).toBe(200);
    const latest = (await publicationById(s, id))!;
    expect(latest.version).toBe(2);
    const files = (await readSnapshot(s, latest))!.source.files;
    expect(files["model.tsx"]).toBe(third);
    expect(files["index.notebook.md"]).toContain('id="renamed"');
    expect(files).not.toHaveProperty("unrelated.md");
    expect((await readSnapshot(s, latest, 1))?.source.files["model.tsx"]).toBe(first);
  });

  it("requires consent to reuse the exact frozen input from the focused publisher", async () => {
    const code = "export default () => null";
    const { id, draftHash } = await (await createArtifact(req("POST", "/", {
      headers: bearer, body: { files: { "model.tsx": code } },
    }), s)).json() as ArtifactMeta;
    const binding = (await artifactBinding(s, id))!;
    const store = notebooks(db, devUserId);
    const source = await store.read(binding.notebookId);
    const linked = await store.save({ ...source, files: {
      ...source.files, [source.entry]: '+++\n[inputs]\nrows="files/12aBc3456789@1"\n+++\n' +
        source.files[source.entry].replace('id="main"', 'id="main" inputs=["rows"]'),
    } }, source);
    const p = (await publicationById(s, id))!;
    const tables = { result: "releases/immutable.arrow" };
    await advance(s, p, linked.revision, {
      source: { entry: "index.notebook.md", files: {} }, hash: draftHash!, visibility: "private",
      sharing: "final", tables, primary: "result",
    });
    await s.store.publish(id, draftHash!);
    const publish = (reviewedVersion?: number) => publishArtifact(req("POST", "/", {
      headers: bearer, body: { visibility: "public", reviewedVersion },
    }), s, id);
    expect((await publish()).status).toBe(409);
    expect((await publish(1)).status).toBe(200);
    expect((await publish(1)).status).toBe(409);
    const latest = (await publicationById(s, id))!;
    const snapshot = (await readSnapshot(s, latest))!;
    expect(snapshot.tables).toEqual(tables);
    expect(snapshot.source.files["model.tsx"]).toBe(code);
    expect(JSON.stringify(snapshot.source)).not.toContain("12aBc3456789");

    const { modelId } = await (await editApi(req("POST", "/", {}), s, id)).json();
    const copy = (version: string) => reviewDecision(new Request(ORIGIN + "/review/" + modelId, {
      method: "POST", headers: { cookie },
      body: new URLSearchParams({ intent: "copy", hash: draftHash!, version }),
    }), s, modelId);
    await expect(copy("1")).rejects.toThrow("preview changed");
    const copied = (await copy("2")).split("/").pop()!;
    const fork = (await publicationById(s, copied))!;
    expect(fork.visibility).toBe("private");
    expect(fork.notebook_id).not.toBe(linked.id);
    expect((await readSnapshot(s, fork))!.tables).toEqual(tables);
    const editable = await store.read(fork.notebook_id);
    expect(editable.files[editable.entry]).toContain("frozen/");
    expect(editable.files[editable.entry]).not.toContain("12aBc3456789");
  });

  it("create → save → publish → get, with only a bearer key", async () => {
    const created = await createArtifact(
      req("POST", "/api/v1/artifacts", {
        headers: bearer,
        body: { title: "Swing", description: "  First line\nSecond line  ", visibility: "public", files: { "model.tsx": "export default () => null" } },
      }),
      s,
    );
    expect(created.status).toBe(201);
    const meta = (await created.json()) as ArtifactMeta;
    expect(meta).toMatchObject({ title: "Swing", visibility: "public", entry: "model.tsx", files: ["model.tsx"] });
    expect(meta.presentation).toEqual({ description: "First line\nSecond line" });
    expect(meta.draftHash).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.publishedHash).toBeNull();

    const saved = await putFiles(
      req("PUT", `/api/v1/artifacts/${meta.id}/files`, {
        headers: bearer,
        body: { files: { "model.tsx": "export default () => <p>Ready</p>" }, message: "v2" },
      }),
      s,
      meta.id,
    );
    expect(saved.status).toBe(200);
    const { hash, artifact } = (await saved.json()) as { hash: string; artifact: ArtifactMeta };
    expect(artifact.draftHash).toBe(hash);
    expect(hash).not.toBe(meta.draftHash);

    expect(bucket.objects.has(compiledKey(meta.id, hash))).toBe(false);
    expect(bucket.objects.has(r2Key(meta.id, meta.draftHash!, "model.tsx"))).toBe(true);

    const published = await publishArtifact(
      req("POST", `/api/v1/artifacts/${meta.id}/publish`, { headers: bearer }),
      s,
      meta.id,
    );
    expect(published.status).toBe(200);
    expect(((await published.json()) as ArtifactMeta).publishedHash).toBe(hash);

    const compiled = bucket.objects.get(compiledKey(meta.id, hash));
    expect(compiled?.contentType).toBe("application/json");
    expect(JSON.parse(compiled!.value as string)).toMatchObject({
      ok: true, draft: { entry: "model.js", files: { "model.js": expect.stringContaining("react/jsx-runtime") } },
      codeHash: expect.stringMatching(/^[a-f0-9]{64}$/), usedExports: [],
    });
    const got = await getArtifact(req("GET", `/api/v1/artifacts/${meta.id}`), s, meta.id);
    expect(got.status).toBe(200);
    const body = (await got.json()) as { artifact: ArtifactMeta; revisions: Revision[] };
    expect(body.artifact.publishedHash).toBe(hash);
    // Anonymous readers only see the published revision; the owner sees all.
    expect(body.revisions.map((r) => r.hash)).toEqual([hash]);
    const asOwner = (await (await getArtifact(req("GET", "/x", { headers: bearer }), s, meta.id)).json()) as {
      revisions: Revision[];
    };
    expect(asOwner.revisions).toHaveLength(2);

    // Publishing an older revision explicitly.
    const back = await publishArtifact(
      req("POST", "/x", { headers: bearer, body: { hash: meta.draftHash } }),
      s,
      meta.id,
    );
    expect(((await back.json()) as ArtifactMeta).publishedHash).toBe(meta.draftHash);
  });

  it("keeps broken and multi-file drafts out of the public release, including its metadata", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: bearer, body: { visibility: "public", title: "Original", files: { "model.tsx": "export default () => 1" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    const publish = (body = {}) => publishArtifact(req("POST", "/", { headers: bearer, body }), s, id);
    expect((await publish()).status).toBe(200);
    for (const files of [
      { "model.tsx": "const x = ;" },
      { "model.tsx": "export default () => 2", "lib/util.ts": "export {}" },
    ]) {
      const saved = await putFiles(req("PUT", "/", { headers: bearer, body: { files } }), s, id);
      expect(saved.status).toBe(200);
      const { hash } = await saved.json() as { hash: string };
      const failed = await publish({ hash, title: "New title", visibility: "private" });
      expect(failed.status).toBe(400);
      expect(await failed.json()).toMatchObject({ error: { code: "compile_error", message: expect.stringContaining("model.tsx") } });
      expect(bucket.objects.has(compiledKey(id, hash))).toBe(false);
      expect(await s.store.getArtifact(id)).toMatchObject({ draftHash: hash, publishedHash: draftHash, title: "Original" });
      const visitor = await getArtifact(req("GET", "/"), s, id);
      expect(await visitor.json()).toMatchObject({
        artifact: { publishedHash: draftHash, draftHash: null, files: ["model.tsx"] },
        revisions: [{ hash: draftHash }],
      });
    }
    const current = await s.store.getArtifact(id);
    expect(bucket.objects.get(r2Key(id, current!.draftHash!, "lib/util.ts"))).toEqual({
      value: "export {}", contentType: "text/typescript; charset=utf-8",
    });
    expect((await publish({ hash: draftHash, title: "Edited card" })).status).toBe(200);
  });

  it("lets an owner withdraw an unsupported legacy publication without releasing new code", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: bearer, body: { visibility: "public", files: { "model.tsx": "broken" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    await s.store.publish(id, draftHash!);
    const visibility = (visibility: string) => publishArtifact(req("POST", "/", {
      headers: bearer, body: { hash: draftHash, visibility },
    }), s, id);
    expect((await visibility("private")).status).toBe(200);
    expect((await getArtifact(req("GET", "/"), s, id)).status).toBe(404);
    expect(await errorCode(await visibility("public"))).toBe("compile_error");
  });

  it("requires compiled storage before moving the pointer and serves the same module on retries", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: bearer, body: { files: { "model.tsx": "import { selectedTable } from '@models/data'; export default () => null" } },
    }), s);
    const meta = await created.json() as ArtifactMeta;
    const publish = () => publishArtifact(req("POST", "/", { headers: bearer }), s, meta.id);
    const put = vi.spyOn(bucket, "put").mockRejectedValueOnce(new Error("storage unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await publish()).status).toBe(500);
      expect((await s.store.getArtifact(meta.id))?.publishedHash).toBeNull();
    } finally {
      log.mockRestore();
      put.mockRestore();
    }
    expect((await publish()).status).toBe(200);
    const read = () => publishedModule(s, meta, meta.draftHash!);
    const sources = vi.spyOn(s.store, "getRevisionFiles");
    try {
      const first = await read();
      expect(first).toMatchObject({ ok: true, usedExports: ["@models/data/selectedTable"] });
      expect((await publish()).status).toBe(200);
      expect(sources).not.toHaveBeenCalled();
      // Pre-compiler releases have no compiled object. Backfill exactly once.
      await bucket.delete(compiledKey(meta.id, meta.draftHash!));
      expect(await read()).toEqual(first);
      expect(await read()).toEqual(first);
      expect(sources).toHaveBeenCalledTimes(1);
    } finally {
      sources.mockRestore();
    }
  });

  it("publishes the card and revision together and checks image visibility on every read", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: bearer, body: { files: { "model.tsx": "export default () => null" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    const post = (body: object, headers = bearer) => publishArtifact(req("POST", "/", { headers, body }), s, id);
    const simple = { state: "TX", face: "Wink", color: "mint" };
    const icon = { ...simple, hat: "Cap" };
    for (const key of ["hat", "face"]) {
      expect((await post({ icon: { ...icon, [key]: "Invalid" } })).status).toBe(400);
    }
    for (const body of [{ title: "  " }, { description: "x".repeat(241) }, { icon: { ...icon, state: "XX" } },
      { icon: { ...icon, color: "__proto__" } }, { thumbnail: "data:image/png;base64,XYZ" }]) {
      expect((await post({ visibility: "public", ...body })).status).toBe(400);
    }
    expect((await s.store.getArtifact(id))?.publishedHash).toBeNull();
    expect((await post({ visibility: "public" }, otherBearer)).status).toBe(404);
    const published = await post({ title: "Turnout", description: "Test model", visibility: "public", icon });
    expect(await published.json()).toMatchObject({
      title: "Turnout", publishedHash: draftHash, presentation: { description: "Test model", icon },
    });
    expect(await s.store.listPublicArtifacts()).toContainEqual(expect.objectContaining({
      id, title: "Turnout", author: "Dev User", presentation: { description: "Test model", icon },
    }));
    expect((await post({ icon: null }, otherBearer)).status).toBe(403);
    expect((await getThumbnail(req("GET", "/"), s, id, "unknown")).status).toBe(404);
    const legacy = await post({ icon: { ...icon, face: "Cool", arms: "Wave", shoes: "Boots", mouth: "Smile", prop: "Flower" } });
    expect((await legacy.json() as ArtifactMeta).presentation?.icon).toEqual({ ...icon, face: "Side-eye" });
    const plain = await post({ icon: simple });
    expect((await plain.json() as ArtifactMeta).presentation?.icon).toEqual(simple);
    const updated = await post({ visibility: "private", icon: null });
    expect(await updated.json()).toMatchObject({ visibility: "private", presentation: { description: "Test model" } });
    expect((await s.store.getArtifact(id))?.presentation?.icon).toBeUndefined();
  });

  it("private artifacts 404 for anyone but the owner; non-owners can't write", async () => {
    const res = await createArtifact(req("POST", "/x", { headers: bearer, body: { title: "Secret" } }), s);
    const { id, visibility } = (await res.json()) as ArtifactMeta;
    expect(visibility).toBe("private");

    expect((await getArtifact(req("GET", "/x"), s, id)).status).toBe(404);
    expect((await getArtifact(req("GET", "/x", { headers: otherBearer }), s, id)).status).toBe(404);
    expect((await getArtifact(req("GET", "/x", { headers: bearer }), s, id)).status).toBe(200);
    expect((await getArtifact(req("GET", "/x", { headers: { cookie } }), s, id)).status).toBe(200);
    // Same 404 as a nonexistent id.
    const missing = await getArtifact(req("GET", "/x"), s, "doesnotexist");
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe("not_found");

    const files = { files: { "model.tsx": "x" } };
    expect((await putFiles(req("PUT", "/x", { headers: otherBearer, body: files }), s, id)).status).toBe(404);

    const pub = await createArtifact(req("POST", "/x", { headers: bearer, body: { visibility: "unlisted" } }), s);
    const pubId = ((await pub.json()) as ArtifactMeta).id;
    expect((await getArtifact(req("GET", "/x"), s, pubId)).status).toBe(200);
    const forbidden = await putFiles(req("PUT", "/x", { headers: otherBearer, body: files }), s, pubId);
    expect(forbidden.status).toBe(403);
    expect((await publishArtifact(req("POST", "/x", { headers: otherBearer }), s, pubId)).status).toBe(403);
  });

  it("validates input", async () => {
    const res = await createArtifact(req("POST", "/x", { headers: bearer, body: {} }), s);
    const { id } = (await res.json()) as ArtifactMeta;
    const put = (body: unknown) => putFiles(req("PUT", "/x", { headers: bearer, body }), s, id);

    const traversal = await put({ files: { "model.tsx": "x", "../x": "y" } });
    expect(traversal.status).toBe(400);
    expect(await errorCode(traversal)).toBe("invalid_path");
    expect(await errorCode(await put({ files: {} }))).toBe("invalid_files");
    expect(await errorCode(await put({ files: { "other.ts": "x" } }))).toBe("missing_entry");
    expect(await errorCode(await put({ files: { "model.tsx": "x".repeat(256 * 1024 + 1) } }))).toBe("too_large");

    // Nothing to publish yet.
    expect(await errorCode(await publishArtifact(req("POST", "/x", { headers: bearer }), s, id))).toBe("no_revision");
    const badHash = await publishArtifact(req("POST", "/x", { headers: bearer, body: { hash: "f00" } }), s, id);
    expect(badHash.status).toBe(404);

    // Bad create input leaves no artifact behind.
    const before = (await s.store.listArtifactsByOwner(devUserId)).length;
    const bad = await createArtifact(req("POST", "/x", { headers: bearer, body: { files: { "/abs": "x" } } }), s);
    expect(bad.status).toBe(400);
    const tooLong = await createArtifact(req("POST", "/x", { headers: bearer, body: { description: "x".repeat(241) } }), s);
    expect(tooLong.status).toBe(400);
    expect((await s.store.listArtifactsByOwner(devUserId)).length).toBe(before);
    expect(await errorCode(await createArtifact(req("POST", "/x", { headers: bearer, body: { visibility: "x" } }), s))).toBe(
      "invalid_visibility",
    );
    const notJson = new Request(`${ORIGIN}/x`, { method: "POST", headers: bearer, body: "{" });
    expect(await errorCode(await createArtifact(notJson, s))).toBe("invalid_json");
  });

  it("requires auth", async () => {
    const res = await createArtifact(req("POST", "/x", { body: {} }), s);
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe("unauthorized");
    expect((await createArtifact(req("POST", "/x", { headers: { authorization: "Bearer mdl_nope" }, body: {} }), s)).status).toBe(401);
  });

  it("rejects cross-origin cookie writes (CSRF) but not bearer or same-origin", async () => {
    const evil = await createArtifact(
      req("POST", "/x", { headers: { cookie, origin: "https://evil.example" }, body: {} }),
      s,
    );
    expect(evil.status).toBe(403);
    expect(await errorCode(evil)).toBe("csrf");
    expect(
      (await createArtifact(req("POST", "/x", { headers: { cookie, origin: "null" }, body: {} }), s)).status,
    ).toBe(403);
    expect(
      (await createApiKey(req("POST", "/x", { headers: { cookie, origin: "https://evil.example" }, body: {} }), s)).status,
    ).toBe(403);
    expect(
      (await devSignIn(req("POST", "/x", { headers: { origin: "https://evil.example" }, body: {} }), s)).status,
    ).toBe(403);

    expect((await createArtifact(req("POST", "/x", { headers: { cookie, origin: ORIGIN }, body: {} }), s)).status).toBe(201);
    // No Origin (e.g. curl) is allowed.
    expect((await createArtifact(req("POST", "/x", { headers: { cookie }, body: {} }), s)).status).toBe(201);
    // Bearer requests are exempt even with a foreign Origin.
    expect(
      (await createArtifact(req("POST", "/x", { headers: { ...bearer, origin: "https://evil.example" }, body: {} }), s)).status,
    ).toBe(201);
  });

  it("only a session (not an API key) can mint API keys", async () => {
    const res = await createApiKey(req("POST", "/x", { headers: bearer, body: {} }), s);
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe("session_required");
    expect((await createApiKey(req("POST", "/x", { body: {} }), s)).status).toBe(401);
  });

  it("reopens named local accounts and keeps their private artifacts separate", async () => {
    const login = async (userId: string) => {
      const res = await devSignIn(req("POST", "/api/dev/sign-in", { body: { userId } }), s);
      expect(res.status).toBe(200);
      return { cookie: cookieHeader(res), origin: ORIGIN };
    };
    const alice = await login("Alice_1");
    const created = await createArtifact(req("POST", "/x", { headers: alice, body: {} }), s);
    const { id } = await created.json() as ArtifactMeta;
    const read = (headers: Record<string, string>) => getArtifact(req("GET", "/x", { headers }), s, id);
    expect((await read(await login("bob-2"))).status).toBe(404);
    expect((await read(await login("alice_1"))).status).toBe(200);
    for (const userId of ["", " ", "../a", "a@b.com", "x".repeat(33), null, 123]) {
      const res = await devSignIn(req("POST", "/x", { body: { userId } }), s);
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_user_id");
    }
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
