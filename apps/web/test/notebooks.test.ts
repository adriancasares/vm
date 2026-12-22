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
  } finally { await db.destroy(); }
});
