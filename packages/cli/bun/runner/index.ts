import { createHash } from "node:crypto";
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { message, plan, sha, stamp, type Step } from "./plan.ts";
import evaluator from "./evaluate.py" with { type: "text" };

export const libraries = ["duckdb==2.0.1", "pyarrow==27.0.0", "pandas==3.1.2", "scikit-learn==1.10.0"];
const engine = sha([libraries, evaluator]);
type Row = Record<string, unknown>;
export interface Output {
  status: "uncomputed" | "running" | "current" | "stale" | "failed" | "blocked" | "cleared";
  error?: string;
  cached?: boolean;
  durationMs?: number;
  rows?: number;
  columns?: string[];
  sample?: Row[];
  bytes?: number;
  hash?: string;
  fileHash?: string;
  sourceHash?: string;
  inputHashes?: Record<string, string>;
  arrowPath?: string;
  finishedAt?: string;
}
export interface RunSnapshot {
  id?: string;
  startedAt?: string;
  finishedAt?: string;
  status: "idle" | "running" | "completed" | "failed";
  error?: string;
  outputs: Record<string, Output>;
}
/** What a run is doing. Callers decide how to show it. */
export type Progress = { note: string } | {
  block: string;
  status: "running" | "cached" | "completed" | "failed";
  durationMs?: number;
  /** Row count for each finished output. Views have none. */
  outputs?: Record<string, number | undefined>;
};
export interface RunOptions {
  target?: string;
  force?: boolean;
  onProgress?: (progress: Progress) => void;
  inputs?: Record<string, string>;
}

interface Stored extends Output {
  run?: string;
  stamp?: string;
  jsonStamp?: string;
}
interface State extends RunSnapshot {
  pid?: number;
  inputs: Record<string, {ref: string; file: string}>;
  outputs: Record<string, Stored>;
}

function open(file: string) {
  const entry = join(realpathSync(dirname(file)), basename(file));
  if (!entry.endsWith(".notebook.md")) throw Error("Expected a .notebook.md file");
  const dir = join(dirname(entry), ".models", "runs", basename(entry));
  const latest = join(dir, "latest.json");
  let state: State = { status: "idle", inputs: {}, outputs: {} };
  if (existsSync(latest)) {
    stamp(latest);
    state = JSON.parse(readFileSync(latest, "utf8"));
  }
  if (state.status === "running" && state.pid) {
    try { process.kill(state.pid, 0); }
    catch {
      state.status = "failed";
      state.error = "Previous run was interrupted";
      for (const result of Object.values(state.outputs))
        if (result.status === "running") Object.assign(result, { status: "failed", error: state.error });
    }
  }
  return { entry, dir, latest, state };
}

function write(path: string, state: State) {
  const temp = path + "." + crypto.randomUUID();
  writeFileSync(temp, JSON.stringify(state), { flag: "wx", mode: 0o600 });
  renameSync(temp, path);
}

function pathFor(dir: string, data: Stored, name: string) {
  if (!data.run || !/^[a-f0-9-]{36}$/.test(data.run)) throw Error("Missing output " + name);
  return join(dir, data.run, name);
}

function inputHashes(state: State, step: Step) {
  return Object.fromEntries(Object.entries(step.inputs).map(([alias, ref]) => [alias, state.outputs[ref]?.hash ?? ""]));
}

