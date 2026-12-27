import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSignIn } from "../app/server/api/dev";
import { advance, publicationById, type Snapshot } from "../app/server/publications";
import { gitPack, gitRefs } from "../app/server/release-git";
import { createServices } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const entry = "swing.notebook.md";
const notebook = '```input id="votes" ref="frozen/nWzrqDDnel8u@1"\n```\n\n```sql id="totals" src="./sql/totals.sql" inputs=["votes"]\n```\n';
// "sql-notes.sql" sorts before the "sql" folder in Git, but after it by name.
const source = { entry, files: { [entry]: notebook, "sql/totals.sql": "select 1", "sql-notes.sql": "select 1", "sql/é.sql": "é" } };

// Drive the real Git client over HTTP.
describe.each(Object.entries(dialects))("cloning releases on %s", (_, createDb) => {
  const db = createDb();
  const objects = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {
    async get(key) { const bytes = objects.get(key); return bytes ? { arrayBuffer: async () => bytes } : null; },
    async head(key) { return objects.has(key) || null; },
    async put() {},
    async delete() {},
  });
  const votes = crypto.getRandomValues(new Uint8Array(60_000));
  let owner: string, dir: string, server: Server, base: string, encodings: (string | undefined)[] = [];
  beforeAll(async () => {
    await migrateToLatest(db);
    const r = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId: "owner" }) }), s);
    owner = (await r.json() as { user: { id: string } }).user.id;
    objects.set("votes", votes.buffer);
    objects.set("totals", votes.buffer);
    dir = mkdtempSync(join(tmpdir(), "clone-"));
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const url = new URL(req.url!, origin);
      const [, , segment, ...rest] = url.pathname.split("/");
      if (req.method === "POST") encodings.push(req.headers["content-encoding"]);
      const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>,
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
      const response = await (rest.join("/") === "info/refs" ? gitRefs : gitPack)(request, s, segment);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/m/";
  });
  afterAll(async () => {
    server.close();
    rmSync(dir, { recursive: true });
    await db.destroy();
  });

  async function git(...args: string[]) {
    const { stdout } = await promisify(execFile)("git", args, { cwd: dir, env: { ...process.env,
      GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
    return stdout.trim();
  }
  async function release(id: string, changes: Partial<Snapshot> = {}) {
    const p = await publicationById(s, id) ?? await db.insertInto("publication").values({
      id, title: "Swing", owner_id: owner, notebook_id: "local:abc", kind: "notebook", uid: null, output: null,
      description: "", version: 0, sharing: "full", visibility: "private", updated_at: Date.now(),
    }).returningAll().executeTakeFirstOrThrow();
    await advance(s, p, "1", { source, tables: { votes: "votes", totals: "totals" },
      visibility: "unlisted", sharing: "full", ...changes });
  }

  it.each([[], ["--depth", "1"], ["-c", "protocol.version=0"]])("clones a valid repository (%s %s)", async (...options) => {
    const id = "aaaaaaaaaaaa", to = "clone" + options.join("");
    if (!await publicationById(s, id)) await release(id);
    await git("clone", "-q", ...options, base + "swing-" + id + ".git", to);
    await git("-C", to, "fsck", "--strict");
    expect(await git("-C", to, "status", "--porcelain")).toBe("");
    expect(await git("-C", to, "log", "--format=%an %s", "main")).toBe("Voter Models Swing v1");
    expect(readFileSync(join(dir, to, "data/votes.arrow")).equals(votes)).toBe(true);
    expect(readFileSync(join(dir, to, "results/totals.arrow")).equals(votes)).toBe(true);
    expect(readFileSync(join(dir, to, "sql/é.sql"), "utf8")).toBe("é");
    expect(readFileSync(join(dir, to, entry), "utf8")).toContain("local/data/votes.arrow");
  });

  it("fetches a new release into a clone with its own long history", async () => {
    const id = "bbbbbbbbbbbb";
    await release(id);
    await git("clone", "-q", base + id, "work");
    // Enough commits for Git to compress its request and negotiate in rounds.
    for (let i = 0; i < 80; i++) {
      await git("-C", "work", "-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-q", "--allow-empty", "-m", "Edit " + i);
    }
    expect(await git("-C", "work", "fetch")).toBe("");
    await release(id, { source: { entry, files: { ...source.files, "sql/totals.sql": "select 2" } } });
    encodings = [];
    await git("-C", "work", "fetch", "-q");
    expect(encodings).toContain("gzip");
    await git("-C", "work", "reset", "-q", "--hard", "origin/main");
    expect(await git("-C", "work", "log", "--format=%s")).toBe("Swing v2");
    expect(readFileSync(join(dir, "work/sql/totals.sql"), "utf8")).toBe("select 2");
    await git("-C", "work", "fsck", "--strict");
  }, 20_000);

  it("refuses private releases, pushes and malformed or outdated requests", async () => {
    await release("cccccccccccc", { visibility: "private" });
    await expect(git("clone", "-q", base + "cccccccccccc.git", "no")).rejects.toThrow("not found");
    await release("dddddddddddd");
    await git("clone", "-q", base + "dddddddddddd.git", "push");
    writeFileSync(join(dir, "push/new.txt"), "x");
    await expect(git("-C", "push", "push", "origin", "main:other")).rejects.toThrow("403");
    const post = (body: string) => gitPack(new Request(base, { method: "POST", body }), s, "dddddddddddd.git");
    expect((await post("zzzz")).status).toBe(400);
    expect((await post("00ffwant")).status).toBe(400);
    expect(await (await post("0032want " + "0".repeat(40) + "\n00000009done\n")).text()).toContain("ERR ");
  });
});
