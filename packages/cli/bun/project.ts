import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { editableSource } from "./edit.ts";
import type { TerminalPairing } from "./pairing.ts";
import { snapshot, tablePreview, type Output } from "./runner/index.ts";
import { stamp } from "./runner/plan.ts";
import { parseNotebook, discoverNotebooks, resolveFile } from "@models/notebook";
import type { LocalPreviewTable } from "@models/protocol";

export const hosted = "https://votermodels.com";
const local = "http://localhost:2700";

export function resolveOrigin(env?: string, fallback = process.env.MODELS_ORIGIN) {
  if (env === "local") return local;
  if (env === "production") return hosted;
  if (env !== undefined) throw Error("Choose --env local or --env production. No separate staging host is configured.");
  if (!fallback || fallback === hosted || fallback === local) return fallback || hosted;
  throw Error("Use " + hosted + " or " + local + " for MODELS_ORIGIN.");
}

// One command per process. The daemon receives the resolved origin at spawn.
export let origin = resolveOrigin();
export function selectEnvironment(env?: string) {
  origin = resolveOrigin(env);
}

/** The model sandbox each host trusts. See USERCONTENT_ORIGIN in apps/web/wrangler.jsonc. */
export function sandboxOrigin() {
  return origin === local ? "http://127.0.0.1:8788" : "https://models-usercontent.adrianfcasares.workers.dev";
}

export function datasetRef(ref: string) {
  const match = /^datasets\/([a-zA-Z0-9]{12})@([1-9][0-9]*)$/.exec(ref);
  if (!match || !Number.isSafeInteger(Number(match[2]))) return;
  return { id: match[1], version: match[2] };
}

export function read(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 256 * 1024) throw Error("Expected a regular file up to 256 KiB.");
  return readFileSync(file, "utf8");
}

function notebook(file: string) {
  const doc = parseNotebook(read(file));
  const heading = doc.blocks.flatMap(b => b.language === "markdown" ? [b.content] : []).join("\n").match(/^#\s+(.+)$/m);
  const title = doc.title ?? heading?.[1] ?? basename(file, ".notebook.md");
  return { doc, title };
}

export type Project = {
  file: string; path: string; canEdit?: boolean; canRun?: boolean; canPublish?: boolean;
  access?: {
    token: string;
    invitations: { code: string; expires: number }[];
    terminal?: { pairing: TerminalPairing; print: (code: string) => void };
  };
};

type Identity = { slug: string; id: string };

// A preview ID is local routing metadata. It never grants publication rights.
export function discover(entry = ".", active: Project[] = []): Project[] {
  if (!existsSync(entry)) throw Error("No file or folder at " + entry + ".");
  const target = realpathSync(entry);
  const folder = lstatSync(target).isDirectory();
  const dir = folder ? target : dirname(target);
  const files = discoverNotebooks(folder ? readdirSync(dir) : [basename(target)]);
  if (!files.length) throw Error((folder ? "No notebooks in " + dir : basename(target) + " is not a notebook") + ". Notebook filenames end in .notebook.md.");
  const cache = join(dir, ".models");
  if (!existsSync(cache)) mkdirSync(cache);
  if (!lstatSync(cache).isDirectory()) throw Error("Expected a local .models directory");
  const index = join(cache, "preview.json");
  const previous = existsSync(index) ? read(index) : "{}";
  const saved = new Map<string, Identity | string>(Object.entries(JSON.parse(previous)));
  const occupied = new Map(active.map(p => [p.path.slice(-12), p.file]));
  const projects = files.map(name => {
    const file = join(dir, name);
    const { title } = notebook(file);
    const record = saved.get(name);
    // Migrate the original filename -> slug cache, keeping existing slugs.
    const slug = (typeof record === "string" ? record : record?.slug) ??
      (title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-|-$/g, "") || "notebook");
    if (typeof slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw Error("Invalid preview slug for " + name);
    let id = typeof record === "string" ? undefined : record?.id;
    if (id !== undefined && (typeof id !== "string" || !/^[a-f0-9]{12}$/.test(id))) throw Error("Invalid preview ID for " + name);
    // A copied directory may include a cache that belongs to another live preview.
    while (!id || (occupied.has(id) && occupied.get(id) !== file)) id = crypto.randomUUID().slice(-12);
    occupied.set(id, file);
    saved.set(name, { slug, id });
    return { file, path: "/preview/" + slug + "-" + id };
  });
  const contents = JSON.stringify(Object.fromEntries(saved), null, 2) + "\n";
  if (previous !== contents) {
    const temp = index + "." + crypto.randomUUID();
    writeFileSync(temp, contents, { flag: "wx" });
    renameSync(temp, index);
  }
  return projects;
}

export function localPath(project: Project, src: string, extension = "") {
  const file = join(dirname(project.file), resolveFile(basename(project.file), src));
  if (!file.endsWith(extension) || realpathSync(file) !== file) throw Error("Expected a local " + extension + " file");
  return file;
}

export function describe(project: Project) {
  const { doc, title } = notebook(project.file);
  const resources = doc.blocks.flatMap(block => {
    if (block.language === "markdown" || block.language === "clear") return [];
    const ref = doc.inputs[block.id];
    const source = "source" in block ? block.source : undefined;
    const label = source?.type === "file" ? source.path : source?.type === "published" ? source.reference
      : block.language === "input" ? ref ?? block.domain ?? "Unconfigured" : "Inline";
    const inputs = "inputs" in block ? Object.values(block.inputs) : [];
    const names = "outputs" in block && block.outputs.length
      ? block.outputs.map(o => block.id + "." + o) : [block.id];
    const supported = (key:string) => !doc.inputs[key] || doc.inputs[key].startsWith("local/") || datasetRef(doc.inputs[key]);
    const view = ["tsx", "artifact"].includes(block.language) && source?.type !== "published"
      && inputs.length <= 1 && inputs.every(supported);
    const table = ["sql", "python"].includes(block.language) || !!ref && !ref.startsWith("raw/") && supported(block.id);
    return [{ id: block.id, kind: block.language, label, inputs, path: project.path + "/" + block.id,
      names, mode: table ? "table" : view ? "preview" : "declaration" }];
  });
  return { doc, summary: { title, path: project.path, resources } };
}

function liveJSON(project: Project, ref:string): LocalPreviewTable {
  const rows = JSON.parse(read(localPath(project, ref.slice(6), ".json")));
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row)))
    throw Error("Expected a JSON array of rows.");
  return { rows, total: rows.length };
}