function fresh(dir: string, state: State, step: Step, name: string): Output {
  const stored = state.outputs[name];
  const { run, stamp: saved, jsonStamp, arrowPath, ...fields } = stored ?? { status: "uncomputed" };
  const out: Output = fields;
  if (run && saved) {
    try {
      const path = pathFor(dir, stored, name) + ".arrow";
      if (stamp(path) === saved && (!jsonStamp || stamp(pathFor(dir, stored, name) + ".json") === jsonStamp)) out.arrowPath = path;
    } catch { /* Recompute missing data. */ }
  }
  if (out.status === "running" || out.status === "failed") return out;
  if (step.error) return { ...out, status: "blocked", error: step.error };
  const dependencies = Object.values(step.inputs);
  const unavailable = dependencies.find(ref => ["blocked", "failed"].includes(state.outputs[ref]?.status));
  if (unavailable) return { ...out, status: "blocked", error: "Blocked by " + unavailable };
  if (!stored) return { status: "uncomputed" };
  const invalid = (saved && !out.arrowPath) || out.sourceHash !== step.sourceHash ||
    dependencies.some(ref => !["current", "cleared"].includes(state.outputs[ref]?.status)) ||
    JSON.stringify(out.inputHashes) !== JSON.stringify(inputHashes(state, step));
  if (invalid) return { ...out, status: "stale" };
  return out;
}

export function snapshot(file: string): RunSnapshot {
  const { entry, dir, state } = open(file);
  const outputs: Record<string, Output> = {};
  const { steps } = plan(entry, state.inputs, engine);
  for (const step of steps) {
    for (const name of step.names) {
      const result = fresh(dir, state, step, name);
      outputs[name] = result;
      // Evaluate downstream status against this newly assessed upstream state.
      state.outputs[name] = result;
    }
  }
  const { pid, inputs, ...run } = state;
  return { ...run, outputs };
}

// Check the immutable preview file before deciding whether to read its rows.
export function tablePreview(file: string, ref: string) {
  const { dir, state } = open(file);
  if (!/^[\w-]+(?:\.[\w-]+)?$/.test(ref) || !Object.hasOwn(state.outputs, ref)) throw Error("Run " + ref + " first");
  const data = state.outputs[ref];
  if (data.status === "cleared") throw Error(ref + " was cleared. Run this block again to restore it.");
  if (!data.jsonStamp || data.rows === undefined) {
    if (data.rows !== undefined) throw Error(ref + " is too large to display. Aggregate to at most 8 MiB of JSON first.");
    throw Error("No table yet for " + ref);
  }
  const path = pathFor(dir, data, ref) + ".json";
  if (stamp(path) !== data.jsonStamp) throw Error("Cached preview changed. Rerun " + ref + " with --force.");
  const total = data.rows;
  return {
    version: [data.jsonStamp, total, data.columns],
    read: () => ({ rows: JSON.parse(readFileSync(path, "utf8")) as Row[], total, columns: data.columns }),
  };
}

export function table(file: string, ref: string) {
  const { rows, total } = tablePreview(file, ref).read();
  return { rows, total };
}

