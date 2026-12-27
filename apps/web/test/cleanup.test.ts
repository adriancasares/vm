import Sqlite from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { expect, it } from "vitest";
import { arrow } from "../../../packages/data/test/fixture";
import { publicationApi } from "../app/server/api/publications";
import { library } from "../app/server/library";
import { migrateToLatest } from "../app/server/store/migrations";
import type { Database } from "../app/server/store/schema";
import { plan, retiredTables, type Rows } from "../scripts/cleanup-plan";
import { login, origin, publish, testServices } from "./publish";

const entry = "study.notebook.md";
const input = '```input id="result" ref="local/result"\n```';

async function setup() {
  const raw = new Sqlite(":memory:");
  const db = new Kysely<Database>({ dialect: new SqliteDialect({ database: raw }) });
  const { s, files } = testServices(db);
  await migrateToLatest(db);
  const user = await login(s, "owner");
  const all = (table: string) => raw.prepare(`select * from "${table}"`).all();
  const rows = () => ({
    publications: all("publication"), releases: all("publication_release"), artifacts: all("artifact"),
    revisions: all("revision"), revisionFiles: all("revision_file"), runs: all("notebook_run"), datasets: all("dataset"),
    drafts: raw.prepare("select id, owner_id, title from notebook_revision as r where version = (select max(version) from notebook_revision where id = r.id)").all(),
  }) as Rows;
  const text = (key: string) => { files.set(key, new ArrayBuffer(1)); };

  /** A page the retired site made, in the shape it stored. */
  async function hosted(id: string, options: { tables?: Record<string, string>; notebook?: string; kind?: "artifact" | "dataset" } = {}) {
    const { tables = {}, notebook = "draft" + id.slice(5), kind = "dataset" } = options;
    await db.insertInto("publication").values({ id, owner_id: user.id, notebook_id: notebook, kind, uid: "u", output: null,
      title: "It's " + id, description: "", visibility: "public", sharing: "final", version: 1, updated_at: 1 }).execute();
    await db.insertInto("publication_release").values({ publication_id: id, version: 1, revision: "1", created_at: 1,
      snapshot: JSON.stringify({ source: { entry, files: { [entry]: input } }, tables, primary: Object.keys(tables)[0], visibility: "public", sharing: "final" }) }).execute();
    for (const key of Object.values(tables)) text(key);
  }
  const run = (id: string, notebook: string, worker: string, keys: string[] = []) => {
    keys.forEach(text);
    return db.insertInto("notebook_run").values({ id, owner_id: user.id, worker_id: worker, notebook_id: notebook, revision: "1",
      created_at: 1, status: "completed", retained: JSON.stringify(keys.map(key => ({ key }))) } as never).execute();
  };
  function apply(result: ReturnType<typeof plan>) {
    for (const key of result.objects) files.delete(key);
    raw.exec(result.sql.join("\n"));
  }
  return { raw, db, s, files, user, rows, hosted, run, text, apply };
}

const cliPage = (t: Awaited<ReturnType<typeof setup>>, title = "CLI page") =>
  publish(t.s, t.user, { result: arrow({ total: [12] }) }, { kind: "dataset", visibility: "public", title, target: "result",
    source: { entry, files: { [entry]: input } } });

