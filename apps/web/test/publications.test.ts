import { parseNotebook } from "@models/notebook";
import type { CliReceipt, Visibility } from "@models/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import type { Listing } from "../app/notebook/targets";
import { readInput } from "../app/server/api/datasets";
import { publicationApi, type publicView } from "../app/server/api/publications";
import { library, publishedLibrary, recordActivity } from "../app/server/library";
import { publishedModule } from "../app/server/compiled";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";
import { login, origin, publish, testServices } from "./publish";

const entry = "analysis.notebook.md";
const tsx = `import { selectedTable } from "@models/data";
const table = await selectedTable();
export default function Chart() { return <div>{table?.total}</div>; }`;
const raw = arrow({ votes: [12], secret: ["sensitive"] });
const totals = (total = 12) => arrow({ total: [total] });
const request = (cookie: string, body?: object, query = "") =>
  new Request(origin + "/" + query, { method: body ? "POST" : "GET", headers: { cookie }, body: body && JSON.stringify(body) });

async function json<T>(response: Response, status = 200) {
  const value = await response.json();
  expect(response.status, JSON.stringify(value)).toBe(status);
  return value as T;
}

// What the CLI sends: a full source, or one block with its table as an input.
const full = { entry, files: {
  [entry]: '+++\nrun = "local"\n+++\n\n' + [
    "# Methodology",
    '```input id="rows" ref="raw/private.csv"\n```',
    '```python id="result" src="./query.py" inputs=["rows"]\n```',
    '```tsx id="chart" src="./chart.tsx" inputs=["result"]\n```',
  ].join("\n\n"),
  "query.py": "output(rows.total())",
  "chart.tsx": tsx,
} };
const input = '```input id="result" ref="local/result"\n```';
const dataset = { entry, files: { [entry]: input } };
const artifact = { entry, files: { [entry]: input + '\n\n```tsx id="chart" src="./chart.tsx" inputs=["result"]\n```', "chart.tsx": tsx } };