export async function digestFile(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function raw(file: string, pin: NonNullable<Step["pin"]>) {
  if (!existsSync(file)) {
    const response = await fetch(pin.url);
    if (!response.ok || !response.body) throw Error("Could not download " + pin.name + ": HTTP " + response.status);
    const temp = file + "." + crypto.randomUUID();
    try {
      const writer = Bun.file(temp).writer();
      let bytes = 0;
      const hash = createHash("sha256");
      try {
        for await (const chunk of response.body) {
          bytes += chunk.byteLength;
          if (bytes > pin.bytes) throw Error("Download exceeds pinned size");
          hash.update(chunk);
          writer.write(chunk);
          await writer.flush();
        }
      } finally { await writer.end(); }
      if (bytes !== pin.bytes || hash.digest("hex") !== pin.sha256) throw Error("Raw input does not match raw.json");
      renameSync(temp, file);
    } finally { rmSync(temp, { force: true }); }
  } else {
    stamp(file);
    if (lstatSync(file).size !== pin.bytes || await digestFile(file) !== pin.sha256) throw Error("Cached input does not match raw.json");
  }
}

const running = new Set<Bun.Subprocess>();
let stopped = false;
/** End current runs for good. Used when the preview service is told to stop. */
export function stopRuns() {
  stopped = true;
  for (const child of running) child.kill();
}

async function evaluate(step: Step, inputs: Record<string, string>, raw: string[], out: string, cwd: string,
  requirements?: string, note?: RunOptions["onProgress"]) {
  const result = join(out, step.id + ".result");
  const cmd = ["uv", "run", "--no-project", "--python", "3.12", ...libraries.flatMap(lib => ["--with", lib]),
    ...(requirements ? ["--with-requirements", requirements] : []), "python", "-I", "-B", "-c", evaluator];
  if (!Bun.which("uv")) throw Error("Running SQL and Python needs uv. Install it with \"brew install uv\" or see https://docs.astral.sh/uv/, then try again.");
  if (stopped) throw Error("Stopped by votermodels stop.");
  const child = Bun.spawn(cmd, {
    cwd, env: { ...process.env, OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1" },
    stdin: new Blob([JSON.stringify({ ...step, inputs, out, raw, result })]), stdout: "ignore", stderr: "pipe",
  });
  running.add(child);
  let trace = "";
  let installing = false;
  const decoder = new TextDecoder();
  for await (const chunk of child.stderr) {
    trace = (trace + decoder.decode(chunk, { stream: true })).slice(-4096);
    if (!installing && /^\s*Downloading /m.test(trace)) {
      installing = true;
      note?.({ note: "Downloading Python libraries. This can take a few minutes the first time." });
    }
  }
  const code = await child.exited;
  running.delete(child);
  if (stopped) throw Error("Stopped by votermodels stop.");
  if (code !== 0) {
    if (existsSync(result)) throw Error(JSON.parse(readFileSync(result, "utf8")).error);
    throw Error(trace.trim() || "Local execution failed");
  }
  return JSON.parse(readFileSync(result, "utf8"));
}

// Tables from superseded runs are unreachable from latest.json. Drop them but
// keep each run.json as history. Only touch files this runner names.
function prune(dir: string, state: State) {
  const live = new Set([state.id, ...Object.values(state.outputs).map(out => out.run)]);
  for (const run of readdirSync(dir)) {
    if (!/^[a-f0-9-]{36}$/.test(run) || live.has(run) || !lstatSync(join(dir, run)).isDirectory()) continue;
    for (const file of readdirSync(join(dir, run)))
      if (file !== "run.json" && /\.(arrow|json|result)$/.test(file)) rmSync(join(dir, run, file), { force: true });
  }
}

// All targets in one execution share one immutable Arrow directory. Only
// latest.json changes during a run. A failed attempt never overwrites a
// previous successful result's files.
export async function runNotebook(file: string, options: RunOptions = {}): Promise<RunSnapshot> {
  const { entry, dir, latest, state } = open(file);
  if (state.status === "running") throw Error("A run is already in progress");
  const inputs = Object.fromEntries(Object.entries(options.inputs ?? {}).map(([name, path]) => [name, realpathSync(path)]));
  const { steps, needed, clear, requirements, refs } = plan(entry, state.inputs, engine, options.target, inputs);
  for (const key of Object.keys(inputs)) {
    const input = steps.find(s => s.id === key && s.language === "input");
    if (!input || !refs[key] || refs[key].startsWith("local/") || input.pin || input.file !== inputs[key]) throw Error("Unexpected input override: " + key);
    state.inputs[key] = { ref: refs[key], file: inputs[key] };
  }
  for (const part of [dirname(dirname(dir)), dirname(dir), dir]) {
    if (!existsSync(part)) mkdirSync(part, { mode: 0o700 });
    if (!lstatSync(part).isDirectory()) throw Error("Expected a local cache directory");
  }
  const id = crypto.randomUUID();
  const out = join(dir, id);
  mkdirSync(out, { mode: 0o700 });
  Object.assign(state, { id, status: "running", startedAt: new Date().toISOString(), pid: process.pid });
  delete state.finishedAt;
  delete state.error;
  const paths: Record<string, string> = {};
  const scoped = steps.filter(s => needed.has(s.id));
  const rawInputs = new Set(scoped.filter(s => s.pin).map(s => s.id));
  let active: Step | undefined;
  const rowCounts = (names: string[]) => Object.fromEntries(names.map(name => [name, state.outputs[name].rows]));
  try {
    for (const step of scoped) {
      active = step;
      const { id: block, names, pin } = step;
      if (step.error) throw Error(step.error);
      if (pin) {
        paths[block] = join(dir, pin.sha256 + "-" + pin.name);
        await raw(paths[block], pin);
      }
      if (!options.force && names.every(name => fresh(dir, state, step, name).status === "current")) {
        for (const name of names) {
          const data = state.outputs[name];
          data.cached = true;
          if (data.run) paths[name] = pathFor(dir, data, name) + ".arrow";
        }
        options.onProgress?.({ block, status: "cached", outputs: rowCounts(names) });
        continue;
      }
      options.onProgress?.({ block, status: "running" });
      const start = performance.now();
      for (const name of names) state.outputs[name] = { ...state.outputs[name], status: "running", error: undefined, cached: false };
      write(latest, state);
      let computed;
      if (pin) computed = { [block]: { hash: pin.sha256, fileHash: pin.sha256, bytes: pin.bytes } };
      else if (step.language === "tsx" || step.language === "artifact") {
        if (Object.keys(step.inputs).length > 1) throw Error("A view accepts one table");
        new Bun.Transpiler({ loader: "tsx" }).transformSync(step.code!);
        computed = { [block]: { hash: sha([step.sourceHash, inputHashes(state, step)]) } };
      } else {
        const bound = Object.fromEntries(Object.entries(step.inputs).map(([alias, ref]) => {
          if (!paths[ref]) throw Error("Missing table: " + ref);
          return [alias, paths[ref]];
        }));
        const raw = Object.keys(bound).filter(key => rawInputs.has(step.inputs[key]));
        const before = step.file && stamp(step.file);
        computed = await evaluate(step, bound, raw, out, dirname(entry), requirements, options.onProgress);
        if (step.file) {
          computed[block].fileHash = await digestFile(step.file);
          if (stamp(step.file) !== before) throw Error("Input changed during the run. Retry with a stable file.");
        }
      }
      const hashes = inputHashes(state, step);
      for (const name of names) {
        const data: Stored = { ...computed[name], status: "current", sourceHash: step.sourceHash, inputHashes: hashes,
          cached: false, durationMs: Math.round(performance.now() - start), finishedAt: new Date().toISOString() };
        if (data.rows !== undefined) {
          paths[name] = join(out, name + ".arrow");
          data.run = id;
          data.stamp = stamp(paths[name]);
          const json = join(out, name + ".json");
          if (existsSync(json)) data.jsonStamp = stamp(json);
        }
        state.outputs[name] = data;
      }
      write(latest, state);
      options.onProgress?.({ block, status: "completed", outputs: rowCounts(names), durationMs: Math.round(performance.now() - start) });
    }
    active = undefined;
    for (const name of clear) {
      const data = state.outputs[name];
      if (data?.run) {
        const path = pathFor(dir, data, name);
        rmSync(path + ".arrow", { force: true });
        rmSync(path + ".json", { force: true });
        delete data.run;
        delete data.stamp;
        delete data.jsonStamp;
        data.status = "cleared";
      }
    }
    state.status = "completed";
  } catch (error) {
    state.status = "failed";
    state.error = (active?.id ? active.id + ": " : "") + message(error);
    for (const name of active?.names ?? []) {
      state.outputs[name] = { ...state.outputs[name], status: "failed", cached: false, error: state.error };
    }
    if (active) options.onProgress?.({ block: active.id, status: "failed" });
    throw Error(state.error);
  } finally {
    state.finishedAt = new Date().toISOString();
    delete state.pid;
    write(join(out, "run.json"), state);
    write(latest, state);
  }
  prune(dir, state);
  return snapshot(file);
}
