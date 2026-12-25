import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import { connectAccount } from "../app/server/api/connections";
import { devSignIn } from "../app/server/api/dev";
import { listKeys } from "../app/server/api/keys";
import { mcp } from "../app/server/api/mcp";
import { consent, exchange } from "../app/server/api/oauth";
import { createServices, type BlobBucket } from "../app/server/services";
import { executionStore } from "../app/server/store/execution";
import { migrateToLatest } from "../app/server/store/migrations";
import { notebooks } from "../app/server/store/notebooks";
import { dialects } from "./dialects";

const origin = "https://models.example";
const resource = origin + "/mcp";
const entry = "clusters.notebook.md";
const example = Object.fromEntries([entry, "cluster.py", "features.sql", "map.tsx"]
  .map(path => [path, readFileSync("../../examples/notebooks/county-clusters/" + path, "utf8")]));
const notebookTools = ["create_notebook", "edit_notebook_file", "list_notebooks", "open_notebook",
  "read_notebook_file", "read_notebook_run", "run_notebook", "write_notebook_file"];

async function setup(createDb: (typeof dialects)[keyof typeof dialects]) {
  const db = createDb();
  await migrateToLatest(db);
  const blobs = new Map<string, Uint8Array>();
  const bucket = { async get(key: string) {
    const value = blobs.get(key);
    return value ? { arrayBuffer: async () => new Uint8Array(value).buffer } : null;
  } } as BlobBucket;
  // Sign-in stays local. OAuth and links use the public HTTPS origin.
  const local = createServices({ BETTER_AUTH_URL: "http://localhost:2700", USERCONTENT_ORIGIN: "http://localhost:8788" }, db, bucket);
  const s = { ...local, auth: local.auth, env: { ...local.env, BETTER_AUTH_URL: origin } };
  async function login(userId: string) {
    const res = await devSignIn(new Request("http://localhost:2700", { method: "POST", body: JSON.stringify({ userId }) }), local);
    return (await res.json() as { user: { id: string } }).user.id;
  }
  const rpc = async (token: string, method: string, params: object = {}) => {
    const res = await mcp(new Request(resource, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer " + token },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }), s);
    expect(res.status).toBe(200);
    return (await res.json() as { result: any }).result;
  };
  const connect = async (owner: string, allowed: boolean) => {
    const { access_token: token } = await connectAccount(s, owner, "client", "Claude", resource, allowed);
    return {
      tools: async () => (await rpc(token, "tools/list")).tools.map((t: { name: string }) => t.name) as string[],
      call: async (name: string, args: object = {}) =>
        JSON.parse((await rpc(token, "tools/call", { name, arguments: args })).content[0].text),
    };
  };
  return { db, s, local, blobs, login, connect };
}

it.each(Object.entries(dialects))("edits and runs notebooks over an account connection on %s", async (_, createDb) => {
  const { db, blobs, login, connect } = await setup(createDb);
  try {
    const owner = await login("owner");
    const { tools, call } = await connect(owner, true);
    expect(await tools()).toEqual(expect.arrayContaining([...notebookTools, "list_models"]));
    // Connections approved before notebooks existed keep their original access.
    const models = await (await connect(owner, false)).tools();
    expect(models).toContain("list_models");
    expect(models.filter(name => notebookTools.includes(name))).toEqual([]);

    const made = await call("create_notebook", { title: "Clusters", files: example });
    expect(made).toMatchObject({ entry, errors: [], stale: [], url: origin + "/notebook/" + made.id });
    expect((await call("create_notebook", { title: "None", files: { "a.py": "" } })).code).toBe("invalid_request");
    expect((await call("list_notebooks")).notebooks).toEqual([{ id: made.id, title: "Clusters", url: made.url }]);
    const stranger = await connect(await login("other"), true);
    expect((await stranger.call("list_notebooks")).notebooks).toEqual([]);
    for (const [name, args] of [["open_notebook", {}], ["read_notebook_file", { path: entry }], ["run_notebook", {}],
      ["edit_notebook_file", { path: entry, old: "a", new: "b" }], ["write_notebook_file", { path: "x.py", content: "" }]] as const) {
      expect((await stranger.call(name, { notebook: made.id, ...args })).code).toBe("not_found");
    }

    const notebook = made.url;
    const opened = await call("open_notebook", { notebook });
    expect(await call("open_notebook", { notebook: origin + "/notebooks/" + made.id })).toMatchObject({ url: made.url });
    expect(opened.cells.map((c: any) => [c.id, c.status])).toEqual(
      [["features", "uncomputed"], ["clusters", "uncomputed"], ["map", "uncomputed"]]);
    expect((await call("open_notebook", { notebook: "https://elsewhere.example/notebook/" + made.id })).code).toBe("invalid_request");

    expect((await call("run_notebook", { notebook })).code).toBe("no_worker");
    const queue = executionStore(db);
    const { token } = await queue.register(owner, "Laptop");
    const device = (await queue.authenticate(token))!;
    const running = call("run_notebook", { notebook, cell: "clusters" });
    let job;
    while (!(job = await queue.claim(device))) await new Promise(r => setTimeout(r, 20));
    expect(await call("read_notebook_run", { notebook, run: job.id, wait: 0 })).toMatchObject({ status: "running" });
    blobs.set("r/features", arrow({ id: ["01"] }));
    blobs.set("r/clusters", arrow({ cluster: Array.from({ length: 60 }, (_, i) => i) }));
    await queue.finish(device, job.id, job.lease, { prefix: "r/", outputs: ["features", "clusters"] });
    const result = await running;
    expect(Object.keys(result.results)).toEqual(["clusters"]);
    expect(result.results.clusters).toMatchObject({ total: 60, nextOffset: 25 });
    expect(await call("read_notebook_run", { notebook, run: job.id, output: "clusters", offset: 58 }))
      .toEqual({ columns: ["cluster"], rows: [{ cluster: 58 }, { cluster: 59 }], total: 60, nextOffset: null });
    expect((await call("open_notebook", { notebook })).cells.map((c: any) => c.status)).toEqual(["current", "current", "current"]);

    const edit = (args: object) => call("edit_notebook_file", { notebook, path: "cluster.py", ...args });
    expect(await edit({ old: "n_clusters=6", new: "n_clusters=7" })).toMatchObject({ stale: ["clusters", "map"], errors: [] });
    expect((await edit({ old: "n_clusters=6", new: "n_clusters=8" })).code).toBe("no_match");
    expect((await edit({ old: "counties", new: "rows" })).code).toBe("ambiguous_match");
    const broken = await edit({ path: "map.tsx", old: "import { useState }", new: "import { useState" });
    expect(broken.errors).toEqual([{ cell: "map", message: expect.any(String) }]);
    // Drafts with an unfinished edit are saved and explained, as they are on the page.
    const missing = await edit({ path: entry, old: "./cluster.py", new: "./gone.py" });
    expect(missing.errors[0].message).toContain("gone.py");

    const store = notebooks(db, owner);
    const write = (args: object) => call("write_notebook_file", { notebook, ...args });
    const { hash } = await write({ path: "gone.py", content: "output(1)" });
    expect((await write({ path: "gone.py", content: "output(2)" })).code).toBe("file_changed");
    await write({ path: "gone.py", content: "output(2)", hash });
    expect((await store.read(made.id)).files["gone.py"]).toBe("output(2)");
    for (const path of ["../up.py", "__proto__"]) expect((await write({ path, content: "" })).code).toMatch(/^invalid/);

    // Saves that land together both survive.
    await Promise.all([edit({ old: "n_clusters=7", new: "n_clusters=4" }), edit({ path: "features.sql", old: "SELECT id", new: "SELECT  id" })]);
    const { files } = await store.read(made.id);
    expect(files["cluster.py"]).toContain("n_clusters=4");
    expect(files["features.sql"]).toContain("SELECT  id");
  } finally { await db.destroy(); }
});

it("grants notebooks only when the user approves them", async () => {
  const { db, s, local } = await setup(dialects.sqlite);
  try {
    const signIn = await devSignIn(new Request("http://localhost:2700", { method: "POST", body: JSON.stringify({ userId: "u" }) }), local);
    const cookie = signIn.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const { user } = await signIn.json() as { user: { id: string } };
    const client = { client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback" };
    const code_verifier = "v".repeat(48);
    const query = new URLSearchParams({ ...client, resource, response_type: "code", state: "state", code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(code_verifier).digest("base64url") });
    for (const extra of [{}, { notebooks: "yes" }] as Record<string, string>[]) {
      const approved = await consent(new Request(origin + "/oauth/authorize?" + query, { method: "POST", headers: { cookie, origin },
        body: new URLSearchParams({ decision: "allow", account: user.id, scope: "account", ...extra }) }), s);
      const code = new URL(approved.headers.get("location")!).searchParams.get("code")!;
      const res = await exchange(new Request(origin + "/oauth/token", { method: "POST",
        body: new URLSearchParams({ ...client, resource, code, code_verifier, grant_type: "authorization_code" }) }), s);
      expect(res.status).toBe(200);
    }
    const keys = await listKeys(new Request("http://localhost:2700", { headers: { cookie } }), local);
    expect(keys.map(key => [key.scope, key.notebooks]).sort()).toEqual([["account", false], ["account", true]]);
  } finally { await db.destroy(); }
});
