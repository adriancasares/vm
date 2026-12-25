import { lstatSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { CliBinding } from "@models/protocol";
import { origin, read, type Project } from "./project.ts";

function config(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return "";
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(file) !== file)
    throw Error("Expected a regular models.toml file.");
  return read(file);
}

function parse(text: string, entry: string): CliBinding[] {
  const { publications = [] } = Bun.TOML.parse(text) as { publications?: unknown };
  if (!Array.isArray(publications)) throw Error("Expected [[publications]] in models.toml.");
  const bindings: CliBinding[] = [];
  for (const row of publications) {
    if (!row || typeof row.entry !== "string" || typeof row.origin !== "string" ||
        typeof row.id !== "string" || !/^[a-zA-Z0-9]{12}$/.test(row.id) ||
        (row.target !== undefined && (typeof row.target !== "string" || !/^[\w-]+(\.[\w-]+)?$/.test(row.target))))
      throw Error("Check the publication entries in models.toml.");
    if (row.entry === entry && row.origin === origin) bindings.push({ id: row.id, target: row.target });
  }
  return bindings;
}

export function destinations(project: Project) {
  return parse(config(join(dirname(project.file), "models.toml")), basename(project.file));
}

// Only the release ID and the already-authorized local target come from the
// browser. Never let a request choose a filename or write arbitrary TOML.
export function remember(project: Project, id: string, target?: string) {
  if (!project.canPublish || typeof id !== "string" || !/^[a-zA-Z0-9]{12}$/.test(id) ||
      (target !== undefined && !/^[\w-]+(\.[\w-]+)?$/.test(target))) throw Error("Invalid publication.");
  const file = join(dirname(project.file), "models.toml");
  const entry = basename(project.file);
  const previous = config(file);
  const existing = parse(previous, entry).find(row => row.id === id);
  if (existing) {
    if (existing.target !== target) throw Error("Publication already linked to another target.");
    return;
  }
  const next = previous + (previous ? "\n\n" : "") + [
    "[[publications]]", "entry = " + JSON.stringify(entry), "origin = " + JSON.stringify(origin),
    "id = " + JSON.stringify(id), ...(target ? ["target = " + JSON.stringify(target)] : []),
  ].join("\n") + "\n";
  if (Buffer.byteLength(next) > 256 * 1024 || !parse(next, entry).some(row => row.id === id))
    throw Error("Check models.toml before adding this publication.");
  const temp = file + "." + crypto.randomUUID();
  try {
    writeFileSync(temp, next, { flag: "wx", mode: lstatSync(file, { throwIfNoEntry: false })?.mode ?? 0o644 });
    if (config(file) !== previous) throw Error("models.toml changed. Try again.");
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}