function tableFor(project:Project, name:string, refs:Record<string,string>) {
  const ref = refs[name];
  if (ref?.startsWith("local/") && ref.endsWith(".json")) {
    const path = localPath(project, ref.slice(6), ".json");
    if (lstatSync(path).size <= 256 * 1024) return { version: stamp(path), read: () => liveJSON(project, ref) };
  }
  return tablePreview(project.file, name);
}

export function sourceFor(project:Project, id:string, doc = notebook(project.file).doc) {
  const block = doc.blocks.find(b => "source" in b && b.id === id);
  if (!block || !("source" in block) || block.source.type === "published") return;
  if (block.source.type === "inline") return block.source.code;
  const extension = block.language === "python" ? ".py" : block.language === "sql" ? ".sql" : ".tsx";
  return read(localPath(project, block.source.path, extension));
}

function display(name:string, output?:Output) {
  const { status, rows, columns, durationMs, bytes, sample, cached, finishedAt, error } = output ?? { status: "uncomputed" };
  return { name, status, rows, columns, durationMs, bytes, sample, cached, finishedAt, error };
}

// A browser payload deliberately excludes cache paths and credentials.
export function documentFor(project:Project) {
  const { doc, summary } = describe(project);
  const state = snapshot(project.file);
  const { id, status, startedAt, finishedAt, error } = state;
  const run = { id, status, startedAt, finishedAt, error };
  const blocks = doc.blocks.flatMap<{markdown:string}|{id:string}>(b =>
    b.language === "markdown" ? [{markdown:b.content}] : b.language === "clear" ? [] : [{id:b.id}]);
  const resources = summary.resources.map(item => {
    const outputs = item.names.filter(n => state.outputs[n]).map(n => display(n,state.outputs[n]));
    let source;
    try {
      source = sourceFor(project,item.id,doc);
      const ref = doc.inputs[item.id];
      if (outputs[0]?.status === "uncomputed" && ref?.startsWith("local/") && ref.endsWith(".json") &&
          lstatSync(localPath(project,ref.slice(6))).size <= 256 * 1024) {
        const {rows,total} = liveJSON(project,ref);
        Object.assign(outputs[0], {status:"current", rows:total, columns:Object.keys(rows[0] ?? {}), sample:rows.slice(0,5)});
      }
    } catch (e) {
      if (outputs[0]) Object.assign(outputs[0],{status:"blocked",error:String(e)});
    }
    // A dataset supplied via --input also becomes available after its run.
    let mode = item.mode;
    if (mode === "declaration" && item.names.some(n => state.outputs[n]?.arrowPath)) mode = "table";
    if (mode === "declaration" && source && ["artifact", "tsx"].includes(item.kind) &&
        item.inputs.length === 1 && state.outputs[item.inputs[0]]?.arrowPath) mode = "preview";
    return { ...item, mode, source, outputs };
  });
  return { doc, state, summary: { ...summary, blocks, resources, run, canRun:!!project.canRun, canPublish:!!project.canPublish } };
}

