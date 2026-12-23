import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { fetchGroup, fetchRaw, readRaw } from "../src/raw.ts";
import { runNotebook } from "../src/run.ts";

const csv = "id,votes\n01001,42\n02013,7\n";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const uv = spawnSync("uv", ["--version"]).status === 0;
let server: Server;
let url: string;
let hits = 0;
let dir: string;

beforeAll(async () => {
  server = createServer((_request, response) => { hits++; response.end(csv); });
  await new Promise<void>(done => { server.listen(0, "127.0.0.1", done); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/votes.csv`;
});
afterAll(() => { server.close(); });
const path = process.env.PATH;
/** Stand in for Wrangler, so no test reaches the real backup. */
function backup(script: string) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pnpm"), `#!/bin/sh\nwhile [ "$1" != --file ]; do shift; done\n${script}\n`, { mode: 0o755 });
  process.env.PATH = bin + ":" + path;
}
beforeEach(() => {
  hits = 0;
  dir = mkdtempSync(join(tmpdir(), "models-cli-"));
  backup("exit 1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { process.env.PATH = path; vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

const fence = (info: string, code = "") => "```" + info + "\n" + code + "\n```\n\n";
const clean = '+++\nrun = "local"\n+++\n\n' + fence('input id="source" ref="raw/votes.csv"') +
  fence('python id="counts" inputs=["source"]', `import csv, pathlib
import pyarrow as pa
assert isinstance(inputs["source"], pathlib.Path)
with inputs["source"].open() as f:
    rows = [dict(id=r["id"], votes=float(r["votes"])) for r in csv.DictReader(f)]
print("a cell can print")
output(pa.Table.from_pylist(rows))`) +
  fence('sql id="double" inputs=["counts"]', "SELECT id, votes * 2 AS votes FROM counts ORDER BY id");

function notebook(text = clean, name = "clean") {
  const path = join(dir, name + ".notebook.md");
  writeFileSync(path, text);
  return path;
}
function pin(change = {}) {
  writeFileSync(join(dir, "raw.json"), JSON.stringify({ "votes.csv": {
    url, sha256: sha256(csv), bytes: csv.length, license: "CC0-1.0", retrieved: "2026-12-23", ...change,
  } }));
}
const cache = () => join(dir, "cache");
const main = (...args: string[]) => spawnSync(process.execPath,
  [fileURLToPath(new URL("../src/main.ts", import.meta.url)), ...args], { encoding: "utf8" });

it("rejects a source that does not match its pin and keeps nothing", async () => {
  pin({ sha256: "0".repeat(64) });
  await expect(runNotebook(notebook(), { cache: cache() })).rejects.toThrow("source changed");
  pin({ bytes: 5 });
  await expect(runNotebook(notebook(), { cache: cache() })).rejects.toThrow("larger than the 5 bytes");
  expect(readdirSync(cache(), { recursive: true }).filter(f => String(f).includes("votes"))).toEqual([]);
});

it("restores the pinned bytes from the backup when a source changed, and refuses damaged ones", async () => {
  const old = csv.replace("42", "41");
  const file = { url, sha256: sha256(old), bytes: old.length, license: "CC0-1.0", retrieved: "2026-12-23" };
  backup("printf damaged > \"$2\"");
  await expect(fetchRaw("votes.csv", file, cache())).rejects.toThrow("source changed");
  writeFileSync(join(dir, "old"), old);
  backup(`cp "${join(dir, "old")}" "$2"`);
  expect(readFileSync(await fetchRaw("votes.csv", file, cache()), "utf8")).toBe(old);
});

it("gives a group of raw files as one directory", async () => {
  const file = { url, sha256: sha256(csv), bytes: csv.length, license: "CC0-1.0", retrieved: "2026-12-23" };
  const write = (files: object) => writeFileSync(join(dir, "raw.json"), JSON.stringify({ precincts: { files } }));
  write({ "../a.csv": file });
  expect(() => readRaw(dir, "precincts")).toThrow('invalid file name "../a.csv"');
  write({ "a.csv": file, "b.csv": { ...file, sha256: "no" } });
  expect(() => readRaw(dir, "precincts")).toThrow("precincts/b.csv: expected url");
  write({ "a.csv": file, "b.csv": file });
  const pin = readRaw(dir, "precincts");
  if (!("files" in pin)) throw Error("Expected a group");
  const to = await fetchGroup("precincts", pin.files, cache(), join(dir, "group"));
  expect(readdirSync(to)).toEqual(["a.csv", "b.csv"]);
  expect(readFileSync(join(to, "b.csv"), "utf8")).toBe(csv);
});

it("names missing declarations before downloading", async () => {
  await expect(runNotebook(notebook(), { cache: cache() })).rejects.toThrow('Add "votes.csv" to');
  pin();
  const hosted = clean + fence('input id="units" ref="datasets/USCounty2024@1"');
  await expect(runNotebook(notebook(hosted), { cache: cache() })).rejects.toThrow("--input units=file.arrow");
  await expect(runNotebook(notebook(), { cache: cache(), inputs: { source: "x.csv" } })).rejects.toThrow("raw files come from raw.json");
  await expect(runNotebook(notebook(), { cache: cache(), inputs: { typo: "x.csv" } })).rejects.toThrow("no such input");
  expect(hits).toBe(0);
});

it.skipIf(!uv)("runs from the verified cache, records and checks computed results, then feeds another notebook", async () => {
  pin();
  const path = notebook();
  await expect(runNotebook(path, { cache: cache(), check: true })).rejects.toThrow("counts: no entry in expected.json");
  const { out, results } = await runNotebook(path, { cache: cache(), update: true });
  expect(hits).toBe(1);
  expect(out).toBe(join(dir, ".models/out/clean"));
  expect(readdirSync(out!).sort()).toEqual(["counts.arrow", "double.arrow"]);
  // Fixed vector, written out from the documented lines.
  const lines = '[["id","string"],["votes","double"]]\n["01001",42.0]\n["02013",7.0]\n';
  expect(results.counts).toEqual({ rows: 2, hash: "6d471f5070e24eb8e830903afbf252226b4a47bd8a75d185dabf6f5aa8805d4f" });
  expect(sha256(lines)).toBe("6d471f5070e24eb8e830903afbf252226b4a47bd8a75d185dabf6f5aa8805d4f");
  await runNotebook(path, { cache: cache(), check: true });

  // A hosted input never needs an entry of its own.
  const next = notebook(fence('input id="counts" ref="datasets/abcdefghijkl@1"') +
    fence('sql id="total" inputs=["counts"]', "SELECT sum(votes) AS votes FROM counts"), "next");
  const options = { inputs: { counts: join(out!, "counts.arrow") }, out: join(dir, "chosen") };
  await runNotebook(next, { ...options, update: true });
  const expected = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));
  expect(Object.keys(expected["next.notebook.md"])).toEqual(["total"]);
  expect(Object.keys(expected["clean.notebook.md"])).toEqual(["counts", "double"]);
  await runNotebook(next, { ...options, check: true });
  expect(existsSync(join(dir, "chosen/total.arrow"))).toBe(true);

  notebook(clean.replace("votes * 2", "votes * 3"));
  await expect(runNotebook(path, { cache: cache(), check: true })).rejects.toThrow(/^Results differ[^]*double: expected/);

  const cached = join(cache(), sha256(csv), "votes.csv");
  chmodSync(cached, 0o644);
  writeFileSync(cached, csv.replace("42", "43"));
  await expect(runNotebook(path, { cache: cache() })).rejects.toThrow("cached file does not match");
}, 180_000);

it("has nothing to check in a notebook of inputs", () => {
  const path = notebook(fence('input id="units" ref="datasets/USCounty2024@1"'), "units");
  for (const flag of ["--check", "--update"]) {
    const result = main("run", path, flag);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("only has inputs");
  }
  expect(existsSync(join(dir, "expected.json"))).toBe(false);
});

it("exits nonzero with a message from the command line", () => {
  const result = main("run", notebook());
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Add "votes.csv" to');
});
