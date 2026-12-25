import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliReview, LocalPreviewTable } from "@models/protocol";
import { origin, serve } from "./cli.ts";
import { discover } from "./project.ts";

test("paired browser gets only registered previews, with explicit run and review permissions", async () => {
  const dir = mkdtempSync(join(tmpdir(),"models-bridge-"));
  const source = 'import { Chart } from "@models/ui"; export default () => <Chart/>';
  writeFileSync(join(dir,"study.notebook.md"), [
    '```input id="votes" ref="local/votes.json"', '```',
    '```tsx id="view" inputs=["votes"]', source, '```',
  ].join("\n"));
  writeFileSync(join(dir,"votes.json"), '[{"n":3}]');
  const projects = discover(dir);
  const project = projects[0];
  const code = crypto.randomUUID();
  project.access = { token: crypto.randomUUID(), invitations: [
    { code, expires: Date.now() + 60000 }, { code: "old", expires: Date.now() - 1 },
  ] };
  const server = serve(projects, 0);
  try {
    const pair = (host:string,path = project.path, invite: string = code) => fetch(new URL("/pair?path=" + path, server.url),
      { method:"POST", headers:{ Origin:host, ...(invite ? { Authorization:"Bearer " + invite } : {}) } });
    expect((await pair("https://example.org")).status).toBe(403);
    expect((await pair(origin,"/unknown")).status).toBe(403);
    expect((await pair(origin,project.path,"old")).status).toBe(403);
    expect(await (await pair(origin,project.path,"")).json()).toEqual({nonce:expect.any(String)});
    const response = await pair(origin);
    expect(response.status).toBe(200);
    expect((await pair(origin)).status).toBe(403);
    const { nonce, grant } = await response.json() as {nonce:string; grant:string};
    const headers = { Origin:origin, Authorization:"Bearer " + createHmac("sha256",grant).update(nonce).digest("hex") };
    const endpoint = new URL("/artifact?path=" + project.path + "/view", server.url);
    const preflight = await fetch(endpoint, { method:"OPTIONS", headers:{ Origin:origin } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect((await fetch(endpoint, { headers:{ Origin:origin } })).status).toBe(403);
    expect((await fetch(endpoint, { headers:{ ...headers, Origin:"https://example.org" } })).status).toBe(403);
    const payload = await (await fetch(endpoint, {headers})).json() as {source:string; table:LocalPreviewTable; id:string};
    expect(payload.source).toBe(source);
    expect(payload.table.rows).toEqual([{n:3}]);
    expect(JSON.stringify(payload)).not.toContain(dir);
    endpoint.searchParams.set("since",payload.id);
    expect((await fetch(endpoint,{headers})).status).toBe(204);
    const input = new URL("/artifact?path=" + project.path + "/votes", server.url);
    const votes = await (await fetch(input, { headers })).json() as { id:string; table:LocalPreviewTable };
    expect(votes.table.rows).toEqual([{n:3}]);
    input.searchParams.set("since", votes.id);
    const entry = join(dir, "study.notebook.md");
    writeFileSync(entry, "More context\n\n" + readFileSync(entry, "utf8"));
    expect((await fetch(input, { headers })).status).toBe(204);
    expect((await fetch(endpoint, { headers })).status).toBe(204);
    writeFileSync(join(dir,"votes.json"), '[{"n":4}]');
    expect((await fetch(input, { headers })).status).toBe(200);
    expect((await fetch(endpoint,{headers})).status).toBe(200);
    const post = (route:string, body:unknown = {path:project.path}) => fetch(new URL(route,server.url), {
      method:"POST", headers:{...headers, "Content-Type":"application/json"}, body:JSON.stringify(body),
    });
    for (const route of ["/plan","/part","/run","/publish"]) expect((await post(route)).status).toBe(403);
    project.canRun = true;
    expect((await post("/run")).status).toBe(200);
    expect((await post("/plan")).status).toBe(403);
    project.canPublish = true;
    expect((await post("/plan",{path:"/other"})).status).toBe(403);
    const review = await (await post("/plan")).json() as CliReview;
    expect(review.tables.map(t => t.name)).toEqual(["votes"]);
    const chunk = {path:project.path, id:review.id, name:"votes", offset:0, length:6};
    expect(await (await post("/part",chunk)).text()).toBe("ARROW1");
    expect((await post("/part",{...chunk, id:"0".repeat(64)})).status).toBe(400);
    expect((await post("/publish")).status).toBe(403);
  } finally {
    await server.stop(true);
    rmSync(dir, {recursive:true,force:true});
  }
},15000);
