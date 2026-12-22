import { expect, it } from "vitest";
import { notebookApi } from "../app/server/api/notebooks";
import { devSignIn } from "../app/server/api/dev";
import { createServices, type BlobBucket } from "../app/server/services";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects, type DialectName } from "./dialects";
import type { NotebookRevision } from "@models/protocol";

const origin = "http://localhost:2700";
it.each(Object.keys(dialects) as DialectName[])("private notebook revisions on %s", async dialect => {
  const db = dialects[dialect]();
  try {
    await migrateToLatest(db);
    const services = createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" },
      db, {} as BlobBucket);
    async function login(userId: string) {
      const response = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId }) }), services);
      return response.headers.getSetCookie().map(item => item.split(";")[0]).join("; ");
    }
    const owner = await login("author");
    const other = await login("reader");
    const api = (method: string, id?: string, body?: object, cookie = owner, query = "") =>
      notebookApi(new Request(origin + "/" + query, { method, headers: { cookie },
        body: JSON.stringify(body) }), services, id);
    const entry = "projects/test.notebook.md";
    const source = { entry, files: { [entry]: "# Test", "shared/analysis.py": "print(1)" } };
    expect((await api("GET", undefined, undefined, "")).status).toBe(401);
    expect((await api("POST", undefined, { ...source, entry: "../bad.notebook.md" })).status).toBe(400);
    const response = await api("POST", undefined, source);
    expect(response.status).toBe(201);
    const first = await response.json() as NotebookRevision;
    expect(first).toMatchObject(source);
    expect((await api("GET", first.id, undefined, other)).status).toBe(404);
    expect((await api("PUT", first.id, first, other)).status).toBe(404);
    expect(await (await api("GET", undefined, undefined, other)).json()).toEqual([]);
    const saves = await Promise.all(["one", "two"].map(title => api("PUT", first.id, { ...first, title })));
    expect(saves.map(r => r.status).sort()).toEqual([200, 409]);
    const saved = await saves.find(r => r.ok)!.json() as NotebookRevision;
    expect(await (await api("GET", first.id)).json()).toEqual(saved);
    expect(await (await api("GET", first.id, undefined, owner, "?revision=1")).json()).toEqual(first);
    expect(await (await api("GET")).json()).toEqual([{ entry, title: saved.title, id: first.id, version: 2 }]);

    // Autosaves replace the previous revision, unless it was run or the save conflicts.
    const exists = async (n: number) => (await api("GET", first.id, undefined, owner, "?revision=" + n)).status === 200;
    const autosave = (revision: string) => api("PUT", first.id, { ...saved, revision, replace: true });
    expect((await autosave("2")).status).toBe(200);
    expect([await exists(1), await exists(2), await exists(3)]).toEqual([true, false, true]);
    expect((await autosave("2")).status).toBe(409);
    expect(await exists(3)).toBe(true);
    const author = await db.selectFrom("notebook_revision").select("owner_id").where("id", "=", first.id).executeTakeFirstOrThrow();
    await db.insertInto("notebook_run").values({ id: "run", owner_id: author.owner_id, worker_id: "worker",
      notebook_id: first.id, revision: "3", created_at: 1, status: "completed" }).execute();
    expect((await autosave("3")).status).toBe(200);
    expect([await exists(3), await exists(4)]).toEqual([true, true]);

    const icon = { state: "TX", color: "mint", face: "Happy", hat: "Cap" };
    expect((await api("PATCH", first.id, { icon }, other)).status).toBe(404);
    expect((await api("PATCH", first.id, { icon: { ...icon, state: "ZZ" } })).status).toBe(400);
    expect((await api("PATCH", first.id, { icon })).status).toBe(204);
    const updated = { ...icon, face: "Wink" };
    expect((await api("PATCH", first.id, { icon: updated })).status).toBe(204);
    expect(await (await api("GET", first.id)).json()).toMatchObject({ ...source, revision: "4" });
    expect((await autosave("4")).status).toBe(200);
    expect(await (await api("GET")).json()).toMatchObject([{ icon: updated, version: 5 }]);
    expect(await (await api("GET", undefined, undefined, other)).json()).toEqual([]);
  } finally { await db.destroy(); }
});
