import { afterEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listingLines, plain } from "./output.ts";
import { discover, listing, origin, resource, resolveOrigin } from "./project";
import { execute, verify } from "./execution.ts";

const dirs: string[] = [];
function directory() {
  const dir = mkdtempSync(join(tmpdir(), "models-test-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("titles, headings and filenames generate stable distinct URLs", () => {
  const dir = directory();
  const a = join(dir, "a.notebook.md");
  writeFileSync(a, '+++\ntitle = "Élection Night!"\n+++\n# Ignored');
  writeFileSync(join(dir, "b.notebook.md"), "# Election night");
  writeFileSync(join(dir, "County Map.notebook.md"), "No heading");
  const projects = discover(dir);
  expect(projects[0].path).toMatch(/^\/preview\/county-map-[a-f0-9]{12}$/);
  for (const project of projects.slice(1)) expect(project.path).toMatch(/^\/preview\/election-night-[a-f0-9]{12}$/);
  expect(projects[1].path).not.toBe(projects[2].path);
  writeFileSync(a, "# New title");
  expect(discover(dir)).toEqual(projects);
  expect(discover(a)).toEqual([projects[1]]);
});

test("slug migration and copied caches keep simultaneous projects distinct", () => {
  const dir = directory();
  mkdirSync(join(dir, ".models"));
  writeFileSync(join(dir, ".models/preview.json"), '{"one.notebook.md":"original"}');
  writeFileSync(join(dir, "one.notebook.md"), "# Renamed");
  const first = discover(dir);
  expect(first[0].path).toMatch(/^\/preview\/original-[a-f0-9]{12}$/);
  expect(discover(dir, first)).toEqual(first);
  const copy = directory();
  cpSync(dir, copy, { recursive: true });
  const second = discover(copy, first);
  expect(second[0].path).not.toBe(first[0].path);
  expect(discover(copy)).toEqual(second);
});

test("every reported block has a route, including declarations and named dependencies", () => {
  const dir = directory();
  writeFileSync(join(dir, "study.notebook.md"), [
    '```input id="raw" ref="datasets/example@1"', '```',
    '```python id="calc" inputs=["raw"] outputs=["totals"]', 'raise Exception()', '```',
    '```tsx id="chart" inputs=["calc.totals"] src="./chart.tsx"', '```',
  ].join("\n"));
  const projects = discover(dir);
  const report = listingLines(listing(projects), plain).join("\n");
  expect(report).toContain("← calc.totals");
  for (const id of ["raw", "calc", "chart"]) {
    const path = projects[0].path + "/" + id;
    expect(report).toContain(origin + path.replace("/preview/", "/notebook/local/"));
    if (id === "chart") expect(() => resource(projects, path)).toThrow("chart.tsx");
    else expect(resource(projects, path)).toMatchObject({item:{outputs:[{status:"blocked"}]}});
  }
  expect(resource(projects, projects[0].path + "/missing")).toBeUndefined();
  expect(resource(projects, "/preview/other/chart")).toBeUndefined();
});

test("table polls follow saved results independently of notebook edits", async () => {
  const dir = directory();
  const file = join(dir, "study.notebook.md");
  const code = '```sql id="counts"\nselect 1 as n\n```';
  writeFileSync(file, code);
  const projects = discover(dir);
  const [project] = projects;
  const path = project.path + "/counts";
  await execute(project);
  const first = resource(projects, path)!;
  expect(first.table).toEqual({ rows: [{ n: 1 }], total: 1, columns: ["n"] });
  const notebook = resource(projects, project.path)!;
  writeFileSync(file, "Notes\n\n" + code);
  expect(resource(projects, project.path, notebook.id)).toHaveProperty("summary");
  expect(resource(projects, path, first.id)).toBeNull();

  writeFileSync(file, code.replace("select 1", "select 2"));
  const next = await execute(project);
  const updated = resource(projects, path, first.id)!;
  expect(updated.table?.rows).toEqual([{ n: 2 }]);
  rmSync(next.outputs.counts.arrowPath!.replace(/\.arrow$/, ".json"));
  expect(resource(projects, path, updated.id)).toMatchObject({ item: { outputs: [{ status: "stale" }] } });
}, 15000);

test("preview files cannot escape the notebook directory", () => {
  const dir = directory();
  const file = join(dir, "one.notebook.md");
  const source = (path: string) => '```tsx id="view" src="' + path + '"\n```';
  writeFileSync(file, source("../outside.tsx"));
  const projects = discover(dir);
  const read = () => resource(projects, projects[0].path + "/view");
  expect(read).toThrow("escapes");
  symlinkSync(import.meta.path, join(dir, "link.tsx"));
  writeFileSync(file, source("./link.tsx"));
  expect(read).toThrow("Expected a local");
});

test("replay rejects undeclared dependencies and non-portable inputs", async () => {
  const dir = directory();
  const file = join(dir, "study.notebook.md");
  writeFileSync(file, [
    '```input id="votes" ref="local/data.json"', '```',
    '```python id="calc" inputs=["votes"] src="./calc.py"', '```',
  ].join("\n"));
  writeFileSync(join(dir,"data.json"), '[{"value":42}]');
  writeFileSync(join(dir,"calc.py"), 'output(inputs["votes"])');
  const [project] = discover(dir);
  await execute(project);
  await verify(project, () => {});
  writeFileSync(join(dir,"secret"),"secret");
  writeFileSync(join(dir,"calc.py"), 'open("secret").read()\noutput(inputs["votes"])');
  await execute(project);
  await expect(verify(project, () => {})).rejects.toThrow("secret");
}, 15000);

test("public pins download anonymously once per cache and again during a clean replay", async () => {
  const dir = directory();
  const file = join(dir,"study.notebook.md");
  writeFileSync(file, '```sql id="counts"\nselect 20 as n\n```');
  const [project] = discover(dir);
  const arrow = (await execute(project)).outputs.counts.arrowPath!;
  const calls:string[] = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async (url, init) => {
      expect(init?.headers).toBeUndefined();
      expect(init?.redirect).toBe("error");
      calls.push(String(url));
      return new Response(Bun.file(arrow), { headers: { "Content-Type":"application/vnd.apache.arrow.file" } });
    }) as typeof fetch;
    writeFileSync(file, '```input id="catalog" ref="datasets/USPres2024Co@1"\n```');
    await execute(project);
    expect((await execute(project)).outputs.catalog.cached).toBe(true);
    await verify(project, () => {});
    expect(calls).toEqual(Array(2).fill(origin + "/api/v1/publications/USPres2024Co/download?version=1"));
  } finally { globalThis.fetch = original; }
}, 15000);