export function resource(projects: Project[], path: string, since?: string | null) {
  const project = projects.find(p => path === p.path || path.startsWith(p.path + "/"));
  if (!project) return;
  // The notebook poll owns prose and run history. Detail polls only need
  // their own metadata and a validated file version, even for large tables.
  function reply<T extends object>(metadata: T, table?: ReturnType<typeof tableFor>) {
    const id = Bun.hash(JSON.stringify([metadata, table?.version])).toString(16);
    return id === since ? null : { ...metadata, id, table: table?.read() };
  }
  const { doc, summary } = documentFor(project);
  if (project.path === path) return reply({ name: summary.title, summary,
    ...(project.canEdit && { editable: editableSource(project, summary.title) }) });
  const name = path.slice(project.path.length + 1);
  const item = summary.resources.find(r => r.path === path || r.names.includes(name));
  if (!item) return;
  if (item.mode === "preview") {
    const source = sourceFor(project,item.id,doc);
    if (!source) throw Error("Missing TSX");
    const prior = summary.resources.flatMap(r => r.outputs).find(o => o.name === item.inputs[0]);
    const stale = !!prior && ["blocked","failed","stale","running"].includes(prior.status);
    return reply({ name:item.id, source, stale }, item.inputs.length ? tableFor(project,item.inputs[0],doc.inputs) : undefined);
  }
  if (item.mode === "table") {
    try { return reply({ name:item.id, item }, tableFor(project,item.names.includes(name) ? name : item.names[0],doc.inputs)); }
    catch { /* Oversized, missing or cleared outputs still have inline metadata. */ }
  }
  return reply({ name:item.id, item });
}

// Keep loopback paths stable for browser pairing and publication history.
export function notebookUrl(path: string) {
  return origin + path.replace("/preview/", "/notebook/local/");
}

export function invitation(project: Project) {
  const code = project.access?.invitations[0]?.code;
  return code ? "#pair=" + code : "";
}

export function outputs(projects: Project[]) {
  const lines = ["Models dev", "", "Preview and publication host  " + origin];
  for (const project of projects) {
    const { summary } = describe(project);
    lines.push("", "Notebook  " + summary.title.replace(/\s+/g, " ") + "  (" + basename(project.file) + ")", "  " + notebookUrl(project.path) + invitation(project), "",
      ...(project.canEdit ? ["Editing enabled · paired browsers can save changes to this notebook and linked code."] : []),
      "Resources (" + summary.resources.length + ")");
    for (const r of summary.resources) {
      const deps = r.inputs.length ? "  ← " + r.inputs.join(", ") : "";
      const status = r.mode === "declaration" ? "declaration only" : "local " + r.mode;
      lines.push("  " + r.kind + "." + r.id + "  [" + status + "]  " + r.label.replace(/\s+/g, " ") + deps, "    " + notebookUrl(r.path) + invitation(project));
    }
  }
  lines.push("", "Private pairing links. Do not share. No files uploaded. Press Ctrl+C to stop.");
  return lines.join("\n").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
}
