import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NotebookRevision } from "@models/protocol";
import { expect, test } from "bun:test";
import { origin, serve } from "./cli";
import { discover } from "./project";

test("paired editing limits writes to the current source and detects external changes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "models-edit-"));
  const entry = "study.notebook.md";
  const text = '# Test\n\n```sql id="rows" src="./rows.sql"\n```';
  writeFileSync(join(dir, entry), text);
  writeFileSync(join(dir, "rows.sql"), "select 1");
  writeFileSync(join(dir, "other.sql"), "select 9");
  const [project] = discover(dir);
  const token = crypto.randomUUID();
  project.access = { token, invitations: [] };
  const server = serve([project], 0);
  try {
    const { nonce } = await (await fetch(new URL("/pair", server.url), {
      method: "POST", headers: { Origin: origin },
    })).json() as { nonce: string };
    const headers = { Origin: origin, Authorization: "Bearer " + createHmac("sha256", token).update(nonce).digest("hex") };
    const get = async () => (await fetch(new URL("/artifact?path=" + project.path, server.url), { headers }))
      .json() as Promise<{ editable?: NotebookRevision }>;
    const post = (changes: Record<string, string>, revision = "", path = project.path, route = "/edit") =>
      fetch(new URL(route, server.url), { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ path, revision, changes }) });
    expect((await get()).editable).toBeUndefined();
    expect((await post({})).status).toBe(403);
    project.canEdit = true;
    const source = (await get()).editable!;
    expect(source.files).toEqual({ [entry]: text, "rows.sql": "select 1" });
    expect((await post({}, "", project.path, "/run")).status).toBe(403);
    expect((await post({}, "", project.path, "/plan")).status).toBe(403);
    expect((await post({}, source.revision, project.path + "/rows")).status).toBe(403);
    for (const changes of [
      { "other.sql": "overwrite" }, { "../other.sql": "" }, { "rows.sql": "x".repeat(262145) },
      { [entry]: text.replace("rows.sql", "other.sql") },
      { [entry]: '```input id="data" ref="local/data.json"\n```' },
    ] as Record<string, string>[]) {
      expect((await post(changes, source.revision)).status).toBe(400);
    }
    const next = { [entry]: text.replace("Test", "Changed"), "rows.sql": "select 2" + " ".repeat(5000) };
    const response = await post(next, source.revision);
    expect(response.status).toBe(200);
    const saved = (await get()).editable!;
    expect(saved.files).toEqual(next);
    expect(await response.json()).toEqual({ revision: saved.revision });
    expect((await post(source.files, source.revision)).status).toBe(409);
    writeFileSync(join(dir, "rows.sql"), "external");
    expect((await post(source.files, saved.revision)).status).toBe(409);
    expect(readFileSync(join(dir, entry), "utf8")).toBe(next[entry]);
    expect(readFileSync(join(dir, "rows.sql"), "utf8")).toBe("external");
    rmSync(join(dir, "rows.sql"));
    symlinkSync("other.sql", join(dir, "rows.sql"));
    expect((await post(next, saved.revision)).status).toBe(400);
    expect(readFileSync(join(dir, "other.sql"), "utf8")).toBe("select 9");
  } finally {
    await server.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
});
