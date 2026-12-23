import type { Job, Run, RunPlan, WorkerInfo } from "@models/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readInput, uploadDataset } from "../app/server/api/datasets";
import { enqueue, runsApi, workersApi } from "../app/server/api/execution";
import { devSignIn } from "../app/server/api/dev";
import { checkInputs, requestRun, runApi } from "../app/server/api/request-run";
import { notebookApi } from "../app/server/api/notebooks";
import { notebooks } from "../app/server/store/notebooks";
import { advance, withdraw } from "../app/server/publications";
import { createServices } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const plan: RunPlan = {
  notebookId: "test", revision: "v1", inputs: {},
  steps: [{ id: "clusters", language: "python", code: "pass", inputs: {}, outputs: ["groups"] }],
};

// The HTTP service checks framing only. Stand in for opaque Arrow files.
const framed = (marker: number) =>
  Buffer.concat([Buffer.from("ARROW1"), Buffer.alloc(16, marker), Buffer.alloc(4), Buffer.from("ARROW1")]);
const outputs = (marker = 1) => ({ "clusters.groups": framed(marker).toString("base64") });

describe.each(Object.entries(dialects))("worker HTTP API on %s", (_, createDb) => {
  const db = createDb();
  const files = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {
    async get(key) {
      const value = files.get(key);
      return value && { arrayBuffer: async () => value } || null;
    },
    async head(key) { return files.has(key) || null; },
    async put(key, value) {
      if (typeof value === "string") throw Error("Expected bytes");
      files.set(key, value);
    },
    async delete(key) { files.delete(key); },
  });
  const request = (query: string, headers: Record<string, string>, body?: object, method = body ? "POST" : "GET") =>
    new Request(origin + query, { method, headers, body: body && JSON.stringify(body) });
  async function login(userId: string) {
    const res = await devSignIn(request("/", {}, { userId }), s);
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    return { cookie, id: (await res.json() as { user: { id: string } }).user.id };
  }
  let owner: Awaited<ReturnType<typeof login>>;
  let other: typeof owner;
  beforeAll(async () => {
    await migrateToLatest(db);
    owner = await login("owner");
    other = await login("other");
  });
  afterAll(() => db.destroy());

  async function details(cookie: string, ref: string) {
    const res = await notebookApi(request("?labels&input=" + encodeURIComponent(ref), { cookie }), s);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    return res.json();
  }

  async function register() {
    const res = await workersApi(request("/", { cookie: owner.cookie }, { name: "Laptop" }), s);
    expect(res.status).toBe(201);
    const { worker, token } = await res.json() as { worker: WorkerInfo; token: string };
    const submit = (body: object) => workersApi(request("/", { authorization: "Bearer " + token }, body), s);
    return { worker, token, submit };
  }

  it("ties execution and output access to the authenticated worker and owner", async () => {
    const { cookie } = owner;
    const stranger = { cookie: other.cookie };
    expect((await workersApi(request("/", { cookie, origin: "null" }, { name: "Laptop" }), s)).status).toBe(403);
    expect((await workersApi(request("/", {}, { name: "Laptop" }), s)).status).toBe(401);
    const { worker, token, submit } = await register();
    expect(await (await workersApi(request("/", { cookie }), s)).json()).toEqual([worker]);
    expect(await (await workersApi(request("/", stranger), s)).json()).toEqual([]);
    expect((await workersApi(request("/", { cookie, authorization: "Bearer invalid" }, { action: "claim" }), s)).status).toBe(401);
    expect((await workersApi(request("?id=" + worker.id, stranger, undefined, "DELETE"), s)).status).toBe(404);
    expect(await (await submit({ action: "claim" })).json()).toBeNull();
    await expect(enqueue(s, other.id, worker.id, plan)).rejects.toMatchObject({ status: 404 });
    const run = await enqueue(s, owner.id, worker.id, plan);
    const query = "?id=" + run.id;
    expect((await runsApi(request(query, { authorization: "Bearer " + token }), s)).status).toBe(401);
    expect((await runsApi(request(query, stranger, undefined, "DELETE"), s)).status).toBe(404);
    expect(await (await runsApi(request("?notebookId=test", { cookie }), s)).json()).toEqual([run]);
    const claimed = await (await submit({ action: "claim" })).json() as Job;
    expect(claimed.plan).toEqual(plan);
    const job = { id: claimed.id, lease: claimed.lease };
    expect((await submit({ ...job, action: "heartbeat" })).status).toBe(204);
    for (const invalid of [{}, { unexpected: "xxx" }, { "clusters.groups": "invalid" }]) {
      expect((await submit({ ...job, action: "complete", outputs: invalid })).status).toBe(400);
    }
    expect(files.size).toBe(0);
    const concurrent = await Promise.all([1, 2].map(i => submit({ ...job, action: "complete", outputs: outputs(i) })));
    expect(concurrent.map(r => r.status).sort()).toEqual([204, 409]);
    expect(files.size).toBe(1);
    const winner = concurrent.findIndex(r => r.status === 204) + 1;
    const output = query + "&output=clusters.groups";
    expect((await runsApi(request(output, stranger), s)).status).toBe(404);
    expect((await runsApi(request(output, stranger, {}), s)).status).toBe(404);
    const ticket = await (await runsApi(request(output, { cookie }, {}), s)).text();
    const consume = () => readInput(new Request(origin, { method: "POST", body: ticket }), s, "selected");
    const granted = await consume();
    expect(granted.headers.get("X-Table-Format")).toBe("arrow");
    expect(Buffer.from(await granted.arrayBuffer())).toEqual(framed(winner));
    expect((await consume()).status).toBe(404);
    const res = await runsApi(request(output, { cookie }), s);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(framed(winner));
    expect(await (await runsApi(request(query, { cookie }), s)).json()).toEqual({
      ...run, status: "completed", outputs: ["clusters.groups"], sizes: { "clusters.groups": framed(1).length },
      startedAt: expect.any(Number), finishedAt: expect.any(Number),
    });
    expect((await workersApi(request("?id=" + worker.id, { cookie }, undefined, "DELETE"), s)).status).toBe(204);
    expect((await submit({ action: "claim" })).status).toBe(401);
    expect((await runsApi(request(output, { cookie }), s)).status).toBe(200);
  });

  it("reads private files only through a leased alias and checks access again after enqueue", async () => {
    const { worker, submit } = await register();
    const second = await register();
    const csv = "id,votes\n01001,42\n";
    const uploaded = await uploadDataset(new Request(origin + "/?name=sample.csv", {
      method: "POST", headers: { cookie: owner.cookie }, body: csv,
    }), s);
    expect(uploaded.status).toBe(201);
    const { id } = await uploaded.json() as { id: string };
    const ref = "files/" + id + "@1";
    expect(await details(owner.cookie, ref)).toEqual({ status: { [ref]: ref }, labels: { [ref]: "sample.csv" } });
    expect(await details(other.cookie, ref)).toEqual({ status: { [ref]: null }, labels: {} });
    const entry = "input.notebook.md";
    const source = { entry, title: "Input", files: { [entry]: '+++\n[inputs]\nrows = "files/' + id + '@1"\n+++\n' } };
    const request = async (user: typeof owner) => {
      const notebook = await notebooks(db, user.id).save(source);
      return requestRun(s, user.id, notebook.id, { revision: notebook.revision, workerId: worker.id });
    };
    await expect(request(other)).rejects.toMatchObject({ status: 400 });
    const run = await request(owner);
    const job = await (await submit({ action: "claim" })).json() as Job;
    expect(job.id).toBe(run.id);
    const grant = { action: "input", alias: "rows", id: job.id, lease: job.lease };
    expect((await second.submit(grant)).status).toBe(409);
    expect((await submit({ ...grant, lease: "stale" })).status).toBe(409);
    expect((await submit({ ...grant, alias: id })).status).toBe(404);
    expect((await submit({ ...grant, alias: "__proto__" })).status).toBe(404);
    const result = await submit(grant);
    expect(result.headers.get("X-Table-Format")).toBe("csv");
    expect(result.headers.get("Cache-Control")).toContain("no-store");
    expect(await result.text()).toBe(csv);
    await s.store.datasets.remove(owner.id, id);
    expect((await submit(grant)).status).toBe(404);
    expect((await submit({ ...grant, action: "fail", error: "withdrawn" })).status).toBe(204);
    expect((await submit(grant)).status).toBe(409);
  });

  it("pins latest before claiming a job and denies new reads after withdrawal", async () => {
    const { worker, submit } = await register();
    const id = "dataset00001";
    const entry = "input.notebook.md";
    const publication = await db.insertInto("publication").values({
      id, owner_id: other.id, notebook_id: "upstream", uid: "table", output: null, kind: "dataset",
      sharing: "final", visibility: "private", version: 0, title: "Upstream", description: "", updated_at: 1,
    }).returningAll().executeTakeFirstOrThrow();
    const key = "releases/test/one";
    files.set(key, new Uint8Array(framed(1)).buffer);
    const first = await advance(s, publication, "1", {
      source: { entry, files: { [entry]: "" } }, primary: "rows", tables: { rows: key },
      visibility: "public", sharing: "final",
    });
    const latest = "datasets/" + id + "@latest";
    const pinned = "datasets/" + id + "@1";
    const notebook = await notebooks(db, owner.id).save({ title: "Test", entry,
      files: { [entry]: '```input id="rows" ref="' + latest + '"\n```' } });
    const run = () => requestRun(s, owner.id, notebook.id, { revision: notebook.revision, workerId: worker.id });
    const local = await notebooks(db, owner.id).save({ title: "Local", entry, files: {
      [entry]: '+++\nrun = "local"\n+++\n\n```sql id="a"\nselect 1\n```' } });
    for (const target of [undefined, "a"]) {
      await expect(requestRun(s, owner.id, local.id, { revision: local.revision, workerId: worker.id, target }))
        .rejects.toThrow("runs locally");
    }
    const consumer = await notebooks(db, owner.id).save({ title: "Follow", entry, files: {
      [entry]: ['```input id="rows" ref="' + latest + '"\n```', '```sql id="a" inputs=["rows"]\nselect * from rows\n```',
        '```sql id="b" inputs=["a"]\nselect * from a\n```'].join("\n\n"),
    } });
    const target = (name: string) => requestRun(s, owner.id, consumer.id,
      { revision: consumer.revision, workerId: worker.id, target: name });
    const claim = async () => await (await submit({ action: "claim" })).json() as Job;
    await target("a");
    const original = await claim();
    expect((await run()).inputs).toEqual({ rows: pinned });
    const second = await advance(s, first, "2", {
      source: { entry, files: { [entry]: "" } }, primary: "rows", tables: { rows: "releases/test/two" },
      visibility: "public", sharing: "final",
    });
    expect(await checkInputs(s, owner.id, [latest, pinned])).toEqual({ [latest]: "datasets/" + id + "@2", [pinned]: pinned });
    expect(await details(owner.cookie, latest)).toEqual({
      status: { [latest]: "datasets/" + id + "@2" }, labels: { [latest]: "Upstream" },
    });
    expect(await (await notebookApi(request("?input=" + pinned, { cookie: owner.cookie }), s)).json())
      .toEqual({ [pinned]: pinned });
    const job = await (await submit({ action: "claim" })).json() as Job;
    expect(job.plan.inputs).toEqual({ rows: pinned });
    const grant = { action: "input", alias: "rows", id: job.id, lease: job.lease };
    const result = await submit(grant);
    expect(result.headers.get("X-Table-Format")).toBe("arrow");
    expect(Buffer.from(await result.arrayBuffer())).toEqual(framed(1));
    const table = framed(1).toString("base64");
    expect((await submit({ action: "complete", id: original.id, lease: original.lease, outputs: { a: table } })).status).toBe(204);
    await target("b");
    const updated = await claim();
    expect(updated.plan.steps.map(step => step.id)).toEqual(["a", "b"]);
    expect((await submit({ action: "complete", id: updated.id, lease: updated.lease, outputs: { a: table, b: table } })).status).toBe(204);
    await target("b");
    const reused = await claim();
    expect(reused.plan.steps.map(step => step.id)).toEqual(["b"]);
    const cached = { action: "input", alias: "a", id: reused.id, lease: reused.lease };
    expect((await submit(cached)).status).toBe(200);
    expect((await submit({ ...cached, alias: "rows" })).status).toBe(404);
    await withdraw(s, second);
    expect((await submit(cached)).status).toBe(404);
    await expect(target("b")).rejects.toMatchObject({ status: 400 });
    expect(await details(owner.cookie, pinned)).toEqual({ status: { [pinned]: null }, labels: {} });
    expect((await submit(grant)).status).toBe(404);
    expect(await checkInputs(s, owner.id, [latest, pinned])).toEqual({ [latest]: null, [pinned]: null });
    await expect(run()).rejects.toMatchObject({ status: 400 });
  });

  it("records progress and timing, and notifies the owner's sockets", async () => {
    const events: { owner: string; event: object }[] = [];
    s.events = { publish: (owner, event) => events.push({ owner, event }) };
    try {
      const { worker, submit } = await register();
      const before = Date.now();
      const run = await enqueue(s, owner.id, worker.id, plan);
      expect(events.splice(0)).toEqual([{ owner: owner.id, event: { wake: worker.id, notebook: "test" } }]);
      const claimed = await (await submit({ action: "claim" })).json() as Job;
      const job = { id: claimed.id, lease: claimed.lease };
      expect(events.splice(0)).toEqual([{ owner: owner.id, event: { notebook: "test" } }]);
      const read = async () => (await runsApi(request("?id=" + run.id, { cookie: owner.cookie }), s)).json() as Promise<Run>;
      const started = await read();
      expect(started).toMatchObject({ status: "running" });
      expect(started.startedAt).toBeGreaterThanOrEqual(before);
      expect(started.progress).toBeUndefined();

      for (const invalid of [{ phase: "sleeping" }, { phase: "step" }, { phase: "inputs", step: "clusters" },
        { phase: "step", step: "../x" }]) {
        expect((await submit({ ...job, action: "progress", ...invalid })).status).toBe(400);
      }
      expect((await submit({ ...job, action: "progress", phase: "step", step: "clusters" })).status).toBe(204);
      expect((await read()).progress).toEqual({ phase: "step", step: "clusters", at: expect.any(Number) });
      expect(events.splice(0)).toEqual([{ owner: owner.id, event: { notebook: "test" } }]);
      expect((await submit({ ...job, lease: "stale", action: "progress", phase: "uploading" })).status).toBe(409);

      // Unknown steps and impossible times are dropped without failing the run.
      const steps = { clusters: 812.4, unknown: 5, negative: -1 };
      expect((await submit({ ...job, action: "complete", outputs: outputs(), steps })).status).toBe(204);
      const done = await read();
      expect(done).toMatchObject({ status: "completed", progress: { steps: { clusters: 812 } } });
      expect(done.finishedAt).toBeGreaterThanOrEqual(done.startedAt!);
      expect(events.splice(0)).toEqual([{ owner: owner.id, event: { notebook: "test" } }]);

      const queued = await enqueue(s, owner.id, worker.id, plan);
      events.length = 0;
      expect((await runsApi(request("?id=" + queued.id, { cookie: owner.cookie }, undefined, "DELETE"), s)).status).toBe(204);
      expect(await (async () => (await runsApi(request("?id=" + queued.id, { cookie: owner.cookie }), s)).json())())
        .toMatchObject({ status: "cancelled", finishedAt: expect.any(Number) });
      expect((await workersApi(request("?id=" + worker.id, { cookie: owner.cookie }, undefined, "DELETE"), s)).status).toBe(204);
      expect(events).toEqual([
        { owner: owner.id, event: { notebook: "test" } },
        { owner: owner.id, event: { revoke: worker.id } },
      ]);
    } finally {
      s.events = undefined;
    }
  });

  it("handles worker errors and cancellation", async () => {
    const { worker, submit } = await register();
    const claim = async () => {
      const { id } = await enqueue(s, owner.id, worker.id, plan);
      const { lease } = await (await submit({ action: "claim" })).json() as Job;
      return { id, lease };
    };
    const failed = await claim();
    expect((await submit({ ...failed, action: "fail", error: "bad code" })).status).toBe(204);
    const headers = { cookie: owner.cookie };
    expect(await (await runsApi(request("?id=" + failed.id, headers), s)).json())
      .toMatchObject({ error: "bad code", status: "failed" });
    const cancelled = await claim();
    expect((await runsApi(request("?id=" + cancelled.id, headers, undefined, "DELETE"), s)).status).toBe(204);
    expect((await submit({ ...cancelled, action: "heartbeat" })).status).toBe(409);
  });
  it("runs the requested cell, reuses current upstream tables and preserves their provenance", async () => {
    const { worker, submit } = await register();
    const store = notebooks(db, owner.id);
    const entry = "reuse.notebook.md";
    const code = [
      '```input id="votes" ref="models/president-2024-county@medsl-v20"\n```',
      '```sql id="features" inputs=["votes"]\nselect * from votes\n```',
      '```clear id="cut"\n```',
      '```python id="clusters" inputs=["features"]\noutput(inputs["features"])\n```',
      '```sql id="report" inputs=["clusters"]\nselect * from clusters\n```',
    ].join("\n\n");
    let book = await store.save({ title: "Reuse", entry, files: { [entry]: code } });
    const start = async (target?: string) => {
      const run = await requestRun(s, owner.id, book.id, { revision: book.revision, workerId: worker.id, target });
      expect(run.inputs).toEqual({ votes: "datasets/USPres2024Co@1" });
      return await (await submit({ action: "claim" })).json() as Job;
    };
    const complete = async ({ id, lease }: Job, names: string[]) => {
      expect((await submit({ action: "complete", id, lease,
        outputs: Object.fromEntries(names.map(name => [name, framed(1).toString("base64")])) })).status).toBe(204);
    };
    const steps = (job: Job) => job.plan.steps.map(step => step.id);
    const first = await start("features");
    await complete(first, ["features"]);
    const second = await start("clusters");
    expect(steps(second)).toEqual(["clusters"]);
    expect(second.plan.inputs).toEqual({ features: "frozen/" + first.id + "@1" });
    const grant = { action: "input", id: second.id, lease: second.lease, alias: "features" };
    expect((await submit({ ...grant, lease: "expired" })).status).toBe(409);
    expect((await submit({ ...grant, alias: "votes" })).status).toBe(404);
    const response = await submit(grant);
    expect(response.headers.get("X-Table-Format")).toBe("arrow");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(framed(1));
    await complete(second, ["clusters"]);
    expect((await submit(grant)).status).toBe(409);
    const read = async (id: string) => (await runsApi(request("?id=" + id, { cookie: owner.cookie }), s)).json() as Promise<Run>;
    expect((await read(first.id)).outputs).toEqual(["features"]);
    expect(await read(second.id)).toMatchObject({ inputs: first.plan.inputs, outputs: ["clusters"] });

    // Stop at the closest current table, even across edits to the target.
    const edit = async (text: string) => {
      book = await store.save({ title: book.title, entry, files: { [entry]: text } }, book);
    };
    await edit(code.replace("select * from clusters", "select count(*) from clusters"));
    const report = await start("report");
    expect(steps(report)).toEqual(["report"]);
    expect(report.plan.inputs).toEqual({ clusters: "frozen/" + second.id + "@1" });
    await complete(report, ["report"]);

    // Explicitly rerunning a producer can change its output without editing its code.
    const update = await start("features");
    await complete(update, ["features"]);
    const rerun = await start("report");
    expect(steps(rerun)).toEqual(["clusters", "report"]);
    expect(rerun.plan.inputs).toEqual({ features: "frozen/" + update.id + "@1" });
    await complete(rerun, ["clusters", "report"]);
    await edit(code.replace("select * from votes", "select distinct * from votes"));
    const stale = await start("clusters");
    expect(steps(stale)).toEqual(["features", "clusters"]);
    await complete(stale, ["features", "clusters"]);
    const all = await start();
    expect(steps(all)).toEqual(["features", "clusters", "report", "votes"]);
    expect(all.plan.omit).toEqual(["votes"]);
    await complete(all, ["features", "clusters", "report"]);
  });

  it("requires all consumed named outputs to be retained and available at claim time", async () => {
    const { worker, submit } = await register();
    const entry = "names.notebook.md";
    const code = [
      '```python id="parts" outputs=["a","b"]\npass\n```',
      '```sql id="one" inputs=["parts.a"]\nselect 1\n```',
      '```clear id="cut"\n```',
      '```sql id="two" inputs=["parts.b"]\nselect 2\n```',
      '```sql id="both" inputs=["one","two"]\nselect 3\n```',
    ].join("\n\n");
    const book = await notebooks(db, owner.id).save({ title: "Named", entry, files: { [entry]: code } });
    const start = (target?: string) => requestRun(s, owner.id, book.id, { revision: book.revision, workerId: worker.id, target });
    const claim = async () => await (await submit({ action: "claim" })).json() as Job;
    await start();
    const { id, lease } = await claim();
    const table = framed(1).toString("base64");
    expect((await submit({ action: "complete", id, lease,
      outputs: { "parts.b": table, one: table, two: table, both: table } })).status).toBe(204);
    await start("one");
    const one = await claim();
    expect(one.plan.steps.map(step => step.id)).toEqual(["parts", "one"]);
    expect(one.plan.omit).toEqual(["parts.a"]);
    await start("two");
    const two = await claim();
    expect(two.plan.steps.map(step => step.id)).toEqual(["two"]);
    expect(two.plan.inputs).toEqual({ "parts.b": "frozen/" + id + "@1" });
    expect(two.plan.omit).toBeUndefined();
    await start("two");
    files.delete([...files.keys()].find(k => k.startsWith("runs/" + id + "/") && k.endsWith("/parts.b"))!);
    expect((await claim()).plan.steps.map(step => step.id)).toEqual(["parts", "two"]);
    await db.updateTable("notebook_run").where("id", "=", two.id).set({ expires: 0 }).execute();
    const retry = await claim();
    expect(retry.id).toBe(two.id);
    expect(retry.plan.steps.map(step => step.id)).toEqual(["parts", "two"]);
  });

  it("previews and clears only eligible snapshots and checks owner, revision and reviewed run", async () => {
    const { worker, submit } = await register();
    const store = notebooks(db, owner.id);
    const entry = "clear.notebook.md";
    const code = ['```sql id="raw"\nselect 1\n```', '```sql id="counts" inputs=["raw"]\nselect * from raw\n```',
      '```tsx id="chart" inputs=["counts"]\nchart\n```'].join("\n\n");
    const book = await store.save({ title: "Clear", entry, files: { [entry]: code } });
    const start = async (revision: string, target?: string) => {
      await requestRun(s, owner.id, book.id, { revision, workerId: worker.id, target });
      return await (await submit({ action: "claim" })).json() as Job;
    };
    const complete = ({ id, lease }: Job, names: string[]) => submit({ action: "complete", id, lease,
      outputs: Object.fromEntries(names.map(name => [name, framed(1).toString("base64")])) });
    const first = await start(book.revision);
    expect((await complete(first, ["raw", "counts"])).status).toBe(204);
    const next = await store.save({ title: book.title, entry,
      files: { [entry]: code + '\n\n```clear id="cut"\n```' } }, book);
    const clear = (review?: string, cookie = owner.cookie, revision = next.revision) =>
      runApi(request("/", { cookie }, { action: "clear", target: "cut", review, revision }), s, book.id);
    expect((await clear(undefined, other.cookie)).status).toBe(404);
    expect((await clear(undefined, owner.cookie, book.revision)).status).toBe(409);
    const preview = await (await clear()).json() as { review: string };
    expect(preview).toMatchObject({ names: ["raw"], bytes: framed(1).length });
    const raw = await start(next.revision, "raw");
    expect((await complete(raw, ["raw"])).status).toBe(204);
    expect((await clear(preview.review)).status).toBe(409);
    const fresh = await (await clear()).json() as { review: string };
    expect((await clear(fresh.review)).status).toBe(204);
    const read = (id: string, output: string) => runsApi(request("?id=" + id + "&output=" + output, { cookie: owner.cookie }), s);
    expect((await read(first.id, "counts")).status).toBe(200);
    expect((await read(first.id, "raw")).status).toBe(404);
    expect((await read(raw.id, "raw")).status).toBe(404);
    expect([...files.keys()].filter(k => k.startsWith("runs/" + raw.id + "/"))).toHaveLength(0);
    const all = await start(next.revision);
    expect(all.plan.omit).toEqual(["raw"]);
    expect((await complete(all, ["counts"])).status).toBe(204);
    expect((await read(first.id, "counts")).status).toBe(404);
    expect((await read(all.id, "counts")).status).toBe(200);
    expect(await (await runsApi(request("?id=" + all.id, { cookie: owner.cookie }), s)).json())
      .toMatchObject({ outputs: ["counts"], cleared: ["raw"] });
    expect(await (await clear()).json()).toMatchObject({ names: [], bytes: 0 });
  });

  it("counts bytes across targeted runs, credits replacements and leaves old results intact on overflow", async () => {
    const { worker, submit, token } = await register();
    const notebookId = "limits";
    const send = async (name: string, size: number) => {
      await enqueue(s, owner.id, worker.id, { ...plan, notebookId, steps: [{ ...plan.steps[0], id: name, outputs: [] }] });
      const { id, lease } = await (await submit({ action: "claim" })).json() as Job;
      const meta = Buffer.from(JSON.stringify({ action: "complete", id, lease, sizes: { [name]: size } }));
      const data = Buffer.alloc(4 + meta.length + size);
      data.writeUInt32BE(meta.length);
      meta.copy(data, 4);
      data.write("ARROW1", 4 + meta.length);
      data.write("ARROW1", data.length - 6);
      const response = await workersApi(new Request(origin, { method: "POST", body: data, headers: {
        authorization: "Bearer " + token, "content-type": "application/octet-stream",
      } }), s);
      return { id, status: response.status };
    };
    const limit = 25 * 1024 ** 2;
    const first = await send("one", limit - 32);
    expect(first.status).toBe(204);
    expect((await send("two", 32)).status).toBe(204);
    expect((await send("two", 33)).status).toBe(413);
    expect((await runsApi(request("?id=" + first.id + "&output=one", { cookie: owner.cookie }), s)).status).toBe(200);
    expect((await send("one", 32)).status).toBe(204);
    expect((await send("two", 33)).status).toBe(204);
    expect([...files.keys()].some(key => key.startsWith("runs/" + first.id + "/"))).toBe(false);
  });

});
