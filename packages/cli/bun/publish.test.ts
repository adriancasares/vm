import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseNotebook } from "@models/notebook";
import { discover } from "./project.ts";
import { execute, verify } from "./execution.ts";
import { prepare, part } from "./publish.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "models-publish-"));
  dirs.push(dir);
  writeFileSync(join(dir,"study.notebook.md"), [
    "# Forecast",
    '```input id="scores" ref="local/scores.json"', '```',
    '```sql id="results_all" inputs=["scores"]', 'select score from scores', '```',
    '```python id="results" inputs=["results_all"] outputs=["all","top"] src="./model.py"', '```',
    '```tsx id="chart" inputs=["results.all"] src="./chart.tsx"', '```',
  ].join("\n"));
  writeFileSync(join(dir,"scores.json"), '[{"score":12,"private":"do not publish"}]');
  writeFileSync(join(dir,"model.py"), 'output(inputs["results_all"], "all")\noutput(inputs["results_all"], "top")');
  writeFileSync(join(dir,"chart.tsx"), 'import { Chart } from "@models/ui"; export default () => <Chart/>');
  writeFileSync(join(dir,"unrelated.py"), "secret");
  const project = discover(dir)[0];
  await execute(project);
  return { project, dir };
}

test("presentation isolates view inputs and terminal results, standalone targets are minimal", async () => {
  const {project,dir} = await fixture();
  const {review} = await prepare(project);
  expect(JSON.stringify(review)).not.toContain("do not publish");
  expect(Object.keys(review.source.files)).toEqual(["study.notebook.md","chart.tsx"]);
  const doc = parseNotebook(review.source.files[review.source.entry]);
  expect(doc.blocks.find(b => b.language === "tsx")).toMatchObject({inputs:{all:"results_all_"}});
  expect(doc.inputs).toEqual({results_all_:"local/results_all_.arrow",results_top:"local/results_top.arrow"});
  expect(review.tables.map(t => t.name)).toEqual(["results_all_","results_top"]);
  const artifact = (await prepare(project,{target:"chart"})).review;
  expect(artifact.tables.map(t => t.name)).toEqual(["results_all_"]);
  expect(artifact.target).toBe("chart");
  expect(artifact.kind).toBe("artifact");
  expect(artifact.samples?.results_all_?.rows).toEqual([{ score: 12 }]);
  expect(artifact.excluded).toContain("model.py");
  expect(artifact.source.files[artifact.source.entry]).not.toContain("# Forecast");
  await expect(prepare(project,{target:"results"})).rejects.toThrow("Select one named output");
  const dataset = (await prepare(project,{target:"results.top"})).review;
  expect(dataset.target).toBe("results_top");
  expect(dataset.kind).toBe("dataset");
  expect(Object.keys(dataset.source.files)).toEqual(["study.notebook.md"]);
  expect(dataset.tables.map(t => t.name)).toEqual(["results_top"]);
  writeFileSync(join(dir,"scores.json"), '[{"score":34}]');
  await expect(prepare(project)).rejects.toThrow("stale");
}, 15000);

test("full includes only declared code and Arrow. Reproducible requires a matching replay", async () => {
  const {project,dir} = await fixture();
  const {review} = await prepare(project,{mode:"full"});
  expect(Object.keys(review.source.files)).toEqual(["study.notebook.md","model.py","chart.tsx"]);
  expect(review.tables.map(t => t.name)).toEqual(["scores","results_all","results.all","results.top"]);
  for (const target of ["chart","results.top"]) {
    const landing = (await prepare(project,{target,mode:"full"})).review;
    expect(landing.kind).toBe(target === "chart" ? "artifact" : "dataset");
    expect(landing.target).toBe(target);
    expect(landing.tables).toEqual(review.tables);
    expect(landing.source).toEqual(review.source);
    expect(landing.verified).toBeUndefined();
    expect(landing.id).not.toBe(review.id);
  }
  await expect(prepare(project,{mode:"reproducible"})).rejects.toThrow("--verify");
  await verify(project, () => {});
  expect((await prepare(project,{target:"chart", mode:"full"})).review.verified).toBe(true);
  expect((await prepare(project,{target:"chart"})).review.verified).toBeUndefined();
  expect((await prepare(project,{mode:"reproducible"})).review.tables).toEqual(review.tables);
  writeFileSync(project.file,readFileSync(project.file,"utf8") + "\nUpdated title\n");
  expect((await prepare(project,{mode:"full"})).review.verified).toBeUndefined();
  await expect(prepare(project,{mode:"reproducible"})).rejects.toThrow("--verify");
}, 15000);

test("upload bytes are limited by the approved plan, name, visibility and range", async () => {
  const {project} = await fixture();
  const {review,paths} = await prepare(project);
  const name = review.tables[0].name;
  const chunk = await part(project,{},review.id,name,3,10);
  expect(chunk).toEqual(readFileSync(paths.get(name)!).subarray(3,13));
  await expect(part(project,{},review.id,"scores",0,1)).rejects.toThrow("Unknown table");
  await expect(part(project,{},review.id,name,-1,10)).rejects.toThrow("Invalid");
  await expect(part(project,{},review.id,name,0,4*1024*1024+1)).rejects.toThrow("Invalid");
  await expect(part(project,{visibility:"public"},review.id,name,0,1)).rejects.toThrow("changed");
  writeFileSync(project.file,readFileSync(project.file,"utf8") + "\nMore prose\n");
  await expect(part(project,{},review.id,name,0,1)).rejects.toThrow("changed");
}, 15000);

test("publication destinations follow the notebook, preserve config and never follow links", async () => {
  const { destinations, remember } = await import("./destinations.ts");
  const { symlinkSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "models-bindings-"));
  dirs.push(dir);
  for (const name of ["one", "two"]) writeFileSync(join(dir, name + ".notebook.md"), "# Study");
  const [one, two] = discover(dir);
  const file = join(dir, "models.toml");
  writeFileSync(file, "# keep this\n");
  expect(() => remember(one, "Notebook1234")).toThrow();
  one.canPublish = true;
  expect(() => remember(one, "Notebook1234", "../x")).toThrow();
  remember(one, "Notebook1234");
  remember(one, "Notebook1234");
  remember(one, "Notebook5678");
  remember(one, "Artifact1234", "map");
  expect(destinations(discover(dir)[0]).map(row => row.id)).toEqual(["Notebook1234", "Notebook5678", "Artifact1234"]);
  expect(destinations(two)).toEqual([]);
  expect(readFileSync(file,"utf8")).toStartWith("# keep this");
  rmSync(file);
  symlinkSync(one.file, file);
  expect(() => remember(one, "Notebook1234")).toThrow();
  expect(readFileSync(one.file,"utf8")).toBe("# Study");
});