it("deletes hosted content and keeps CLI pages readable", async () => {
  const t = await setup();
  const { id } = await cliPage(t);
  await t.hosted("AAAAAhosted1", { tables: { result: "releases/runs/r1/x/result" } });
  await t.run("r1", "drafthosted1", "worker", ["runs/r1/x/result"]);
  await t.db.insertInto("notebook_revision").values({ id: "drafthosted1", owner_id: t.user.id, version: 1, entry, title: "Draft", files: "{}", created_at: 1 }).execute();
  const { id: artifact } = await t.s.store.createArtifact({ ownerId: t.user.id, title: "Old map", visibility: "public", entry: "model.tsx", runtime: "1" });
  const { hash } = await t.s.store.saveRevision(artifact, t.user.id, { "model.tsx": "x" }, null, null);
  const old = [`artifacts/${artifact}/${hash}/model.tsx`, `compiled/v1/${artifact}/${hash}.json`, "datasets/BBBBBupload1"];
  old.forEach(t.text);
  await t.db.insertInto("dataset").values({ id: "BBBBBupload1", owner_id: t.user.id, name: "a.csv", bytes: 1, rows: 1, columns: 1, status: "private", created_at: 1 }).execute();
  await t.db.insertInto("library_activity").values([id, "AAAAAhosted1"].map(content_id => ({ user_id: t.user.id, content_id, starred: 1, viewed: 1 }))).execute();

  const result = plan(t.rows());
  expect(result.keep.map(e => e.id)).toEqual([id]);
  expect(result.remove.map(e => e.id).sort()).toEqual(["AAAAAhosted1", "BBBBBupload1", artifact, "drafthosted1"].sort());
  expect(result.objects).toEqual([...old, "releases/runs/r1/x/result", "runs/r1/x/result"].sort());
  t.apply(result);

  for (const table of retiredTables) expect(t.raw.prepare(`select count(*) as n from "${table}"`).get()).toEqual({ n: 0 });
  expect([...t.files.keys()].filter(key => !key.startsWith("staging/"))).toEqual([expect.stringMatching(/^releases\/cli\//)]);
  const response = await publicationApi(new Request(origin + "/?version=1"), t.s, id, "download");
  expect(response.status).toBe(200);
  expect((await library(t.s, t.user.id)).filter(i => i.owned)).toMatchObject([{ id, starred: 1 }]);
  expect(plan(t.rows())).toMatchObject({ remove: [], objects: [], keep: [{ id }] });
});

it("recognizes the first CLI releases, and still does after their runs are gone", async () => {
  const t = await setup();
  const { createHash } = await import("node:crypto");
  const uploads = (owner: string) => "releases/cli/" + createHash("sha256").update(owner).digest("hex") + "/abc-1";
  await t.hosted("AAAAAbyrun01", { notebook: "early1" });
  await t.run("r1", "early1", "local-cli");
  await t.hosted("AAAAAbytable", { tables: { result: uploads(t.user.id) } });
  // A site copy of someone else's CLI page shares their upload. The copy goes and the bytes stay.
  await t.hosted("AAAAAcopied1", { tables: { result: uploads("someone else") } });
  const result = plan(t.rows());
  expect(result.keep.map(e => e.id).sort()).toEqual(["AAAAAbyrun01", "AAAAAbytable"]);
  expect(result.remove.map(e => e.id)).toEqual(["AAAAAcopied1"]);
  expect(result.objects).toEqual([]);
  t.apply(result);
  expect(plan(t.rows())).toMatchObject({ remove: [], keep: [{ id: "AAAAAbyrun01" }, { id: "AAAAAbytable" }] });
});

it("keeps old content that a CLI page still loads", async () => {
  const t = await setup();
  await t.db.insertInto("dataset").values({ id: "BBBBBupload1", owner_id: t.user.id, name: "a.csv", bytes: 1, rows: 1, columns: 1, status: "public", created_at: 1 }).execute();
  const shared = { result: "releases/runs/r1/x/result" };
  await t.hosted("AAAAAused001", { tables: shared });
  await t.hosted("AAAAAunused1", { tables: shared });
  const { id } = await publish(t.s, t.user, { result: arrow({ total: [12] }) }, { kind: "notebook", visibility: "public", title: "CLI notebook",
    source: { entry, files: { [entry]: "Uses BBBBBupload1 and AAAAAused001.\n\n" + input } } });
  const result = plan(t.rows());
  expect(result.keep).toMatchObject([{ id }, { id: "AAAAAused001", reason: "used by " + id }, { id: "BBBBBupload1" }]);
  expect(result.remove.map(e => e.id)).toEqual(["AAAAAunused1"]);
  expect(result.objects).toEqual([]);
});

it("changes the code whenever the deletion changes", async () => {
  const t = await setup();
  await t.hosted("AAAAAhosted1");
  const first = plan(t.rows()).fingerprint;
  expect(plan(t.rows()).fingerprint).toBe(first);
  await t.hosted("AAAAAhosted2");
  expect(plan(t.rows()).fingerprint).not.toBe(first);
});