test("named imports isolate cached tables from one pinned release and replay both", async () => {
  const file = join(directory(), "study.notebook.md");
  const fence = (info: string, body = "") => ["```" + info, body, "```", ""].join("\n");
  writeFileSync(file, fence('sql id="one"', "select 1 as n") + fence('sql id="two"', "select 2 as n"));
  const [project] = discover(file);
  const { one, two } = (await execute(project)).outputs;
  const input = (id: string, table: string) => fence(`input id="${id}" ref="datasets/Abcdef123456@3/${table}"`);
  writeFileSync(file, input("a", "Counties") + input("b", "analysis.states") +
    fence('sql id="diff" inputs=["a","b"]', "select b.n - a.n as gap from a, b"));
  const base = origin + "/api/v1/publications/Abcdef123456/download?version=3&table=";
  const calls: string[] = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async url => {
      calls.push(String(url));
      const result = String(url) === base + "Counties" ? one : String(url) === base + "analysis.states" ? two : null;
      return result ? new Response(Bun.file(result.arrowPath!), { headers: { "Content-Type": "application/vnd.apache.arrow.file" } })
        : new Response(null, { status: 404 });
    }) as typeof fetch;
    expect((await execute(project, { target: "a" })).outputs.a.sample).toEqual([{ n: 1 }]);
    expect(calls).toEqual([base + "Counties"]);
    expect((await execute(project)).outputs.diff.sample).toEqual([{ gap: 1 }]);
    expect((await execute(project)).outputs.diff.cached).toBe(true);
    await verify(project, () => {});
    expect(calls).toEqual([base + "Counties", base + "analysis.states", base + "Counties", base + "analysis.states"]);
    writeFileSync(file, input("a", "missing"));
    await expect(execute(project)).rejects.toThrow("datasets/Abcdef123456@3/missing");
  } finally { globalThis.fetch = original; }
}, 20000);

test("environment selection overrides the other valid host and never aliases staging to production", () => {
  const local = "http://localhost:2700";
  const production = "https://votermodels.com";
  expect(resolveOrigin(undefined, "")).toBe(production);
  expect(resolveOrigin(undefined, local)).toBe(local);
  expect(resolveOrigin("local", production)).toBe(local);
  expect(resolveOrigin("production", local)).toBe(production);
  for (const invalid of ["staging", "prodution", "", "https://example.org"]) {
    expect(() => resolveOrigin(invalid, production)).toThrow(/--env/);
  }
  expect(() => resolveOrigin(undefined, "https://example.org")).toThrow(/MODELS_ORIGIN/);
});
