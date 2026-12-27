import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseNotebook } from "@models/notebook";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSignIn } from "../app/server/api/dev";
import { bundled } from "../app/server/catalog";
import { advance, publicationById, type Snapshot } from "../app/server/publications";
import { releaseArchive } from "../app/server/release-archive";
import { createServices } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const entry = "swing.notebook.md";
const source = { entry, files: {
  [entry]: '# Swing\n\n```input id="votes" ref="frozen/nWzrqDDnel8u@1"\n```\n\n```sql id="totals" src="./sql/totals.sql" inputs=["votes"]\n```\n',
  "sql/totals.sql": "select * from votes",
} };

async function extract(response: Response) {
  expect(response.status).toBe(200);
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  try {
    // Use the system tar, as the documented command does.
    execFileSync("tar", ["xz", "-C", dir], { input: Buffer.from(await response.arrayBuffer()) });
    return Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
      .map(f => join(f.parentPath, f.name)).map(f => [f.slice(dir.length + 1).normalize(), readFileSync(f)]));
  } finally { rmSync(dir, { recursive: true }); }
}

describe.each(Object.entries(dialects))("release archives on %s", (_, createDb) => {
  const db = createDb();
  const objects = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {
    async get(key) { const bytes = objects.get(key); return bytes ? { arrayBuffer: async () => bytes } : null; },
    async head(key) { return objects.has(key) || null; },
    async put() {},
    async delete() {},
  });
  // Cross a tar block boundary and cover an exact multiple of it.
  const votes = crypto.getRandomValues(new Uint8Array(1300));
  const totals = crypto.getRandomValues(new Uint8Array(1024));
  let cookie: string, owner: string;
  beforeAll(async () => {
    await migrateToLatest(db);
    const r = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId: "owner" }) }), s);
    cookie = r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    owner = (await r.json() as { user: { id: string } }).user.id;
    objects.set("votes", votes.buffer);
    objects.set("totals", totals.buffer);
  });
  afterAll(() => db.destroy());

  async function release(id: string, title: string, changes: Partial<Snapshot> = {}) {
    const p = await publicationById(s, id) ?? await db.insertInto("publication").values({
      id, title, owner_id: owner, notebook_id: "local:abc", kind: "notebook", uid: null, output: null,
      description: "", version: 0, sharing: "full", visibility: "private", updated_at: Date.now(),
    }).returningAll().executeTakeFirstOrThrow();
    await advance(s, p, "1", { source, tables: { votes: "votes", totals: "totals" },
      visibility: "public", sharing: "full", ...changes });
  }
  const get = (segment: string, headers = {}, method = "GET") =>
    releaseArchive(new Request(origin + "/m/" + segment, { headers, method }), s, segment.split("?")[0]);

  it("extracts a folder whose inputs point at the included tables", async () => {
    await release("aaaaaaaaaaaa", "County swing");
    const root = "county-swing-aaaaaaaaaaaa/";
    const files = await extract(await get("stale-title-aaaaaaaaaaaa.tar.gz"));
    expect(Object.keys(files).sort()).toEqual([root + "data/votes.arrow", root + "results/totals.arrow",
      root + "sql/totals.sql", root + entry]);
    expect(files[root + "data/votes.arrow"].equals(votes)).toBe(true);
    expect(files[root + "results/totals.arrow"].equals(totals)).toBe(true);
    expect(files[root + "sql/totals.sql"].toString()).toBe("select * from votes");
    expect(parseNotebook(files[root + entry].toString()).inputs).toEqual({ votes: "local/data/votes.arrow" });
    const head = await get("aaaaaaaaaaaa.tar.gz", {}, "HEAD");
    expect([head.status, await head.text()]).toEqual([200, ""]);
  });

  it("follows page access, including earlier private versions", async () => {
    const id = "bbbbbbbbbbbb";
    await release(id, "Draft", { visibility: "private" });
    expect((await get(id + ".tar.gz")).status).toBe(404);
    await extract(await get(id + ".tar.gz", { cookie }));
    await release(id, "Draft", { visibility: "unlisted" });
    await extract(await get(id + ".tar.gz"));
    expect((await get(id + ".tar.gz?version=1")).status).toBe(404);
    await extract(await get(id + ".tar.gz?version=1", { cookie }));
    expect((await get("cccccccccccc.tar.gz")).status).toBe(404);
  });

  it("handles long titles in any script", async () => {
    await release("dddddddddddd", "選挙é".repeat(50));
    const names = Object.keys(await extract(await get("dddddddddddd.tar.gz")));
    expect(names).toHaveLength(4);
    for (const name of names) expect(name).toMatch(/^選挙é.*-dddddddddddd\//);
  });

  it("reports a missing table before sending anything", async () => {
    await release("eeeeeeeeeeee", "Gone", { tables: { votes: "deleted" } });
    expect((await get("eeeeeeeeeeee.tar.gz")).status).toBe(404);
  });

  it("includes tables of bundled datasets", async () => {
    const id = [...bundled.keys()][0];
    const files = await extract(await get(id + ".tar.gz"));
    expect(Object.entries(files).some(([name, bytes]) => name.endsWith(".arrow") && bytes.toString("latin1", 0, 6) === "ARROW1")).toBe(true);
  });
});
