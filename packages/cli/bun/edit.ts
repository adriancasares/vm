import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseNotebook, resolveFile } from "@models/notebook";
import type { NotebookRevision } from "@models/protocol";
import type { Project } from "./project.ts";
import { sha } from "./runner/plan.ts";

export const editRequestLimit = 8 * 1024 * 1024;
const fileLimit = 256 * 1024;
export class EditConflict extends Error {
  constructor() { super("Files changed on disk. Reload the local version before saving."); }
}

function references(entry: string, text: string) {
  const doc = parseNotebook(text);
  const paths = new Set([entry]);
  for (const block of doc.blocks) {
    if (!("source" in block) || block.source.type !== "file") continue;
    const path = resolveFile(entry, block.source.path);
    const extension = block.language === "python" ? ".py" : block.language === "sql" ? ".sql" : ".tsx";
    if (!path.endsWith(extension) || path.split("/").some(part => part.startsWith(".")))
      throw Error("Expected a linked " + extension + " source outside hidden directories.");
    paths.add(path);
  }
  // A local input can also be read through the table preview endpoint.
  const inputs = Object.values(doc.inputs).filter(ref => /^(local|raw)\//.test(ref));
  return { paths, inputs };
}

function readSource(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(path) !== path || stat.size > fileLimit)
    throw Error("Edit a regular, unlinked source file up to 256 KiB: " + basename(path));
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

// The entry on disk determines the file list. Never resolve a browser-supplied
// key against the checkout, even when the browser also edits a src attribute.
export function editableSource(project: Project, title: string): NotebookRevision {
  const entry = basename(project.file);
  const text = readSource(project.file);
  const { paths } = references(entry, text);
  const files: Record<string, string> = { [entry]: text };
  let size = Buffer.byteLength(text);
  for (const name of paths) {
    if (name === entry) continue;
    const code = readSource(join(dirname(project.file), name));
    size += Buffer.byteLength(code);
    if (size > 1024 * 1024 || paths.size > 50) throw Error("Local editing supports 50 files and 1 MiB of source.");
    files[name] = code;
  }
  return { id: project.path.slice(-12), entry, files, revision: sha(files), title };
}

export function saveEdits(project: Project, revision: unknown, changes: unknown) {
  if (!project.canEdit || !changes || typeof changes !== "object" || Array.isArray(changes))
    throw Error("Expected changes to notebook source.");
  const before = editableSource(project, "");
  if (before.revision !== revision) throw new EditConflict();
  const { entry, files } = before;
  const next = { ...files };
  for (const [name, value] of Object.entries(changes)) {
    if (!Object.hasOwn(files, name) || typeof value !== "string" || Buffer.byteLength(value) > fileLimit)
      throw Error("Edit only existing notebook source files up to 256 KiB.");
    next[name] = value;
  }
  if (Object.values(next).reduce((n, text) => n + Buffer.byteLength(text), 0) > 1024 * 1024)
    throw Error("Local editing supports 1 MiB of source.");
  const allowed = references(entry, files[entry]);
  const proposed = references(entry, next[entry]);
  if ([...proposed.paths].some(name => !allowed.paths.has(name)) ||
      proposed.inputs.some(ref => !allowed.inputs.includes(ref)))
    throw Error("Link new local files in your filesystem editor first.");

  // Validate and stage the whole batch before replacing any file. Write
  // supporting code first, then the entry that refers to it.
  const staged: { path: string; temp: string; previous: string }[] = [];
  try {
    for (const name of Object.keys(files).reverse()) {
      if (files[name] === next[name]) continue;
      const path = join(dirname(project.file), name);
      const temp = path + "." + crypto.randomUUID() + ".tmp";
      const mode = lstatSync(path).mode & 0o777;
      staged.push({ path, temp, previous: files[name] });
      writeFileSync(temp, next[name], { flag: "wx", mode });
    }
    if (editableSource(project, "").revision !== revision) throw new EditConflict();
    for (const { path, temp, previous } of staged) {
      if (readSource(path) !== previous) throw new EditConflict();
      renameSync(temp, path);
    }
    const expected = Object.fromEntries([...proposed.paths].map(name => [name, next[name]]));
    return { revision: sha(expected) };
  } finally {
    for (const { temp } of staged) rmSync(temp, { force: true });
  }
}
