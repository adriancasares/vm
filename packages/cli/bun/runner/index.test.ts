import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runNotebook, snapshot, table, type Progress } from "./index.ts";

const dirs: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "models-run-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const path of dirs.splice(0)) rmSync(path, { recursive: true, force: true });
});
const block = (hint: string, body = "") => ["```" + hint, body, "```", ""].join("\n");
const fixture = [
  block('input id="votes" ref="local/votes.csv"'),
  block('sql id="totals" inputs=["votes"] src="./votes.sql"'),
  block('python id="project" inputs=["totals"] src="./model.py" outputs=["all","top"]'),
  block('tsx id="chart" inputs=["project.all"]', 'export default () => <p>Results</p>'),
  block('sql id="unrelated"', 'select 11 other_value')
].join("\n");
const program = 'df = inputs["totals"].to_pandas()\noutput(df, "all")\noutput(df.head(1), "top")';
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

test("targeted run, cache reuse, deterministic replay, stale propagation and failure recovery", async () => {
  const dir = folder();
  const file = join(dir, "counts.notebook.md");
  const py = join(dir, "model.py");
  const csv = "id,n\n01001,20\n01003,30\n";
  writeFileSync(file, fixture);
  writeFileSync(py, program);
  writeFileSync(join(dir, "votes.csv"), csv);
  writeFileSync(join(dir, "votes.sql"), "select id, n::integer as count from votes order by id");
  expect(snapshot(file).status).toBe("idle");
  const events: Progress[] = [];
  const first = await runNotebook(file, { target: "chart", onProgress: m => events.push(m) });
  expect(events).toContainEqual({ block: "project", status: "completed", outputs: { "project.all": 2, "project.top": 1 }, durationMs: expect.any(Number) });
  expect(first.status).toBe("completed");
  expect(first.outputs.votes.fileHash).toBe(hash(csv));
  expect(first.outputs.votes.sample?.[0]).toEqual({ id: "01001", n: "20" });
  expect(first.outputs["project.top"].columns).toEqual(["id", "count"]);
  expect(first.outputs["project.all"].rows).toBe(2);
  expect(first.outputs.unrelated.status).toBe("uncomputed");
  expect(table(file, "project.top")).toEqual({ rows: [{ id: "01001", count: 20 }], total: 1 });
  const all = await runNotebook(file);
  expect(all.outputs["project.top"].cached).toBe(true);
  expect(all.outputs.unrelated.cached).toBe(false);
  expect(hash(readFileSync(all.outputs.totals.arrowPath!))).toBe(first.outputs.totals.hash!);
  const replay = await runNotebook(file, { force: true });
  expect(replay.outputs["project.top"].hash).toBe(first.outputs["project.top"].hash);
  expect(replay.outputs.votes.cached).toBe(false);
  writeFileSync(file, "# New title\n\n" + fixture);
  expect(snapshot(file).outputs.totals.status).toBe("current");
  writeFileSync(py, 'raise ValueError("could not compute")');
  const stale = snapshot(file);
  expect(stale.outputs.totals.status).toBe("current");
  expect(stale.outputs["project.top"].status).toBe("stale");
  expect(stale.outputs.chart.status).toBe("stale");
  await expect(runNotebook(file, { target: "project.top" })).rejects.toThrow("could not compute");
  const failed = snapshot(file);
  expect(failed.outputs["project.all"].status).toBe("failed");
  expect(failed.outputs.chart.status).toBe("blocked");
  expect(table(file, "project.top").total).toBe(1);
  writeFileSync(py, program);
  const recovered = await runNotebook(file);
  expect(recovered.outputs["project.top"].cached).toBe(false);
  expect(recovered.outputs.totals.cached).toBe(true);
  writeFileSync(join(dir, "votes.csv"), csv + "01005,42\n");
  expect(snapshot(file).outputs.chart.status).toBe("stale");
  expect(snapshot(file).outputs.unrelated.status).toBe("current");
  expect((await runNotebook(file)).outputs["project.all"].rows).toBe(3);
}, 30000);

test("errors point at the author's code instead of library internals", async () => {
  const dir = folder();
  const file = join(dir, "broken.notebook.md");
  async function failure(source: string) {
    writeFileSync(file, source);
    return runNotebook(file).then(() => "", error => (error as Error).message);
  }
  const sql = await failure(block('sql id="q"', "selec 1"));
  expect(sql).toStartWith("q: Parser Error");
  expect(sql).toContain("LINE 1: selec 1");
  const python = await failure(block('python id="p"', 'import json\njson.loads("{")'));
  expect(python).toStartWith('p: line 2: json.loads("{")\njson.decoder.JSONDecodeError');
  expect(await failure(block('python id="p"', "def broken("))).toContain("SyntaxError");
  expect(await failure(block('python id="p"', "x = 1"))).toContain("Emit each declared table");
  for (const text of [sql, python]) expect(text).not.toMatch(/Traceback|site-packages/);
}, 15000);

