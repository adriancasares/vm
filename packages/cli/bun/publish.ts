import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { resolveFile, serializeNotebook } from "@models/notebook";
import type { CliReview, Notebook, NotebookFiles } from "@models/protocol";
import { fingerprint, metadata } from "./execution.ts";
import { describe, localPath, read, sourceFor, type Project } from "./project.ts";
import { snapshot } from "./runner/index.ts";
import { sha, stamp } from "./runner/plan.ts";

export type Options = Partial<Pick<CliReview, "target" | "mode" | "visibility">>;
const MiB = 1024 * 1024;

// Presentation keeps prose, views, view inputs, and unconsumed computed
// tables. Each retained table becomes one input in the projected notebook.
function projectSource(doc: Notebook, selected: string | undefined, full: boolean) {
  const tables = new Map<string,string>(); // projected name -> local output
  const taken = new Set(doc.blocks.flatMap(b => "id" in b ? [b.id] : []));
  const consumed = new Set(doc.blocks.flatMap(b => "inputs" in b ? Object.values(b.inputs) : []));
  const aliases = new Map<string,string>();
  const views = new Set<string>();
  for (const b of doc.blocks) {
    if ((b.language === "tsx" || b.language === "artifact") && (full || !selected || b.id === selected)) {
      if (b.source.type === "published" || Object.keys(b.inputs).length > 1)
        throw Error("Expected a local view with at most one table: " + b.id);
      Object.values(b.inputs).forEach(name => views.add(name));
    }
  }
  for (const b of doc.blocks) {
    if (b.language !== "input" && b.language !== "sql" && b.language !== "python") continue;
    const input = b.language === "input";
    if (input && !doc.inputs[b.id]) continue;
    const names = !input && b.outputs.length ? b.outputs.map(o => b.id + "." + o) : [b.id];
    for (const name of names) {
      if (!full && !views.has(name) && (selected ? name !== selected : input || consumed.has(name))) continue;
      if (doc.inputs[name]?.startsWith("raw/")) throw Error("Raw inputs must stay local. Publish a presentation or a derived table.");
      let alias = name;
      if (!full && name.includes(".")) {
        alias = name.replace(".", "_");
        while (taken.has(alias)) alias += "_";
        taken.add(alias);
      }
      tables.set(alias, name);
      aliases.set(name, alias);
    }
  }
  if (full) return { projected:doc, tables, target:selected };
  const projected: Notebook = { title: doc.title, inputs: {}, blocks: [] };
  for (const b of doc.blocks) {
    if (b.language === "markdown") {
      if (!selected) projected.blocks.push(b);
    } else if (b.language === "tsx" || b.language === "artifact") {
      if (!selected || selected === b.id) {
        const inputs = Object.fromEntries(Object.entries(b.inputs).map(([key,ref]) => [key, aliases.get(ref) ?? ref]));
        projected.blocks.push({ ...b, inputs });
      }
    } else {
      for (const [id,name] of tables) if (name.split(".")[0] === b.id) {
        projected.inputs[id] = "local/" + id + ".arrow";
        projected.blocks.push({language:"input",id});
      }
    }
  }
  return { projected, tables, target:selected && (aliases.get(selected) ?? selected) };
}

// Only declared code and the entry may become hosted source. Never serialize
// the local cache, filenames from user-supplied overrides, or raw input bytes.
function codeFiles(project: Project, projected: Notebook, full:boolean): NotebookFiles {
  const entry = basename(project.file);
  const files: Record<string,string> = { [entry]:full ? read(project.file) : serializeNotebook(projected) };
  for (const b of projected.blocks) {
    if (!("source" in b)) continue;
    if (b.source.type === "published") throw Error("Expected local source for " + b.id);
    const source = sourceFor(project,b.id,projected);
    if (!source?.trim()) throw Error("Missing code for " + b.id);
    if (b.source.type === "file") files[resolveFile(entry,b.source.path)] = source;
  }
  if (full && projected.run === "local" && existsSync(join(dirname(project.file),"requirements.txt")))
    files["requirements.txt"] = read(localPath(project,"requirements.txt"));
  let size = 0;
  for (const [path,code] of Object.entries(files)) {
    if (path.length > 200 || path.split("/").some(seg => !/^[A-Za-z0-9_@+-][A-Za-z0-9._@+-]*$/.test(seg)))
      throw Error("Choose a portable source path without hidden files or spaces: " + path);
    const bytes = Buffer.byteLength(code);
    if (bytes > 256 * 1024) throw Error(path + " exceeds 256 KiB.");
    size += bytes;
  }
  if (size > MiB || Object.keys(files).length > 50) throw Error("Hosted source must fit in 1 MiB and 50 files.");
  return { entry, files };
}

