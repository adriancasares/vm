import { createHash } from "node:crypto";
import type { CliReview, CliReceipt } from "@models/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import { cliApi } from "../app/server/api/cli";
import { devSignIn } from "../app/server/api/dev";
import { library } from "../app/server/library";
import { publicationApi } from "../app/server/api/publications";
import { createServices } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const table = arrow({ id: ["01"], votes: [100] });
const sha256 = createHash("sha256").update(table).digest("hex");
const entry = "test.notebook.md";
const input = '```input id="votes" ref="local/data.csv"\n```';
const sql = '\n\n```sql id="totals" inputs=["votes"]\nselect * from votes\n```';
const view = '\n\n```tsx id="map" inputs=["votes"]\nimport { selectedTable } from "@models/data";\n' +
  'import { typography } from "@models/ui";\nconst t = await selectedTable();\nexport default () => <b style={typography.value}>{t?.total}</b>\n```';

function review(kind: CliReview["kind"]): CliReview {
  const notebook = kind === "notebook";
  const tables = (notebook ? ["votes", "totals"] : ["votes"]).map(name => ({ name, bytes: table.byteLength, sha256 }));
  return { title: "Local election", id: "review", kind, mode: notebook ? "full" : "presentation", visibility: "unlisted",
    source: { entry, files: { [entry]: input + (notebook ? sql : "") + (kind === "dataset" ? "" : view) } },
    target: notebook ? undefined : kind === "dataset" ? "votes" : "map",
    tables, totalBytes: table.byteLength * tables.length, warnings: [], excluded: [] };
}