describe.each(Object.entries(dialects))("publications on %s", (_, createDb) => {
  const db = createDb();
  const { s } = testServices(db);
  let owner: Awaited<ReturnType<typeof login>>;
  let reader: typeof owner;
  beforeAll(async () => {
    await migrateToLatest(db);
    owner = await login(s, "owner");
    reader = await login(s, "reader");
  });
  afterAll(() => db.destroy());

  const read = (id: string, cookie = "") => publicationApi(request(cookie), s, id);
  const view = async (id: string) => json<ReturnType<typeof publicView>>(await read(id));
  const download = (id: string, version: number, table?: string) =>
    publicationApi(request("", undefined, "?version=" + version + (table ? "&table=" + table : "")), s, id, "download");
  const bytes = async (response: Response) => new Uint8Array(await response.arrayBuffer());
  const withdraw = (id: string, version: number, cookie = owner.cookie) =>
    publicationApi(request(cookie, { version }), s, id, "withdraw");
  const publishDataset = (total = 12, visibility: Visibility = "public", base?: CliReceipt, title = "Totals") =>
    publish(s, owner, { result: totals(total) }, { kind: "dataset", target: "result", title, visibility, source: dataset }, base);
  const publishChart = (visibility: Visibility = "public") =>
    publish(s, owner, { result: totals() }, { kind: "artifact", target: "chart", title: "Chart", visibility, source: artifact });

  it("searches, pins and downloads bundled datasets without letting anyone change them", async () => {
    const query = async (q: string) => json<Listing[]>(await publicationApi(request("", undefined, "?q=" + q), s));
    const id = "USPres2024Co";
    expect(await query(id)).toMatchObject([{ id, version: 1, sharing: "full" }]);
    expect((await query("presidential")).map(x => x.id)).toContain(id);
    expect(await query("Minnesota")).toEqual([]);
    const release = await view(id);
    expect(release.primary).toBe("returns.y2024");
    expect(release.source.files[release.source.entry]).toContain("MO-KANSAS-CITY");
    expect((await download(id, 2)).status).toBe(404);
    expect((await download(id, 1, "states")).status).toBe(404);
    expect(Buffer.from(await bytes(await download(id, 1))).subarray(0, 6).toString()).toBe("ARROW1");
    expect((await withdraw(id, 1)).status).toBe(404);
  });

  it("lists each published item once for its owner, in title order, without drafts", async () => {
    const chart = await publishChart("private");
    const table = await publishDataset(12, "unlisted");
    const notebook = await publish(s, owner, { rows: raw, result: totals() },
      { kind: "notebook", title: "Analysis", visibility: "public", source: full });
    await s.store.createArtifact({ ownerId: owner.id, title: "Draft", entry: "model.tsx", visibility: "private", runtime: "react" });

    expect(await publishedLibrary(s, owner.id)).toEqual({ account: owner.id, publications: [
      { id: notebook.id, title: "Analysis", kind: "notebook", visibility: "public" },
      { id: chart.id, title: "Chart", kind: "artifact", visibility: "private" },
      { id: table.id, title: "Totals", kind: "dataset", visibility: "unlisted" },
    ] });
    expect(await publishedLibrary(s, reader.id)).toEqual({ account: reader.id, publications: [] });
  });

  it("shows the reviewed source and tables without private identifiers", async () => {
    const chart = await publishChart();
    const analysis = await publish(s, owner, { rows: raw, result: totals() },
      { kind: "notebook", title: "Analysis", visibility: "public", source: full });
    const visible = await view(chart.id);
    const entire = await view(analysis.id);
    for (const release of [visible, entire]) {
      const body = JSON.stringify(release);
      for (const secret of [owner.id, "local:", "releases/", "manifest"]) expect(body).not.toContain(secret);
      expect(release.local).toBe(false);
    }
    expect(visible.tables).toEqual(["result"]);
    expect(visible.source.files["model.tsx"]).toBe(tsx);
    expect(entire.tables).toEqual(["rows", "result"]);
    expect(entire.source.files["query.py"]).toBe(full.files["query.py"]);
    expect(entire.source.files[entry]).toContain("Methodology");
    expect(await json(await read(chart.id, owner.cookie))).toMatchObject({ local: true });
    expect((await download(chart.id, 1, "rows")).status).toBe(404);
    expect((await download(chart.id, 1, "__proto__")).status).toBe(404);
    expect((await download(chart.id, 2)).status).toBe(404);
    expect(await bytes(await download(analysis.id, 1, "rows"))).toEqual(raw);
  });

  it("gives the sandbox one read of an artifact's frozen table", async () => {
    const { id } = await publishChart();
    const ticket = await publicationApi(request("", {}, "?version=1"), s, id, "input");
    expect(ticket.status).toBe(200);
    const secret = await ticket.text();
    const consume = () => readInput(new Request(origin, { method: "POST", body: secret }), s, "selected");
    const response = await consume();
    expect(response.headers.get("X-Table-Format")).toBe("arrow");
    expect(await bytes(response)).toEqual(totals());
    expect((await consume()).status).toBe(404);
  });

  it("publishes an artifact without any table", async () => {
    const release = await publish(s, owner, {}, { kind: "artifact", target: "plain", title: "Hello", visibility: "public",
      source: { entry, files: { [entry]: '```tsx id="plain"\nexport default function Plain() { return <div>Hello</div> }\n```' } } });
    expect((await view(release.id)).tables).toEqual([]);
    expect((await download(release.id, 1)).status).toBe(404);
  });

  it("keeps private history private and stops serving a withdrawn dataset", async () => {
    const first = await publishDataset(12, "private");
    const { id } = first;
    expect((await read(id)).status).toBe(404);
    expect((await read(id, owner.cookie)).status).toBe(200);
    expect((await download(id, 1)).status).toBe(404);
    expect((await publicationApi(request("", {}, "?version=1"), s, id, "input")).status).toBe(404);
    const second = await publishDataset(12, "public", first);
    await publishDataset(42, "public", second);
    expect(await bytes(await download(id, 3))).toEqual(totals(42));
    for (const old of [1, 2]) expect((await download(id, old)).status).toBe(404);
    expect((await withdraw(id, 2)).status).toBe(409);
    expect((await withdraw(id, 3, reader.cookie)).status).toBe(404);
    expect((await withdraw(id, 3)).status).toBe(204);
    expect((await read(id)).status).toBe(404);
    expect((await download(id, 3)).status).toBe(404);
  });

  it("keeps unlisted datasets out of search and resolves their exact links", async () => {
    const release = await publishDataset(12, "unlisted", undefined, "Precinct aggregate");
    const search = async (q: string, cookie = "") =>
      (await json<Listing[]>(await publicationApi(request(cookie, undefined, "?q=" + encodeURIComponent(q)), s))).map(p => p.id);
    expect(await search("PRECINCT")).toEqual([]);
    expect(await search("precinct", owner.cookie)).toEqual([release.id]);
    expect(await search(release.id)).toEqual([release.id]);
    expect((await read(release.id)).status).toBe(200);
    await publishDataset(12, "public", release, "Precinct aggregate");
    expect(await search("PRECINCT")).toEqual([release.id]);
  });

  it("limits historical views and restore to the owner", async () => {
    const first = await publishDataset(12, "private");
    const { id } = first;
    await publishDataset(7, "public", first);
    const history = (cookie: string) => publicationApi(request(cookie, undefined, "?version=1"), s, id);
    expect((await history(reader.cookie)).status).toBe(404);
    expect((await history(owner.cookie)).status).toBe(200);
    const restore = (cookie: string, confirmed = true, visibility = "public") =>
      publicationApi(request(cookie, { from: 1, version: 2, confirmed, visibility }), s, id, "restore");
    expect((await restore(reader.cookie)).status).toBe(404);
    expect((await restore(owner.cookie, false)).status).toBe(400);
    expect((await restore(owner.cookie, true, "private")).status).toBe(409);
    expect(await json(await restore(owner.cookie))).toMatchObject({ version: 3 });
    expect(await bytes(await download(id, 3))).toEqual(totals());
    expect((await restore(owner.cookie)).status).toBe(409);
  });

  it("still renders pages published from the retired site editors and lets their owner withdraw them", async () => {
    // A notebook release: same row and snapshot, but bound to a hosted draft and without a CLI manifest.
    const bound = await publishChart();
    await db.updateTable("publication").set({ notebook_id: "hostedDraft1" }).where("id", "=", bound.id).execute();
    const row = await db.selectFrom("publication_release").selectAll().where("publication_id", "=", bound.id).executeTakeFirstOrThrow();
    const { manifest: _manifest, ...snapshot } = JSON.parse(row.snapshot) as Record<string, unknown>;
    await db.updateTable("publication_release").set({ snapshot: JSON.stringify(snapshot) }).where("publication_id", "=", bound.id).execute();
    expect(await json(await read(bound.id, owner.cookie))).toMatchObject({ local: false, tables: ["result"] });
    expect(await bytes(await download(bound.id, 1))).toEqual(totals());

    expect((await library(s, owner.id)).find(i => i.id === bound.id)).toMatchObject({ owned: true, visibility: "public" });

    // An artifact from the first editor has no publication row at all.
    const single = await s.store.createArtifact({ ownerId: owner.id, title: "Old", entry: "model.tsx", visibility: "public", runtime: "react" });
    const { hash } = await s.store.saveRevision(single.id, owner.id, { "model.tsx": "export default () => <b>Old</b>" }, "Saved", null);
    await s.store.publish(single.id, hash, { visibility: "public" });
    expect(await publishedModule(s, (await s.store.getArtifact(single.id))!, hash)).toMatchObject({ ok: true });

    for (const { id } of [bound, single]) {
      expect((await library(s)).map(i => i.id)).toContain(id);
      expect((await withdraw(id, 1, reader.cookie)).status).toBe(404);
      expect((await withdraw(id, 1)).status).toBe(204);
      expect((await library(s)).map(i => i.id)).not.toContain(id);
      expect((await s.store.getArtifact(id))?.visibility).toBe("private");
    }
  });

  it("keeps stars private and recents owner-only", async () => {
    const release = await publishDataset();
    await recordActivity(s, owner.id, release.id, "star");
    await recordActivity(s, owner.id, release.id, "view");
    await recordActivity(s, reader.id, release.id, "star");
    await expect(recordActivity(s, reader.id, release.id, "view")).rejects.toMatchObject({ status: 404 });
    expect((await library(s, owner.id)).find(i => i.id === release.id)?.viewed).toBeGreaterThan(0);
    expect((await library(s, reader.id)).find(i => i.id === release.id)).toMatchObject({ viewed: 0, starred: expect.any(Number) });
    expect((await library(s)).find(i => i.id === release.id)?.starred).toBe(0);
    await withdraw(release.id, 1);
    await expect(recordActivity(s, reader.id, release.id, "star")).rejects.toMatchObject({ status: 404 });
    expect((await library(s, reader.id)).some(i => i.id === release.id)).toBe(false);
  });

  it("lists everything the owner has published and nothing unfinished", async () => {
    const hidden = await publishDataset(12, "private", undefined, "Hidden");
    const draft = await s.store.createArtifact({ ownerId: owner.id, title: "Draft", entry: "model.tsx", runtime: "react" });
    const mine = await library(s, owner.id);
    expect(mine.find(i => i.id === hidden.id)).toMatchObject({ kind: "dataset", visibility: "private", owned: true });
    expect(mine.some(i => i.id === draft.id)).toBe(false);
    expect((await library(s, reader.id)).some(i => i.id === hidden.id)).toBe(false);
  });

  it("no longer forks or publishes through the browser API", async () => {
    const { id } = await publishDataset();
    expect((await publicationApi(request(reader.cookie, { version: 1 }), s, id, "fork")).status).toBe(404);
    expect(parseNotebook((await view(id)).source.files["index.notebook.md"]).blocks.map(b => b.language)).toEqual(["input"]);
  });
});
