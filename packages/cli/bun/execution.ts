import { copyFileSync, existsSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, rmSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { describe, localPath, origin, type Project } from "./project.ts";
import { datasetRef, resolveFile } from "@models/notebook";
import { runNotebook, snapshot, type RunOptions, type RunSnapshot } from "./runner/index.ts";
import { digestFile as fileHash } from "./runner/index.ts";
import { sha, stamp } from "./runner/plan.ts";

export function metadata(project:Project, key:string) {
  const folder = join(dirname(project.file), ".models", "state", basename(project.file));
  return join(folder, key + ".json");
}

// Use only a versioned anonymous download from the selected Models host.
async function dataset(project:Project, ref:string, note?:RunOptions["onProgress"]) {
  const pin = datasetRef(ref);
  if (!pin) return;
  const dir = join(dirname(project.file), ".models", "datasets", sha([origin, ref]));
  mkdirSync(dir, { recursive:true, mode:0o700 });
  if (realpathSync(dir) !== dir) throw Error("Expected a local dataset cache without symlinks.");
  const file = join(dir, "table.arrow");
  const hash = join(dir, "checksum");
  if (existsSync(file) && existsSync(hash)) {
    stamp(file);
    stamp(hash);
    if (await fileHash(file) === readFileSync(hash,"utf8")) return file;
  }
  note?.({ note: "Downloading " + ref });
  const query = new URLSearchParams({ version: pin.version });
  if (pin.table) query.set("table", pin.table);
  const url = origin + "/api/v1/publications/" + pin.id + "/download?" + query;
  const result = await fetch(url, { redirect:"error" });
  if (result.status === 404 && pin.table)
    throw Error("Cannot download " + ref + ". Check the exact table name, publication version and visibility.");
  if (!result.ok || !result.headers.get("content-type")?.startsWith("application/vnd.apache.arrow.file"))
    throw Error("Cannot download " + ref + " anonymously. Check its version and visibility. For a private dataset, download it and use --input alias=file.");
  const temp = file + "." + crypto.randomUUID();
  try {
    await Bun.write(temp, result);
    const checksum = await fileHash(temp);
    writeFileSync(temp + ".hash", checksum, { flag:"wx" });
    renameSync(temp, file);
    renameSync(temp + ".hash", hash);
  } finally {
    rmSync(temp, {force:true});
    rmSync(temp + ".hash", {force:true});
  }
  return file;
}

export async function execute(project:Project, options:RunOptions = {}) {
  const {doc,summary} = describe(project);
  const needed = new Set<string>();
  function visit(ref:string) {
    const id = ref.split(".")[0];
    if (needed.has(id)) return;
    needed.add(id);
    summary.resources.find(r => r.id === id)?.inputs.forEach(visit);
  }
  if (options.target) visit(options.target);
  const inputs = {...options.inputs};
  for (const [name, ref] of Object.entries(doc.inputs)) {
    if (inputs[name] || (options.target && !needed.has(name))) continue;
    const file = await dataset(project,ref,options.onProgress);
    if (file) inputs[name] = file;
  }
  return runNotebook(project.file,{...options,inputs});
}

// Copy only declared portable files. A clean-room replay catches dependencies
// on undeclared files in the working directory and nondeterministic tables.
export function portable(project:Project, includeInputs:boolean) {
  const {doc} = describe(project);
  const entry = basename(project.file);
  const files = new Map([[entry, project.file]]);
  function add(ref:string) {
    const path = resolveFile(entry,ref);
    if (path.split("/").some(part => part.startsWith("."))) throw Error("Hidden files cannot be published.");
    files.set(path,localPath(project,ref));
  }
  for (const block of doc.blocks) {
    if ("source" in block && block.source.type === "file") add(block.source.path);
  }
  if (doc.run === "local" && existsSync(join(dirname(project.file),"requirements.txt"))) add("requirements.txt");
  if (includeInputs) {
    for (const ref of Object.values(doc.inputs)) {
      if (ref.startsWith("local/")) add(ref.slice(6));
      else if (ref.startsWith("raw/")) {
        const raw = JSON.parse(readFileSync(localPath(project,"raw.json"),"utf8"));
        if (Object.keys(raw).some(name => !Object.values(doc.inputs).includes("raw/" + name)))
          throw Error("Move unrelated entries out of raw.json before sharing this notebook.");
        add("raw.json");
      }
      else if (!datasetRef(ref))
        throw Error("Cannot reproduce " + ref + ". Use a portable local input or a pinned release.");
    }
  }
  return files;
}

function hashes(state:RunSnapshot) {
  return Object.fromEntries(Object.entries(state.outputs).map(([name,out]) => {
    if (!out.hash || !["current","cleared"].includes(out.status)) throw Error(name + " is " + out.status + ". Run the notebook first.");
    return [name,out.hash];
  }));
}

export async function fingerprint(project:Project) {
  const source = [];
  for (const [path, file] of portable(project,true)) source.push([path, await fileHash(file)]);
  return sha([source, hashes(snapshot(project.file))]);
}

export async function verify(project:Project, note: NonNullable<RunOptions["onProgress"]>) {
  const original = await fingerprint(project);
  const expected = hashes(snapshot(project.file));
  const dir = realpathSync(mkdtempSync(join(tmpdir(),"models-verify-")));
  try {
    for (const [path, file] of portable(project,true)) {
      mkdirSync(dirname(join(dir,path)), { recursive:true });
      copyFileSync(file,join(dir,path));
    }
    note({ note: "Replaying declared files in a clean directory" });
    const replay = await execute({ ...project, file:join(dir,basename(project.file)) },{force:true,onProgress:note});
    const actual = hashes(replay);
    for (const key of Object.keys(expected)) if (actual[key] !== expected[key]) throw Error("Different replay result for " + key);
    if (await fingerprint(project) !== original) throw Error("Notebook changed during verification.");
    const path = metadata(project,"verified");
    mkdirSync(dirname(path),{recursive:true});
    if (realpathSync(dirname(path)) !== dirname(path)) throw Error("Expected a local verification cache.");
    const temp = path + "." + crypto.randomUUID();
    writeFileSync(temp, JSON.stringify({ fingerprint:original, at:new Date().toISOString(), outputs:expected }), { flag:"wx" });
    renameSync(temp,path);
    return Object.keys(expected).length;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
