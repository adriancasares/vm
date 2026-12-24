import { library, recordActivity } from "../app/server/library";
import { parseNotebook } from "@models/notebook";
import type { NotebookRevision } from "@models/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import type { Listing } from "../app/notebook/targets";
import { publishArtifact, putFiles } from "../app/server/api/artifacts";
import { readInput, uploadDataset } from "../app/server/api/datasets";
import { devSignIn } from "../app/server/api/dev";
import { workersApi } from "../app/server/api/execution";
import { publicationApi, type publicView } from "../app/server/api/publications";
import { checkInputs, requestRun } from "../app/server/api/request-run";
import { resolveDataset } from "../app/server/publications";
import { createServices } from "../app/server/services";
import { executionStore } from "../app/server/store/execution";
import { migrateToLatest } from "../app/server/store/migrations";
import { notebooks } from "../app/server/store/notebooks";
import { dialects } from "./dialects";

const origin = "http://localhost:2700";
const entry = "analysis.notebook.md";
const tsx = `import { selectedTable } from "@models/data";
const table = await selectedTable();
export default function Chart() { return <div>{table?.total}</div>; }`;
const raw = () => arrow({ votes: [12], secret: ["sensitive"] });
const totals = (total = 12) => arrow({ total: [total] });
const request = (cookie: string, body?: object, query = "", method = body ? "POST" : "GET") =>
  new Request(origin + "/" + query, { method, headers: { cookie }, body: body && JSON.stringify(body) });

async function json<T>(response: Response, status = 200) {
  const value = await response.json();
  expect(response.status, JSON.stringify(value)).toBe(status);
  return value as T;
}

