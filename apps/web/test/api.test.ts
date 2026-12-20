import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { artifactFrameUrl } from "../app/lib/urls";
import type { ArtifactMeta, Revision } from "@models/protocol";
import { createArtifact, getArtifact, getThumbnail, publishArtifact, putFiles, r2Key } from "../app/server/api/artifacts";
import { devSignIn } from "../app/server/api/dev";
import { createApiKey } from "../app/server/api/keys";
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
    return value instanceof ArrayBuffer ? { arrayBuffer: async () => value } : null;
  }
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

    const keyRes = await createApiKey(req("POST", "/api/v1/keys", { headers: { cookie, origin: ORIGIN }, body: {} }), s);
    expect(keyRes.status).toBe(201);
    const { key } = (await keyRes.json()) as { key: string };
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

  it("create → save → publish → get, with only a bearer key", async () => {
    const created = await createArtifact(
      req("POST", "/api/v1/artifacts", {
        headers: bearer,
        body: { title: "Swing", visibility: "public", files: { "model.tsx": "export default () => null" } },
      }),
      s,
    );
    expect(created.status).toBe(201);
    const meta = (await created.json()) as ArtifactMeta;
    expect(meta).toMatchObject({ title: "Swing", visibility: "public", entry: "model.tsx", files: ["model.tsx"] });
    expect(meta.draftHash).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.publishedHash).toBeNull();

    const saved = await putFiles(
      req("PUT", `/api/v1/artifacts/${meta.id}/files`, {
        headers: bearer,
        body: { files: { "model.tsx": "export default () => 1", "lib/util.ts": "export {}" }, message: "v2" },
      }),
      s,
      meta.id,
    );
    expect(saved.status).toBe(200);
    const { hash, artifact } = (await saved.json()) as { hash: string; artifact: ArtifactMeta };
    expect(artifact.draftHash).toBe(hash);
    expect(hash).not.toBe(meta.draftHash);

    const r2 = bucket.objects.get(r2Key(meta.id, hash, "lib/util.ts"));
    expect(r2).toEqual({ value: "export {}", contentType: "text/typescript; charset=utf-8" });
    expect(bucket.objects.has(r2Key(meta.id, meta.draftHash!, "model.tsx"))).toBe(true);

    const published = await publishArtifact(
      req("POST", `/api/v1/artifacts/${meta.id}/publish`, { headers: bearer }),
      s,
      meta.id,
    );
    expect(published.status).toBe(200);
    expect(((await published.json()) as ArtifactMeta).publishedHash).toBe(hash);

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

  it("publishes the card and revision together and checks image visibility on every read", async () => {
    const created = await createArtifact(req("POST", "/", {
      headers: bearer, body: { files: { "model.tsx": "example" } },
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
