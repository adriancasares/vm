import { expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import { devSignIn } from "../app/server/api/dev";
import { mcp } from "../app/server/api/mcp";
import { notebookAccess } from "../app/server/api/notebook-access";
import { requestRun } from "../app/server/api/request-run";
import { createServices, type BlobBucket } from "../app/server/services";
import { executionStore } from "../app/server/store/execution";
import { migrateToLatest } from "../app/server/store/migrations";
import { notebooks } from "../app/server/store/notebooks";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
it.each(Object.entries(dialects))("limits notebook MCP tools by scope, worker and document on %s", async (_, createDb) => {
  const db = createDb();
  try {
    await migrateToLatest(db);
    const bucket = {
      async get(key: string) {
        expect(key).toBe("test/results");
        return { arrayBuffer: async () => new Uint8Array(arrow({ votes: [1, 2] })).buffer };
      },
    } as BlobBucket;
    const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, bucket);
    async function login(userId: string) {
      const res = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId }) }), s);
      const cookie = res.headers.getSetCookie().map(item => item.split(";")[0]).join("; ");
      return { cookie, id: (await res.json() as { user: { id: string } }).user.id };
    }
    const owner = await login("owner");
    const other = await login("other");
    const entry = "test.notebook.md";
    const source = { title: "Test", entry, files: { [entry]: '```sql id="results"\nSELECT 1\n```' } };
    const store = notebooks(db, owner.id);
    const first = await store.save(source);
    const second = await store.save(source);
    const queue = executionStore(db);
    const { worker, token: workerToken } = await queue.register(owner.id, "Worker");
    const stranger = await queue.register(other.id, "Stranger");
    const grant = (scopes: string[], workerId?: string, cookie = owner.cookie) =>
      notebookAccess(new Request(origin, { headers: { cookie }, method: "POST",
        body: JSON.stringify({ scopes, workerId }) }), s, first.id);
    const read = "notebook:read";
    const full = [read, "notebook:edit", "run:request", "run:read"];
    expect((await grant([read], undefined, other.cookie)).status).toBe(404);
    expect((await grant(full)).status).toBe(400);
    expect((await grant(full, stranger.worker.id)).status).toBe(404);
    expect((await grant([read, "artifact:publish"])).status).toBe(400);
    const reader = await (await grant([read])).json() as { token: string };
    const { token, expires } = await (await grant(full, worker.id)).json() as { token: string; expires: number };
    expect(expires).toBeGreaterThan(Date.now());
    const rpc = (token: string, name?: string, args: object = {}) => mcp(new Request(origin + "/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer " + token },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: name ? "tools/call" : "tools/list",
        params: name ? { name, arguments: args } : {} }),
    }), s);
    expect((await rpc(workerToken)).status).toBe(401);
    expect(await (await rpc(reader.token)).json()).toMatchObject({ result: { tools: [{ name: "read_notebook" }] } });
    expect(await (await rpc(reader.token, "save_notebook")).text()).toContain("save_notebook");
    const call = async (name: string, args?: object) => {
      const res = await rpc(token, name, args);
      expect(res.status).toBe(200);
      const body = await res.json() as { result: { content: { text: string }[] } };
      return JSON.parse(body.result.content[0].text);
    };
    expect(await call("read_notebook")).toEqual(first);
    const files = { "helper.py": "print(1)" };
    expect(await call("save_notebook", { revision: "1", files })).toEqual({ id: first.id, revision: "2" });
    expect((await store.read(first.id)).files).toEqual({ ...first.files, ...files });
    expect(await call("save_notebook", { revision: "1", files })).toMatchObject({ code: "draft_conflict" });
    const run = await call("request_run", { revision: "2", target: "results" });
    expect(run.status).toBe("queued");
    const device = (await queue.authenticate(workerToken))!;
    const job = (await queue.claim(device))!;
    expect(job.id).toEqual(run.id);
    await queue.finish(device, job.id, job.lease, { prefix: "test/", outputs: ["results"] });
    const unrelated = await requestRun(s, owner.id, second.id, { workerId: worker.id, revision: second.revision });
    expect(await call("read_run", { id: unrelated.id })).toMatchObject({ code: "not_found" });
    expect(await call("read_run", { id: run.id, output: "results" }))
      .toEqual({ columns: ["votes"], rows: [{ votes: 1 }, { votes: 2 }], total: 2 });
    expect(await call("read_run")).toMatchObject([{ id: run.id, status: "completed" }]);

    // Editing and running a notebook is not permission to add private files
    // from elsewhere in the account, even if the agent knows the file ID.
    const upload = await s.store.datasets.reserve(owner.id, { name: "private.csv", rows: 1, columns: 1, bytes: 10 });
    await s.store.datasets.finish(owner.id, upload!);
    const withInput = '```input id="private_table" ref="files/' + upload + '@1"\n```\n\n' + first.files[entry];
    expect(await call("save_notebook", { revision: "2", files: { [entry]: withInput } })).toMatchObject({ code: "forbidden" });
    expect(await store.head(first.id)).toBe("2");
    const attached = await store.save({ ...source, files: { [entry]: withInput } }, { id: first.id, revision: "2" });
    const revised = attached.files[entry].replace("SELECT 1", "SELECT 2");
    expect(await call("save_notebook", { revision: attached.revision, files: { [entry]: revised } }))
      .toEqual({ id: first.id, revision: "4" });

    await db.updateTable("notebook_access").set({ expires: Date.now() }).where("worker_id", "is", null).execute();
    expect((await rpc(reader.token)).status).toBe(401);
    expect((await notebookAccess(new Request(origin, { method: "DELETE", headers: { cookie: owner.cookie } }), s, first.id)).status).toBe(204);
    expect((await rpc(token)).status).toBe(401);
  } finally { await db.destroy(); }
});