test("superseded tables are removed while cached results and run history stay", async () => {
  const dir = folder();
  const file = join(dir, "again.notebook.md");
  const write = (n: number) => writeFileSync(file, block('sql id="kept"', "select 1 as a") + block('sql id="edited"', "select " + n + " as b"));
  write(1);
  const first = await runNotebook(file);
  write(2);
  const second = await runNotebook(file);
  expect(second.outputs.kept.arrowPath).toBe(first.outputs.kept.arrowPath!);
  expect(existsSync(second.outputs.kept.arrowPath!)).toBe(true);
  const last = await runNotebook(file, { force: true });
  expect(existsSync(first.outputs.kept.arrowPath!)).toBe(false);
  expect(existsSync(second.outputs.edited.arrowPath!)).toBe(false);
  expect(table(file, "edited").rows).toEqual([{ b: 2 }]);
  const runs = join(dir, ".models", "runs", "again.notebook.md");
  expect(readdirSync(join(runs, first.id!))).toEqual(["run.json"]);
  expect(readdirSync(join(runs, last.id!))).toContain("kept.arrow");
}, 15000);

test("clear keeps samples and downstream freshness but removes nonterminal Arrow data", async () => {
  const dir = folder();
  const file = join(dir, "clear.notebook.md");
  writeFileSync(file, block('sql id="many"', "select i from range(12) t(i)") +
    block('sql id="few" inputs=["many"]', "select sum(i) as total from many") + block('clear id="discard"'));
  const { outputs } = await runNotebook(file);
  expect(outputs.many.status).toBe("cleared");
  expect(outputs.many.rows).toBe(12);
  expect(outputs.many.sample).toHaveLength(5);
  expect(outputs.many.arrowPath).toBeUndefined();
  expect(() => table(file, "many")).toThrow("cleared");
  expect(outputs.few.status).toBe("current");
  expect(table(file, "few").rows[0].total).toBe(66);
  const restored = await runNotebook(file, { target: "many" });
  expect(existsSync(restored.outputs.many.arrowPath!)).toBe(true);
}, 15000);

test("overrides persist for dataset pins, and no local source escapes via symlink", async () => {
  const dir = folder();
  const file = join(dir, "data.notebook.md");
  const input = join(folder(), "external.json");
  writeFileSync(file, block('input id="catalog" ref="datasets/table@1"'));
  writeFileSync(input, '[{"id":7}]');
  expect(snapshot(file).outputs.catalog.status).toBe("blocked");
  await runNotebook(file, { inputs: { catalog: input } });
  expect(snapshot(file).outputs.catalog.status).toBe("current");
  expect((await runNotebook(file)).outputs.catalog.cached).toBe(true);
  writeFileSync(file, block('input id="catalog" ref="datasets/table@2"'));
  expect(snapshot(file).outputs.catalog.status).toBe("blocked");
  symlinkSync(input, join(dir, "secret.json"));
  writeFileSync(file, block('input id="catalog" ref="local/secret.json"'));
  expect(snapshot(file).outputs.catalog.status).toBe("blocked");
  await expect(runNotebook(file)).rejects.toThrow("symlink");
}, 15000);

test("pinned raw input verification and isolated input paths", async () => {
  const dir = folder();
  const file = join(dir, "raw.notebook.md");
  const blob = "hello";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(blob) });
  try {
    const pin = { url: server.url.href, sha256: hash(blob), bytes: blob.length };
    const writePin = () => writeFileSync(join(dir, "raw.json"), JSON.stringify({ "test.txt": pin }));
    writeFileSync(file, '+++\nrun = "local"\n+++\n' + block('input id="raw" ref="raw/test.txt"') +
      block('python id="data" inputs=["raw"]', 'output([{"message": inputs["raw"].read_text()}])'));
    writePin();
    await runNotebook(file);
    expect(table(file, "data").rows).toEqual([{ message: blob }]);
    pin.sha256 = "0".repeat(64);
    writePin();
    await expect(runNotebook(file)).rejects.toThrow("does not match");
    expect(snapshot(file).outputs.data.status).toBe("blocked");
  } finally { await server.stop(true); }
}, 15000);

test("Parquet and Arrow round trip and large intermediates cannot be mistaken for full data", async () => {
  const dir = folder();
  const file = join(dir, "io.notebook.md");
  writeFileSync(file, block('python id="generate"',
    'import pyarrow as pa, pyarrow.parquet as pq\nt=pa.table({"id": ["01001"]})\npq.write_table(t, "area.parquet")\noutput(t)'));
  const { outputs } = await runNotebook(file);
  writeFileSync(file, block('input id="original" ref="files/file@1"') +
    block('input id="area" ref="local/area.parquet"') +
    block('sql id="joined" inputs=["original", "area"]', "select id from original join area using (id)") +
    block('sql id="large"', "select repeat('x', 10000) as label from range(1000)"));
  const run = await runNotebook(file, { inputs: { original: outputs.generate.arrowPath! } });
  expect(table(file, "joined").rows).toEqual([{ id: "01001" }]);
  expect(run.outputs.large.rows).toBe(1000);
  expect(run.outputs.large.sample).toHaveLength(1);
  expect(() => table(file, "large")).toThrow("too large");
}, 15000);
