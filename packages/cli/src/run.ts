import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { executionOrder, parseNotebook, rawName, resolveFile } from "@models/notebook";
import { fetchGroup, fetchRaw, readRaw } from "./raw.ts";

const worker = fileURLToPath(new URL("../../../workers/local/", import.meta.url));

export interface Options {
  inputs?: Record<string, string>; // alias -> local table file
  out?: string;
  cache?: string;
  check?: boolean;
  update?: boolean;
}
type Table = { path: string; format: string };
type Result = { rows: number; hash?: string; error?: string };

/** Shared files can live above the notebook, up to the repository root. */
function repositoryRoot(start: string) {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dir === dirname(dir)) return start;
  }
}

function execute(job: string, extra: string[]) {
  return new Promise<void>((done, fail) => {
    const child = spawn("uv", ["run", "--no-project", "--python", "3.12", "--with-requirements", join(worker, "requirements.txt"),
      ...extra.flatMap(path => ["--with-requirements", path]),
      "python", "-I", "-B", join(worker, "run_local.py"), job], {
      cwd: dirname(job), stdio: ["ignore", process.stderr, "inherit"],
      env: { ...process.env, OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1" }, // as on the worker
    });
    child.on("error", error => fail((error as NodeJS.ErrnoException).code === "ENOENT"
      ? Error("Install uv to run notebooks: https://docs.astral.sh/uv/") : error));
    child.on("exit", code => code === 0 ? done() : fail(Error("The notebook failed")));
  });
}

/** Results are computed tables only. A notebook of inputs has none and leaves `out` unset. */
export async function runNotebook(file: string, options: Options = {}): Promise<{ out?: string; results: Record<string, Result> }> {
  if (options.check && options.update) throw Error("Choose --check or --update");
  const path = resolve(file);
  const dir = dirname(path);
  const entry = basename(path);
  if (!entry.endsWith(".notebook.md")) throw Error("Expected a .notebook.md file");
  const root = repositoryRoot(dir);
  const doc = parseNotebook(readFileSync(path, "utf8"));

  const steps = executionOrder(doc).flatMap(({ id, language, source, inputs, outputs }) => {
    if (language !== "sql" && language !== "python") return [];
    if (source.type === "published") throw Error(id + ": expected code");
    const code = source.type === "inline" ? source.code
      : readFileSync(join(root, resolveFile(relative(root, path).split(sep).join("/"), source.path)), "utf8");
    if (!code.trim()) throw Error("Empty source for " + id);
    return [{ id, language, code, inputs, outputs }];
  });
  if (!steps.length) return { results: {} };

  // Check every declaration before starting a large download.
  const supplied = options.inputs ?? {};
  for (const alias of Object.keys(supplied)) {
    if (!Object.hasOwn(doc.inputs, alias)) throw Error(`--input ${alias}: the notebook has no such input`);
    if (rawName(doc.inputs[alias])) throw Error(`--input ${alias}: raw files come from raw.json`);
  }
  const tables: Record<string, Table> = {};
  const pins: [string, string, ReturnType<typeof readRaw>][] = [];
  for (const [alias, ref] of Object.entries(doc.inputs)) {
    const name = rawName(ref);
    if (name) {
      pins.push([alias, name, readRaw(dir, name)]);
      continue;
    }
    if (!Object.hasOwn(supplied, alias)) throw Error(`Supply ${ref} with --input ${alias}=file.arrow`);
    const table = resolve(supplied[alias]);
    const format = extname(table).slice(1);
    if (!["arrow", "csv", "json"].includes(format)) throw Error(`--input ${alias}: expected an .arrow, .csv or .json file`);
    if (!existsSync(table)) throw Error(`--input ${alias}: missing file ${table}`);
    tables[alias] = { path: table, format };
  }
  const cache = resolve(options.cache ?? join(homedir(), ".cache/models/raw"));
  const raw: Record<string, string> = {};
  const scratch = mkdtempSync(join(tmpdir(), "models-"));
  const stem = entry.slice(0, -".notebook.md".length);
  const out = resolve(options.out ?? join(dir, ".models/out", stem));
  let results: Record<string, Result>;
  try {
    for (const [alias, name, pin] of pins) {
      raw[alias] = "file" in pin ? await fetchRaw(name, pin.file, cache)
        : await fetchGroup(name, pin.files, cache, join(scratch, "raw", name));
    }
    console.error("Running notebook code as your user, with access to your files and the network.");
    const job = join(scratch, "job.json");
    writeFileSync(job, JSON.stringify({ steps, raw, tables }));
    // Extra libraries apply to every local notebook in the directory. Others keep the worker's set.
    const libraries = join(dir, "requirements.txt");
    await execute(job, doc.run === "local" && existsSync(libraries) ? [libraries] : []);
    results = JSON.parse(readFileSync(join(scratch, "results.json"), "utf8"));
    // The default directory is ours to clear. Never delete from a chosen one.
    if (!options.out) rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    for (const name of Object.keys(results)) copyFileSync(join(scratch, "out", name + ".arrow"), join(out, name + ".arrow"));
  } finally { rmSync(scratch, { recursive: true, force: true }); }

  if (options.check || options.update) {
    for (const [name, { error }] of Object.entries(results)) if (error) throw Error(`${name}: cannot hash its contents. ${error}`);
    const expectedPath = join(dir, "expected.json");
    const expected: Record<string, Record<string, string>> =
      existsSync(expectedPath) ? JSON.parse(readFileSync(expectedPath, "utf8")) : {};
    if (options.update) {
      expected[entry] = Object.fromEntries(Object.entries(results).map(([name, { hash }]) => [name, hash!]));
      writeFileSync(expectedPath, JSON.stringify(expected, null, 2) + "\n");
    } else {
      const known = expected[entry] ?? {};
      const problems = [...new Set([...Object.keys(results), ...Object.keys(known)])].flatMap(name =>
        !Object.hasOwn(known, name) ? [`${name}: no entry in expected.json`]
          : !Object.hasOwn(results, name) ? [`${name}: expected but not produced`]
            : results[name].hash !== known[name] ? [`${name}: expected ${known[name]}, got ${results[name].hash}`] : []);
      if (problems.length) throw Error(`Results differ from expected.json. Tables are in ${out}\n  ${problems.join("\n  ")}`);
    }
  }
  return { out, results };
}