describe.each(Object.entries(dialects))("local publication on %s", (_, createDb) => {
  const db = createDb();
  const files = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://127.0.0.1:8788" }, db, {
    async get(key) { const data = files.get(key); return data ? { arrayBuffer: async () => data } : null; },
    async put(key, value) { files.set(key, typeof value === "string" ? new TextEncoder().encode(value).buffer : value); },
    async head(key) { return files.has(key) || null; },
    async delete(key) { files.delete(key); },
  });
  const login = async (userId: string) => {
    const r = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId }) }), s);
    const cookie = r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    return { cookie, id: (await r.json() as { user: { id: string } }).user.id };
  };
  let alice: Awaited<ReturnType<typeof login>>, bob: typeof alice;
  beforeAll(async () => {
    await migrateToLatest(db);
    alice = await login("cli-a");
    bob = await login("cli-b");
  });
  afterAll(() => db.destroy());
  const post = (op: string, payload: object, cookie = alice.cookie, from = origin) =>
    cliApi(new Request(origin, { method: "POST", headers: { cookie, origin: from }, body: JSON.stringify(payload) }), s, op);
  const put = (plan: string, name: string, cookie = alice.cookie) => cliApi(new Request(origin +
    "/?plan=" + plan + "&name=" + name + "&offset=0", { method: "PUT", headers: { cookie, origin }, body: table.slice().buffer }), s, "part");
  const start = (r: CliReview, base?: CliReceipt) => post("plan", { account: alice.id, review: r, base });
  async function plan(r: CliReview, base?: CliReceipt) {
    const response = await start(r, base);
    expect(response.status).toBe(200);
    return await response.json() as { plan: string; parts: { name: string }[] };
  }
  async function finish(token: string) {
    const response = await post("finalize", { plan: token });
    expect(response.status).toBe(200);
    return await response.json() as CliReceipt;
  }

  it("requires the same signed-in account throughout and refuses extra files or wrong outputs", async () => {
    const r = review("notebook");
    expect((await post("plan", {}, "")).status).toBe(401);
    expect((await post("plan", {}, alice.cookie, "https://other.test")).status).toBe(403);
    expect((await post("plan", { account: bob.id, review: r })).status).toBe(409);
    expect((await start({ ...r, tables: r.tables.slice(1) })).status).toBe(400);
    r.source.files["hidden.sql"] = "do not publish";
    expect((await start(r)).status).toBe(400);
    delete r.source.files["hidden.sql"];
    const pending = await plan(r);
    expect(pending.parts.length).toBe(1);
    expect((await put(pending.plan, "totals", bob.cookie)).status).toBe(404);
    expect((await put(pending.plan, "unknown")).status).toBe(400);
    expect((await post("finalize", { plan: pending.plan }, bob.cookie)).status).toBe(404);
    expect((await post("finalize", { plan: pending.plan })).status).toBe(400);
    expect(await db.selectFrom("publication").select("id").execute()).toEqual([]);
  });

  it("publishes a snapshot and rejects stale updates", async () => {
    const r = review("notebook");
    r.verified = true;
    const { plan: token, parts } = await plan(r);
    for (const part of parts) expect((await put(token, part.name)).status).toBe(204);
    const first = await finish(token);
    expect(await finish(token)).toEqual(first);
    expect(first.url).toBe("/m/local-election-" + first.id);
    expect(await library(s, alice.id)).toContainEqual(expect.objectContaining({ id: first.id, owned: true }));
    const destinations = (cookie: string) => cliApi(new Request(origin + "/?id=" + first.id, { headers: { cookie } }), s, "destinations");
    expect(await (await destinations(bob.cookie)).json()).toEqual([]);
    expect(await (await destinations(alice.cookie)).json()).toMatchObject([{
      ...first, title: r.title, visibility: r.visibility, manifest: { mode: "full", verified: true,
        files: { [entry]: createHash("sha256").update(r.source.files[entry]).digest("hex") },
        tables: { votes: sha256, totals: sha256 } },
    }]);
    const res = await publicationApi(new Request(origin), s, first.id);
    expect(await res.json()).toMatchObject({ tableBytes: { votes: table.length, totals: table.length } });
    const next = await plan(r, first);
    expect(next.parts).toEqual([]);
    const updated = await finish(next.plan);
    expect(updated).toMatchObject({ notebookId: first.notebookId, id: first.id, version: 2, revision: "2" });
    expect((await start(r, first)).status).toBe(409);
    expect((await post("plan", { account: bob.id, review: r, base: updated }, bob.cookie)).status).toBe(404);
    const ownerView = await publicationApi(new Request(origin, { headers: { cookie: alice.cookie } }), s, first.id);
    const snapshot = await ownerView.json();
    expect(snapshot).toMatchObject({ local: true });
    expect(snapshot).not.toHaveProperty("manifest");
  });

  it.each(["artifact", "dataset"] as const)("opens on a %s while sharing the full notebook or just that result", async kind => {
    const full = { ...review("notebook"), kind, target: kind === "artifact" ? "map" : "totals" };
    expect((await start({ ...full, tables: full.tables.slice(0, 1) })).status).toBe(400);
    const upload = await plan(full);
    for (const part of upload.parts) expect((await put(upload.plan, part.name)).status).toBe(204);
    const first = await finish(upload.plan);
    const read = async () => (await publicationApi(new Request(origin), s, first.id)).json();
    const snapshot = await read();
    expect(snapshot).toMatchObject({ kind, sharing: "full", primary: kind === "artifact" ? "votes" : "totals",
      tables: ["votes", "totals"] });
    expect(JSON.stringify(snapshot)).toContain("select * from votes");
    const minimal = review(kind);
    if (kind === "dataset") {
      minimal.source.files[entry] = input.replace('"votes"', '"totals"');
      minimal.target = minimal.tables[0].name = "totals";
    }
    const second = await finish((await plan(minimal, first)).plan);
    expect(second.url).toBe(first.url);
    const projected = await read();
    expect(projected).toMatchObject({ kind, sharing: "final", tables: ["result"] });
    expect(JSON.stringify(projected)).not.toContain("select * from votes");
    const third = await finish((await plan(full, second)).plan);
    expect(third.url).toBe(first.url);
    expect(await read()).toMatchObject({ kind, sharing: "full", tables: ["votes", "totals"] });
  });

  it.each(["artifact", "dataset"] as const)("creates a private native %s and allows an owner update", async kind => {
    const r = review(kind);
    r.visibility = "private";
    const upload = await plan(r);
    for (const part of upload.parts) expect((await put(upload.plan, part.name)).status).toBe(204);
    const first = await finish(upload.plan);
    expect((await publicationApi(new Request(origin), s, first.id)).status).toBe(404);
    const owned = await publicationApi(new Request(origin, { headers: { cookie: alice.cookie } }), s, first.id);
    expect(await owned.json()).toMatchObject({ primary: "result", kind, tables: ["result"] });
    if (kind === "artifact") {
      expect((await s.store.getArtifact(first.id))?.publishedHash).toBeTruthy();
      const icon = { state: "TX", face: "Happy", color: "honey", hat: "Cowboy" };
      await db.updateTable("artifact").set({ presentation: JSON.stringify({ icon }) }).where("id", "=", first.id).execute();
      const request = new Request(origin + "/?id=" + first.id, { headers: { cookie: alice.cookie } });
      expect(await (await cliApi(request, s, "destinations")).json()).toMatchObject([{ id: first.id, icon }]);
      r.source.files[entry] = r.source.files[entry].replace("t?.total", "t?.total + 1");
    }
    r.visibility = "unlisted";
    const second = await finish((await plan(r, first)).plan);
    expect(second).toMatchObject({ id: first.id, version: 2 });
    expect((await publicationApi(new Request(origin), s, first.id)).status).toBe(200);
  });

  it.each(["notebook", "artifact", "dataset"] as const)("updates an early CLI %s that was bound to a hosted draft", async kind => {
    const r = review(kind);
    const upload = await plan(r);
    for (const part of upload.parts) await put(upload.plan, part.name);
    const first = await finish(upload.plan);
    await db.updateTable("publication").set({ notebook_id: first.notebookId }).where("id", "=", first.id).execute();
    await db.updateTable("publication_release").set({ revision: "7" }).where("publication_id", "=", first.id).execute();
    const destination = async () => (await (await cliApi(new Request(origin + "/?id=" + first.id,
      { headers: { cookie: alice.cookie } }), s, "destinations")).json() as CliReceipt[])[0];
    const legacy = await destination();
    expect(legacy).toMatchObject({ notebookId: first.notebookId, revision: "7", version: 1 });
    const { notebookId, id, revision, version, url } = legacy;
    expect((await start(r, { notebookId, id, revision, url, version: 2 })).status).toBe(409);
    const second = await finish((await plan(r, { notebookId, id, revision, url, version })).plan);
    expect(second).toMatchObject({ id, notebookId, version: 2, revision: "2" });
    expect(await destination()).toMatchObject({ revision: "2" });
    const row = await db.selectFrom("publication").select("notebook_id").where("id", "=", id).executeTakeFirstOrThrow();
    expect(row.notebook_id).toBe("local:" + notebookId);
    expect((await finish((await plan(r, second)).plan)).version).toBe(3);
  });
});