export async function prepare(project:Project, options:Options = {}) {
  const { mode = "presentation", visibility = "private", target } = options;
  if (!["presentation","full","reproducible"].includes(mode) || !["private","public","unlisted"].includes(visibility))
    throw Error("Invalid sharing options.");
  const {doc,summary} = describe(project);
  const selected = summary.resources.find(r => r.id === target || r.names.includes(target!));
  if (target !== undefined && !selected) throw Error("Unknown publication target: " + target);
  if (selected && selected.names.length > 1 && target === selected.id)
    throw Error("Select one named output: " + selected.names.join(", "));
  const kind = !selected ? "notebook" : ["tsx","artifact"].includes(selected.kind) ? "artifact" : "dataset";
  const actual = selected && (target === selected.id ? selected.names[0] : target);
  const state = snapshot(project.file);
  if (state.status === "running") throw Error("Wait for the run to finish.");
  const full = mode !== "presentation";
  const projection = projectSource(doc, actual, full);
  const source = codeFiles(project, projection.projected, full);
  if (!projection.tables.size && !projection.projected.blocks.some(b => "source" in b) && (summary.resources.length || selected))
    throw Error("Choose a dataset with --target or add a final table or view.");
  const paths = new Map<string,string>();
  const samples: NonNullable<CliReview["samples"]> = {};
  const tables: CliReview["tables"] = [];
  let totalBytes = 0;
  for (const [name,ref] of projection.tables) {
    const out = state.outputs[ref];
    if (out?.status !== "current" || !out.arrowPath || !out.hash || !out.bytes)
      throw Error(ref + " is " + (out?.status ?? "missing") + ". Run this table before sharing.");
    totalBytes += out.bytes;
    if (totalBytes > 25 * MiB) throw Error("The selected Arrow tables exceed 25 MiB. Share a smaller result.");
    tables.push({ name, bytes:out.bytes, sha256:out.hash });
    paths.set(name, out.arrowPath);
    if (out.sample && out.rows !== undefined)
      samples[name] = { rows: out.sample.slice(0, 5), total: out.rows, columns: out.columns };
  }
  const kept = new Set(projection.tables.values());
  const excluded = Object.keys(state.outputs).filter(n => !kept.has(n) && !projection.projected.blocks.some(b => "source" in b && b.id === n));
  for (const b of doc.blocks) {
    if ("source" in b && b.source.type === "file") {
      const file = resolveFile(source.entry, b.source.path);
      if (!Object.hasOwn(source.files, file) && !excluded.includes(file)) excluded.push(file);
    }
  }
  for (const ref of Object.values(doc.inputs)) {
    if (/^(local|raw)\//.test(ref)) excluded.push(ref);
  }
  const warnings = [full ? "Includes all code, inputs and calculation steps. Check for secrets and private data."
    : kind === "dataset" ? "Includes every row and column of the selected table."
    : "Includes all rows of each selected table and the source of each selected view."];
  let verified = false;
  if (full) {
    const proof = metadata(project,"verified");
    try {
      verified = existsSync(proof) && !!stamp(proof) &&
        JSON.parse(readFileSync(proof,"utf8")).fingerprint === await fingerprint(project);
    } catch { /* A stale or unreadable replay record does not prevent ordinary sharing. */ }
    if (mode === "reproducible" && !verified)
      throw Error("Verify a fresh replay with votermodels run " + source.entry + " --verify.");
    if (verified) warnings.push("Local replay matched. Inputs are shared as Arrow tables.");
  }
  const title = selected ? summary.title + " · " + target : summary.title;
  if (title.length > 200) throw Error("Choose a title of at most 200 characters.");
  const plan: Omit<CliReview,"id"> = { title, kind, mode, visibility, source, target:projection.target, tables, excluded, warnings, totalBytes, ...(verified && { verified }) };
  return { review: { id:sha(plan), ...plan, samples }, paths };
}

export async function part(project:Project, options:Options, id:string, name:string, offset:number, length:number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > 4 * MiB)
    throw Error("Invalid upload range.");
  const {review,paths} = await prepare(project,options);
  if (id !== review.id) throw Error("The notebook changed. Review the current plan first.");
  const table = review.tables.find(t => t.name === name);
  if (!table || offset + length > table.bytes) throw Error("Unknown table or invalid range.");
  // Serve bytes from the exact buffer checked against the approved hash.
  const bytes = readFileSync(paths.get(name)!);
  if (bytes.length !== table.bytes || new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== table.sha256)
    throw Error("The table changed during upload. Run it again.");
  return bytes.subarray(offset,offset + length);
}
