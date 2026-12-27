import { advance, artifactBinding, publicationById, readSnapshot } from "../app/server/publications";
import { notebooks } from "../app/server/store/notebooks";
import { markdownViewer } from "../app/server/markdown-viewer";
import { createHash } from "node:crypto";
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
  let owner: { cookie: string; origin: string };
  let other: { cookie: string; origin: string };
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

    owner = { cookie, origin: ORIGIN };

    // A second user, for ownership checks.
    const second = await devSignIn(req("POST", "/api/dev/sign-in", { body: { userId: "other" } }), s);
    other = { cookie: cookieHeader(second), origin: ORIGIN };
  });
  afterAll(() => db.destroy());

  const upload = (name: string, body: string | Uint8Array<ArrayBuffer>, headers: Record<string, string>) =>
    uploadDataset(new Request(ORIGIN + "/api/v1/datasets?name=" + name, { method: "POST", headers, body }), s);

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

  it("keeps uploads private until published, enforces ownership, and frees storage", async () => {
    const text = "id,city\n01,Montréal";
    const response = await upload("places.csv", text, owner);
    expect(response.status).toBe(201);
    const { id } = await response.json() as { id: string };
    const read = (headers = {}) => downloadDataset(req("GET", "/x", { headers }), s, id);
    const change = (status: string, headers = owner) => changeDataset(req("PATCH", "/x", { headers, body: { status } }), s, id);
    const remove = (headers = owner) => changeDataset(req("DELETE", "/x", { headers }), s, id);
    expect(await s.store.datasets.usage(devUserId)).toBe(new TextEncoder().encode(text).byteLength);
    expect(await s.store.datasets.list(null)).toEqual([]);
    expect((await s.store.datasets.list(devUserId))[0]).toMatchObject({ status: "private", rows: 1, columns: 2 });
    expect((await read(other)).status).toBe(404);
    expect((await read()).status).toBe(404);
    expect(await (await read(owner)).text()).toBe(text);
    expect((await change("public", other)).status).toBe(404);
    expect((await change("public")).status).toBe(200);
    expect((await s.store.datasets.list(null))[0].id).toBe(id);
    expect(await (await read()).text()).toBe(text);
    expect((await remove(other)).status).toBe(404);
    expect((await change("private")).status).toBe(200);
    expect((await read()).status).toBe(404);
    expect((await remove()).status).toBe(204);
    expect(await s.store.datasets.usage(devUserId)).toBe(0);
    expect(bucket.objects.has("datasets/" + id)).toBe(false);
  });

  it("rejects unauthorized, unsafe, oversized and invalid files before storing", async () => {
    expect((await upload("x.csv", "a\n1", {})).status).toBe(401);
    expect((await upload("x.csv", "a\n1", { cookie, origin: "null" })).status).toBe(403);
    expect((await upload("pipeline.js", "export default 1", owner)).status).toBe(400);
    expect((await upload("x.json", "{}", owner)).status).toBe(400);
    expect((await upload("x.csv", new Uint8Array(fileLimit + 1), owner)).status).toBe(413);
    expect(await s.store.datasets.usage(devUserId)).toBe(0);
  });

  it("rolls back a failed write and rejects over-quota requests without touching R2", async () => {
    const store = s.store.datasets;
    const put = vi.spyOn(bucket, "put").mockRejectedValueOnce(new Error("storage unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await upload("x.csv", "a\n1", owner)).status).toBe(500);
      expect(await store.usage(devUserId)).toBe(0);
      const reservation = await store.reserve(devUserId, { name: "used.csv", rows: 1, columns: 1, bytes: storageLimit });
      expect((await upload("x.csv", "a\n1", owner)).status).toBe(413);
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
    const res = await upload("input.json", bytes, owner);
    const { id } = await res.json() as { id: string };
    const issue = (headers: Record<string, string>) => issueInput(req("POST", "/x", { headers }), s, id);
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
    await changeDataset(req("DELETE", "/x", { headers: owner }), s, id);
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
      headers: owner, body: { title: "Snapshot", entry, files: { [entry]: first } },
    }), s)).json() as ArtifactMeta;
    const binding = (await artifactBinding(s, id))!;
    const store = notebooks(db, devUserId);
    const source = await store.read(binding.notebookId);
    expect(source.files[entry]).toBe(first);
    expect(source.files[source.entry]).toContain(binding.uid);
    const publish = () => publishArtifact(req("POST", "/", { headers: owner, body: { visibility: "public" } }), s, id);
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
      putFiles(req("PUT", "/", { headers: owner, body: { baseHash, files } }), s, id);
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
      headers: owner, body: { files: { "model.tsx": code } },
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
      headers: owner, body: { visibility: "public", reviewedVersion },
    }), s, id);
    expect((await publish()).status).toBe(409);
    expect((await publish(1)).status).toBe(200);
    expect((await publish(1)).status).toBe(409);
    const latest = (await publicationById(s, id))!;
    const snapshot = (await readSnapshot(s, latest))!;
    expect(snapshot.tables).toEqual(tables);
    expect(snapshot.source.files["model.tsx"]).toBe(code);
    expect(JSON.stringify(snapshot.source)).not.toContain("12aBc3456789");
  });

  it("create → save → publish → get, with a browser session", async () => {
    const created = await createArtifact(
      req("POST", "/api/v1/artifacts", {
        headers: owner,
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
        headers: owner,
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
      req("POST", `/api/v1/artifacts/${meta.id}/publish`, { headers: owner }),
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
    const asOwner = (await (await getArtifact(req("GET", "/x", { headers: owner }), s, meta.id)).json()) as {
      revisions: Revision[];
    };
    expect(asOwner.revisions).toHaveLength(2);

    // Publishing an older revision explicitly.
    const back = await publishArtifact(
      req("POST", "/x", { headers: owner, body: { hash: meta.draftHash } }),
      s,
      meta.id,
    );
    expect(((await back.json()) as ArtifactMeta).publishedHash).toBe(meta.draftHash);
  });

  it("keeps broken and multi-file drafts out of the public release, including its metadata", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: owner, body: { visibility: "public", title: "Original", files: { "model.tsx": "export default () => 1" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    const publish = (body = {}) => publishArtifact(req("POST", "/", { headers: owner, body }), s, id);
    expect((await publish()).status).toBe(200);
    for (const files of [
      { "model.tsx": "const x = ;" },
      { "model.tsx": "export default () => 2", "lib/util.ts": "export {}" },
    ]) {
      const saved = await putFiles(req("PUT", "/", { headers: owner, body: { files } }), s, id);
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
      headers: owner, body: { visibility: "public", files: { "model.tsx": "broken" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    await s.store.publish(id, draftHash!);
    const visibility = (visibility: string) => publishArtifact(req("POST", "/", {
      headers: owner, body: { hash: draftHash, visibility },
    }), s, id);
    expect((await visibility("private")).status).toBe(200);
    expect((await getArtifact(req("GET", "/"), s, id)).status).toBe(404);
    expect(await errorCode(await visibility("public"))).toBe("compile_error");
  });

  it("requires compiled storage before moving the pointer and serves the same module on retries", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: owner, body: { files: { "model.tsx": "import { selectedTable } from '@models/data'; export default () => null" } },
    }), s);
    const meta = await created.json() as ArtifactMeta;
    const publish = () => publishArtifact(req("POST", "/", { headers: owner }), s, meta.id);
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
      headers: owner, body: { files: { "model.tsx": "export default () => null" } },
    }), s);
    const { id, draftHash } = await created.json() as ArtifactMeta;
    const post = (body: object, headers = owner) => publishArtifact(req("POST", "/", { headers, body }), s, id);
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
    expect((await post({ visibility: "public" }, other)).status).toBe(404);
    const published = await post({ title: "Turnout", description: "Test model", visibility: "public", icon });
    expect(await published.json()).toMatchObject({
      title: "Turnout", publishedHash: draftHash, presentation: { description: "Test model", icon },
    });
    expect(await s.store.listPublicArtifacts()).toContainEqual(expect.objectContaining({
      id, title: "Turnout", author: "Dev User", presentation: { description: "Test model", icon },
    }));
    expect((await post({ icon: null }, other)).status).toBe(403);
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
    const res = await createArtifact(req("POST", "/x", { headers: owner, body: { title: "Secret" } }), s);
    const { id, visibility } = (await res.json()) as ArtifactMeta;
    expect(visibility).toBe("private");

    expect((await getArtifact(req("GET", "/x"), s, id)).status).toBe(404);
    expect((await getArtifact(req("GET", "/x", { headers: other }), s, id)).status).toBe(404);
    expect((await getArtifact(req("GET", "/x", { headers: owner }), s, id)).status).toBe(200);
        // Same 404 as a nonexistent id.
    const missing = await getArtifact(req("GET", "/x"), s, "doesnotexist");
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe("not_found");

    const files = { files: { "model.tsx": "x" } };
    expect((await putFiles(req("PUT", "/x", { headers: other, body: files }), s, id)).status).toBe(404);

    const pub = await createArtifact(req("POST", "/x", { headers: owner, body: { visibility: "unlisted" } }), s);
    const pubId = ((await pub.json()) as ArtifactMeta).id;
    expect((await getArtifact(req("GET", "/x"), s, pubId)).status).toBe(200);
    const forbidden = await putFiles(req("PUT", "/x", { headers: other, body: files }), s, pubId);
    expect(forbidden.status).toBe(403);
    expect((await publishArtifact(req("POST", "/x", { headers: other }), s, pubId)).status).toBe(403);
  });

  it("validates input", async () => {
    const res = await createArtifact(req("POST", "/x", { headers: owner, body: {} }), s);
    const { id } = (await res.json()) as ArtifactMeta;
    const put = (body: unknown) => putFiles(req("PUT", "/x", { headers: owner, body }), s, id);

    const traversal = await put({ files: { "model.tsx": "x", "../x": "y" } });
    expect(traversal.status).toBe(400);
    expect(await errorCode(traversal)).toBe("invalid_path");
    expect(await errorCode(await put({ files: {} }))).toBe("invalid_files");
    expect(await errorCode(await put({ files: { "other.ts": "x" } }))).toBe("missing_entry");
    expect(await errorCode(await put({ files: { "model.tsx": "x".repeat(256 * 1024 + 1) } }))).toBe("too_large");

    // Nothing to publish yet.
    expect(await errorCode(await publishArtifact(req("POST", "/x", { headers: owner }), s, id))).toBe("no_revision");
    const badHash = await publishArtifact(req("POST", "/x", { headers: owner, body: { hash: "f00" } }), s, id);
    expect(badHash.status).toBe(404);

    // Bad create input leaves no artifact behind.
    const before = (await s.store.listArtifactsByOwner(devUserId)).length;
    const bad = await createArtifact(req("POST", "/x", { headers: owner, body: { files: { "/abs": "x" } } }), s);
    expect(bad.status).toBe(400);
    const tooLong = await createArtifact(req("POST", "/x", { headers: owner, body: { description: "x".repeat(241) } }), s);
    expect(tooLong.status).toBe(400);
    expect((await s.store.listArtifactsByOwner(devUserId)).length).toBe(before);
    expect(await errorCode(await createArtifact(req("POST", "/x", { headers: owner, body: { visibility: "x" } }), s))).toBe(
      "invalid_visibility",
    );
    const notJson = new Request(`${ORIGIN}/x`, { method: "POST", headers: owner, body: "{" });
    expect(await errorCode(await createArtifact(notJson, s))).toBe("invalid_json");
  });

  it("requires auth", async () => {
    const res = await createArtifact(req("POST", "/x", { body: {} }), s);
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe("unauthorized");
    // Tokens are never accepted, and never fall back to a valid cookie.
    for (const headers of [{ authorization: "Bearer mdl_key" }, { ...owner, authorization: "Bearer mdl_key" }]) {
      expect((await createArtifact(req("POST", "/x", { headers, body: {} }), s)).status).toBe(401);
    }
  });

  it("rejects cross-origin cookie writes (CSRF) but not same-origin", async () => {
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
      (await devSignIn(req("POST", "/x", { headers: { origin: "https://evil.example" }, body: {} }), s)).status,
    ).toBe(403);

    expect((await createArtifact(req("POST", "/x", { headers: { cookie, origin: ORIGIN }, body: {} }), s)).status).toBe(201);
    // No Origin (e.g. curl) is allowed.
    expect((await createArtifact(req("POST", "/x", { headers: { cookie }, body: {} }), s)).status).toBe(201);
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