describe.each(Object.entries(dialects))("notebook publications on %s", (_, createDb) => {
  const db = createDb();
  const objects = new Map<string, ArrayBuffer>();
  const s = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, {
    async get(key) {
      const bytes = objects.get(key);
      return bytes ? { arrayBuffer: async () => bytes } : null;
    },
    async head(key) { return objects.has(key) || null; },
    async put(key, value) { objects.set(key, typeof value === "string" ? new TextEncoder().encode(value).buffer : value); },
    async delete(key) { objects.delete(key); },
  });
  async function login(userId: string) {
    const response = await devSignIn(request("", { userId }), s);
    const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const { user } = await json<{ user: { id: string } }>(response);
    return { cookie, id: user.id, store: notebooks(db, user.id) };
  }
  let owner: Awaited<ReturnType<typeof login>>;
  let reader: typeof owner;
  beforeAll(async () => {
    await migrateToLatest(db);
    owner = await login("owner");
    reader = await login("reader");
  });
  afterAll(() => db.destroy());

  async function book() {
    const uploaded = await uploadDataset(new Request(origin + "/?name=private.csv", {
      method: "POST", headers: { cookie: owner.cookie }, body: "votes,secret\n12,sensitive\n",
    }), s);
    const file = await json<{ id: string }>(uploaded, 201);
    const source = await owner.store.save({ title: "Working copy", entry, files: {
      [entry]: [
        "# Methodology",
        '```input id="rows" ref="files/' + file.id + '@1"\n```',
        '```input id="domain" domain="example.org"\n```',
        '```sql id="result" src="./query.sql" inputs=["rows"]\n```',
        '```tsx id="chart" src="./chart.tsx" inputs=["result"]\n```',
      ].join("\n\n"),
      "query.sql": "SELECT SUM(votes::INT) AS total FROM rows",
      "chart.tsx": tsx,
      "scratch.py": "private scratch",
      ".models-origin.json": "private repository",
    } });
    return { source, file: file.id };
  }

  // Use a real queue, lease and output upload. Stand in for Docker using tiny Arrow files.
  async function run(source: NotebookRevision, outputs: Record<string, Uint8Array>, user = owner) {
    const queue = executionStore(db);
    const { token, worker } = await queue.register(user.id, "Worker");
    const job = await requestRun(s, user.id, source.id, { revision: source.revision, workerId: worker.id });
    const claimed = await queue.claim((await queue.authenticate(token))!);
    expect(claimed?.id).toBe(job.id);
    const complete = await workersApi(new Request(origin, {
      method: "POST", headers: { authorization: "Bearer " + token },
      body: JSON.stringify({ action: "complete", id: job.id, lease: claimed!.lease,
        outputs: Object.fromEntries(Object.entries(outputs).map(([key, bytes]) => [key, Buffer.from(bytes).toString("base64")])) }),
    }), s);
    expect(complete.status).toBe(204);
    return job.id;
  }

  const publish = (body: object, id?: string, user = owner) => publicationApi(request(user.cookie, body), s, id);
  const read = (id: string, cookie = "") => publicationApi(request(cookie), s, id);
  const view = async (id: string) => json<ReturnType<typeof publicView>>(await read(id));
  const download = (id: string, version: number, table?: string) =>
    publicationApi(request("", undefined, "?version=" + version + (table ? "&table=" + table : "")), s, id, "download");
  const fork = (id: string, version: number) => publicationApi(request(reader.cookie, { version }), s, id, "fork");
  const submit = (source: NotebookRevision, runId: string) => ({
    notebookId: source.id, revision: source.revision, runId, confirmed: true,
    title: "Totals", tables: ["result"], visibility: "public", sharing: "final", kind: "dataset", name: "result",
  });

  it("searches, pins, downloads and forks bundled datasets through the publication API", async () => {
    const query = async (q: string) => json<Listing[]>(await publicationApi(request("", undefined, "?q=" + q), s));
    const id = "USPres2024Co";
    expect(await query(id)).toMatchObject([{ id, version: 1, sharing: "full" }]);
    expect((await query("presidential")).map(x => x.id)).toContain(id);
    expect(await query("Minnesota")).toEqual([]);
    const release = await view(id);
    expect(release.primary).toBe("returns.y2024");
    expect(release.source.files[release.source.entry]).toContain("MO-KANSAS-CITY");
    expect(await checkInputs(s, reader.id, ["datasets/" + id + "@latest"])).toEqual({
      ["datasets/" + id + "@latest"]: "datasets/" + id + "@1",
    });
    expect((await download(id, 2)).status).toBe(404);
    expect((await download(id, 1, "states")).status).toBe(404);
    const data = await (await download(id, 1)).arrayBuffer();
    expect(Buffer.from(data).subarray(0, 6).toString()).toBe("ARROW1");
    expect((await publish({ version: 1 }, id)).status).toBe(404);
    const copy = await json<NotebookRevision>(await fork(id, 1), 201);
    const { inputs } = parseNotebook(copy.files[copy.entry]);
    expect(inputs.counts).toMatch(/^frozen\//);
    const grant = inputs.counts.split("/")[1].split("@")[0];
    expect(await resolveDataset(s, owner.id, grant, "1", "frozen")).toBeUndefined();
    expect(await resolveDataset(s, reader.id, grant, "1", "frozen")).toMatchObject({
      key: (await resolveDataset(s, undefined, "MEDSLV20Data", "1"))!.key,
    });
    const queue = executionStore(db);
    const { token, worker } = await queue.register(reader.id, "Dataset worker");
    const job = await requestRun(s, reader.id, copy.id, { revision: copy.revision, workerId: worker.id });
    const claim = await queue.claim((await queue.authenticate(token))!);
    const response = await workersApi(new Request(origin, {
      method: "POST", headers: { authorization: "Bearer " + token },
      body: JSON.stringify({ action: "input", id: job.id, lease: claim!.lease, alias: "counts" }),
    }), s);
    expect(response.status).toBe(200);
    expect(await response.arrayBuffer()).toEqual(await (await download(id, 1, "counts")).arrayBuffer());
  });

  it("reviews every shared table and exposes only the selected projection", async () => {
    const { source, file } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const chart = { ...submit(source, runId), kind: "artifact", name: "chart" };
    const full = { ...chart, kind: "notebook", name: "Entire notebook", sharing: "full", tables: ["rows", "result"] };
    expect((await publish({ ...chart, confirmed: false })).status).toBe(400);
    expect((await publish({ ...full, tables: ["result"] })).status).toBe(400);
    expect((await publish({ ...chart, tables: ["rows"] })).status).toBe(400);
    expect((await publish(chart, undefined, reader)).status).toBe(404);
    expect((await publish({ ...chart, runId: "unknown" })).status).toBe(400);

    const frozenCount = () => [...objects.keys()].filter(key => key.startsWith("releases/")).length;
    const before = frozenCount();
    const minimal = await json<Listing>(await publish(chart), 201);
    expect(frozenCount()).toBe(before + 1);
    const entire = await json<Listing>(await publish(full), 201);
    expect(frozenCount()).toBe(before + 2); // Only the raw rows need a second copy.
    const visible = await view(minimal.id);
    const analysis = await view(entire.id);
    for (const release of [visible, analysis]) {
      const body = JSON.stringify(release);
      for (const secret of [source.id, owner.id, file, runId, "scratch.py", ".models-origin.json", "releases/", "runs/"]) {
        expect(body).not.toContain(secret);
      }
    }
    expect(visible.tables).toEqual(["result"]);
    expect(visible.source.files["model.tsx"]).toBe(tsx);
    expect(JSON.stringify(visible)).not.toMatch(/query\.sql|Methodology|example\.org|private\.csv/);
    const draft = (await s.store.getArtifact(minimal.id))!;
    expect(await s.store.getRevisionFiles(draft.id, draft.publishedHash!)).toEqual({ "model.tsx": tsx });
    expect((await download(minimal.id, 1, "rows")).status).toBe(404);
    expect((await download(minimal.id, 1, "__proto__")).status).toBe(404);
    expect((await download(minimal.id, 2)).status).toBe(404);
    expect(analysis.source.files["query.sql"]).toBe(source.files["query.sql"]);
    expect(analysis.source.files["chart.tsx"]).toBe(tsx);
    expect(analysis.source.files[entry]).toContain("Methodology");
    expect(analysis.source.files[entry]).toContain("example.org");
    expect(analysis.tables).toEqual(["rows", "result"]);
    expect(await s.store.datasets.get(file, reader.id)).toBeUndefined();
    expect((await s.store.datasets.get(file, owner.id))?.file.status).toBe("private");

    // No further read requires the original upload or run storage.
    await s.store.datasets.remove(owner.id, file);
    objects.delete("datasets/" + file);
    for (const key of objects.keys()) if (key.startsWith("runs/" + runId + "/")) objects.delete(key);
    expect(new Uint8Array(await (await download(entire.id, 1, "rows")).arrayBuffer())).toEqual(raw());
    const ticket = await publicationApi(request("", {}, "?version=1"), s, minimal.id, "input");
    expect(ticket.status).toBe(200);
    const secret = await ticket.text();
    const consume = () => readInput(new Request(origin, { method: "POST", body: secret }), s, "selected");
    const response = await consume();
    expect(response.headers.get("X-Table-Format")).toBe("arrow");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(totals());
    expect((await consume()).status).toBe(404);

    for (const release of [visible, analysis]) {
      const copy = await json<NotebookRevision>(await fork(release.id, release.version), 201);
      expect(copy.id).not.toBe(source.id);
      const doc = parseNotebook(copy.files[copy.entry]);
      const original = parseNotebook(release.source.files[release.source.entry]);
      expect(doc.blocks.map(b => b.language)).toEqual(original.blocks.map(b => b.language));
      const [alias, ref] = Object.entries(doc.inputs)[0];
      expect(ref).toMatch(/^frozen\/[a-zA-Z0-9]{12}@1$/);
      expect(ref).not.toBe(original.inputs[alias]);
      expect(await checkInputs(s, reader.id, [ref])).toEqual({ [ref]: ref });
      expect(await checkInputs(s, owner.id, [ref])).toEqual({ [ref]: null });
    }
  });

  it("keeps released tables and forks when Run all clears a working input", async () => {
    const { source, file } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const release = await json<Listing>(await publish({ ...submit(source, runId), kind: "notebook",
      name: "Entire notebook", sharing: "full", tables: ["rows", "result"] }), 201);
    const next = await owner.store.save({ ...source, files: { ...source.files,
      [entry]: source.files[entry] + '\n\n```clear id="cut"\n```' } }, source);
    await run(next, { result: totals() });
    expect(objects.has("datasets/" + file)).toBe(true);
    expect([...objects.keys()].some(k => k.startsWith("runs/" + runId + "/"))).toBe(false);
    expect(new Uint8Array(await (await download(release.id, 1, "rows")).arrayBuffer())).toEqual(raw());
    const copy = await json<NotebookRevision>(await fork(release.id, 1), 201);
    const ref = parseNotebook(copy.files[copy.entry]).inputs.rows;
    expect(await checkInputs(s, reader.id, [ref])).toEqual({ [ref]: ref });
  });

  it("keeps private history private and preserves downstream releases when an input is withdrawn", async () => {
    const { source } = await book();
    const firstRun = await run(source, { rows: raw(), result: totals() });
    const body = submit(source, firstRun);
    const { id } = await json<Listing>(await publish({ ...body, visibility: "private", confirmed: false }), 201);
    expect((await read(id)).status).toBe(404);
    expect((await fork(id, 1)).status).toBe(404);
    expect((await read(id, owner.cookie)).status).toBe(200);
    expect((await download(id, 1)).status).toBe(404);
    expect((await publicationApi(request("", {}, "?version=1"), s, id, "input")).status).toBe(404);
    expect((await publish({ ...body, version: 1 }, id, reader)).status).toBe(404);
    expect((await publish({ ...body, version: 1 }, id)).status).toBe(200);
    expect((await publish({ ...body, version: 1 }, id)).status).toBe(409);
    expect((await fork(id, 1)).status).toBe(409);
    expect(await resolveDataset(s, reader.id, id, "1")).toBeUndefined();
    expect(await resolveDataset(s, owner.id, id, "1")).toBeDefined();
    const projected = await view(id);
    const copy = await json<NotebookRevision>(await fork(id, 2), 201);
    const doc = parseNotebook(copy.files[copy.entry]);
    expect(doc.blocks.map(b => b.language)).toEqual(["input"]);
    expect(Object.keys(doc.inputs)).toEqual(projected.tables);
    const ref = "datasets/" + id + "@2";
    const downstream = await reader.store.save({ title: "Imported", entry,
      files: { [entry]: '```input id="upstream" ref="' + ref + '"\n```' } });
    const derivedRun = await run(downstream, { upstream: totals() }, reader);
    const independent = await json<Listing>(await publish({
      ...submit(downstream, derivedRun), name: "upstream", tables: ["upstream"],
    }, undefined, reader), 201);

    // The same notebook revision can produce different bytes on a second run.
    const rerun = await run(source, { rows: raw(), result: totals(42) });
    expect(new Uint8Array(await (await download(id, 2)).arrayBuffer())).toEqual(totals());
    const update = await json<Listing>(await publish({ ...body, version: 2, runId: rerun }, id));
    expect(update).toMatchObject({ id, version: 3 });
    expect(new Uint8Array(await (await download(id, 3)).arrayBuffer())).toEqual(totals(42));
    const oldPin = (await resolveDataset(s, reader.id, id, "2"))!;
    expect(new Uint8Array(objects.get(oldPin.key)!)).toEqual(totals());
    expect((await resolveDataset(s, reader.id, id, "latest"))?.version).toBe(3);

    const withdraw = (version: number, cookie = owner.cookie) =>
      publicationApi(request(cookie, { version }), s, id, "withdraw");
    expect((await withdraw(2)).status).toBe(409);
    expect((await withdraw(3, reader.cookie)).status).toBe(404);
    expect((await withdraw(3)).status).toBe(204);
    expect((await read(id)).status).toBe(404);
    expect(await resolveDataset(s, reader.id, id, "2")).toBeUndefined();
    expect(await resolveDataset(s, reader.id, id, "latest")).toBeUndefined();
    await expect(run(downstream, { upstream: totals() }, reader)).rejects.toMatchObject({ status: 400 });
    expect(new Uint8Array(await (await download(independent.id, 1)).arrayBuffer())).toEqual(totals());
    const frozen = Object.values(doc.inputs)[0];
    expect(await checkInputs(s, reader.id, [frozen])).toEqual({ [frozen]: frozen });
  });

  it("tracks the original block across renames and keeps focused edits separate from both releases", async () => {
    const { source } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const body = submit(source, runId);
    const chart = { ...body, kind: "artifact", name: "chart" };
    const artifact = await json<Listing>(await publish(chart), 201);
    const data = await json<Listing>(await publish(body), 201);
    const revised = tsx.replace("<div>", "<div>Count ");
    const edited = await owner.store.save({
      title: source.title, entry, files: { ...source.files, "chart.tsx": revised,
        [entry]: source.files[entry].replace('id="chart"', 'id="counts"') },
    }, source);
    const draft = (await s.store.getArtifact(artifact.id))!;
    expect(draft.draftHash).not.toBe(draft.publishedHash);
    expect((await view(artifact.id)).source.files["model.tsx"]).toBe(tsx);
    expect((await publish({ ...chart, version: 1 }, artifact.id)).status).toBe(409);
    const update = { ...chart, revision: edited.revision, name: "counts", version: 1 };
    expect((await publish({ ...update, confirmed: false }, artifact.id)).status).toBe(400);
    expect((await publish(update, artifact.id)).status).toBe(200);
    expect((await view(artifact.id)).source.files["model.tsx"]).toBe(revised);
    expect((await view(data.id)).version).toBe(1);
    const next = revised.replace("Count", "New count");
    const save = await putFiles(request(owner.cookie, { files: { "model.tsx": next }, baseHash: draft.draftHash }, "", "PUT"), s, artifact.id);
    expect(save.status).toBe(200);
    const working = await owner.store.read(source.id);
    expect(working.files["chart.tsx"]).toBe(next);
    expect(working.files["scratch.py"]).toBe("private scratch");
    expect((await view(artifact.id)).source.files["model.tsx"]).toBe(revised);
    const focused = (reviewedVersion?: number) =>
      publishArtifact(request(owner.cookie, { visibility: "public", reviewedVersion }), s, artifact.id);
    expect((await focused()).status).toBe(409);
    expect((await focused(2)).status).toBe(200);
    expect((await view(artifact.id)).source.files["model.tsx"]).toBe(next);
    expect(new Uint8Array(await (await download(artifact.id, 3)).arrayBuffer())).toEqual(totals());

    const current = parseNotebook(working.files[entry]).blocks.find(b => b.language === "tsx");
    if (!current || current.language !== "tsx" || !current.uid) throw Error("Missing chart identity");
    const replaced = await owner.store.save({
      title: working.title, entry, files: { ...working.files, [entry]: working.files[entry].replace(current.uid, "another_chart") },
    }, { ...working, replace: true });
    expect(await owner.store.read(source.id, working.revision)).toEqual(working);
    expect((await publish({ ...update, revision: replaced.revision, version: 3 }, artifact.id)).status).toBe(400);
  });

  it("renames the frozen table with the projection when a chart becomes result", async () => {
    const { source } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const chart = { ...submit(source, runId), kind: "artifact", name: "chart" };
    const { id } = await json<Listing>(await publish(chart), 201);
    await owner.store.save({
      title: source.title, entry, files: { ...source.files,
        [entry]: source.files[entry].replaceAll('"result"', '"total"').replace('id="chart"', 'id="result"') },
    }, source);
    const focused = await publishArtifact(request(owner.cookie, { visibility: "public", reviewedVersion: 1 }), s, id);
    expect(focused.status).toBe(200);
    const release = await view(id);
    expect(release.primary).toBe("data");
    expect(Object.keys(parseNotebook(release.source.files[release.source.entry]).inputs)).toEqual(release.tables);
    expect(new Uint8Array(await (await download(id, 2, "data")).arrayBuffer())).toEqual(totals());
    expect((await fork(id, 2)).status).toBe(201);
  });

  it("keeps unlisted datasets out of search and resolves their exact links", async () => {
    const { source } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const title = "Precinct aggregate";
    const body = { ...submit(source, runId), visibility: "unlisted", title };
    const publication = await json<Listing>(await publish(body), 201);
    const search = async (q: string, cookie = "") =>
      json<Listing[]>(await publicationApi(request(cookie, undefined, "?q=" + encodeURIComponent(q)), s));
    expect(await search("PRECINCT")).toEqual([]);
    expect(await search("precinct", owner.cookie)).toEqual([publication]);
    expect(await search(publication.id)).toEqual([publication]);
    expect((await read(publication.id)).status).toBe(200);
    const updated = await json<Listing>(await publish({ ...body, visibility: "public", version: 1 }, publication.id));
    expect(await search("PRECINCT")).toEqual([updated]);
    const listings = (cookie: string) =>
      publicationApi(request(cookie, undefined, "?notebook=" + source.id), s);
    expect((await listings("")).status).toBe(401);
    expect(await json(await listings(reader.cookie))).toEqual([]);
    expect(await json(await listings(owner.cookie))).toMatchObject([{ ...updated, revision: source.revision, runId }]);
  });

  it("publishes an input-free artifact without a worker and retains the released draft on autosave", async () => {
    const single = await owner.store.save({ title: "No worker", entry, files: {
      [entry]: '```tsx id="plain"\nexport default function Plain() { return <div>Hello</div> }\n```',
    } });
    const release = await json<Listing>(await publish({
      notebookId: single.id, revision: single.revision, kind: "artifact", name: "plain",
      title: "Hello", visibility: "public", sharing: "final", confirmed: true, tables: [],
    }), 201);
    const first = await view(release.id);
    expect(first.tables).toEqual([]);
    expect((await download(release.id, 1)).status).toBe(404);
    const changed = single.files[entry].replace("Hello", "Goodbye");
    await owner.store.save({ title: single.title, entry, files: { [entry]: changed } }, { ...single, replace: true });
    expect(await owner.store.read(single.id, single.revision)).toEqual(single);
    expect(await view(release.id)).toEqual(first);
  });

  it("limits historical views and restore to the owner and leaves the working source alone", async () => {
    const { source } = await book();
    const first = submit(source, await run(source, { rows: raw(), result: totals() }));
    const { id } = await json<Listing>(await publish({ ...first, visibility: "private" }), 201);
    const second = submit(source, await run(source, { rows: raw(), result: totals(7) }));
    await json(await publish({ ...second, version: 1 }, id));
    const history = (cookie: string) => publicationApi(request(cookie, undefined, "?version=1"), s, id);
    expect((await history(reader.cookie)).status).toBe(404);
    expect((await history(owner.cookie)).status).toBe(200);
    const restore = (cookie: string, confirmed = true, visibility = "public") =>
      publicationApi(request(cookie, { from: 1, version: 2, confirmed, visibility }), s, id, "restore");
    expect((await restore(reader.cookie)).status).toBe(404);
    expect((await restore(owner.cookie, false)).status).toBe(400);
    expect((await restore(owner.cookie, true, "private")).status).toBe(409);
    expect(await json(await restore(owner.cookie))).toMatchObject({ version: 3 });
    expect(new Uint8Array(await (await download(id, 3)).arrayBuffer())).toEqual(totals());
    expect(await owner.store.read(source.id)).toEqual(source);
    expect((await restore(owner.cookie)).status).toBe(409);
  });

  it("refuses a stale computation or another notebook's successful run", async () => {
    const { source } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const other = await book();
    expect((await publish(submit(other.source, runId))).status).toBe(400);
    const changed = await owner.store.save({
      title: source.title, entry, files: { ...source.files, "query.sql": "SELECT 42 AS total" },
    }, source);
    expect((await publish(submit(changed, runId))).status).toBe(400);
  });

  it("keeps stars private and recents owner-only across drafts, files and releases", async () => {
    const { source, file } = await book();
    const runId = await run(source, { rows: raw(), result: totals() });
    const release = await json<Listing>(await publish(submit(source, runId)), 201);
    for (const id of [source.id, file, release.id]) await recordActivity(s, owner.id, id, "star");
    await recordActivity(s, owner.id, source.id, "view");
    await recordActivity(s, reader.id, release.id, "star");
    await expect(recordActivity(s, reader.id, release.id, "view")).rejects.toMatchObject({ status: 404 });
    await expect(recordActivity(s, reader.id, file, "star")).rejects.toMatchObject({ status: 404 });
    const mine = await library(s, owner.id);
    expect(mine.filter(i => i.starred).map(i => i.id)).toEqual(expect.arrayContaining([file, source.id, release.id]));
    expect(mine.find(i => i.id === source.id)?.viewed).toBeGreaterThan(0);
    const other = await library(s, reader.id);
    expect(other.find(i => i.id === release.id)).toMatchObject({ viewed: 0, notebookId: undefined });
    expect(other.some(i => i.id === source.id || i.id === file)).toBe(false);
    expect((await library(s)).find(i => i.id === release.id)?.starred).toBe(0);
    await publicationApi(request(owner.cookie, { version: 1 }), s, release.id, "withdraw");
    expect((await library(s, reader.id)).some(i => i.id === release.id)).toBe(false);
  });
});
