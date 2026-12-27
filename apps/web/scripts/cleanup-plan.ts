import { createHash } from "node:crypto";

// Decides what the retired site features left behind. Kept free of I/O, so the
// preview, the deletion and the tests all share exactly the same rules.

export interface Rows {
  publications: { id: string; owner_id: string; notebook_id: string; kind: string; title: string; visibility: string; version: number }[];
  releases: { publication_id: string; snapshot: string }[];
  artifacts: { id: string; owner_id: string; title: string; visibility: string; published_hash: string | null; presentation: string | null }[];
  revisions: { artifact_id: string; hash: string }[];
  revisionFiles: { artifact_id: string; hash: string; path: string }[];
  /** The newest revision of each hosted draft. */
  drafts: { id: string; owner_id: string; title: string }[];
  runs: { id: string; notebook_id: string; worker_id: string; output_prefix: string | null; outputs: string | null;
    retained: string | null; pending_delete: string | null }[];
  datasets: { id: string; owner_id: string; name: string; status: string }[];
}

export interface Entry { id: string; owner: string; title: string; kind: string; visibility: string; reason?: string }
export interface Plan { remove: Entry[]; keep: Entry[]; objects: string[]; sql: string[]; fingerprint: string }

// Only the retired features used these, so every row goes. Children come first.
export const retiredTables = ["notebook_access", "notebook_avatar", "notebook_run", "notebook_revision", "personal_worker",
  "frozen_input", "edit_revision", "edit_session", "edit_budget", "chat_reply", "agent_code", "mcp_connection", "apikey"];

const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";

function* chunks<T>(list: T[], size: number) {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

export function plan(rows: Rows): Plan {
  const snapshots = new Map<string, { text: string; tables: string[]; manifest: boolean }[]>();
  for (const { publication_id: id, snapshot } of rows.releases) {
    const { tables = {}, manifest } = JSON.parse(snapshot) as { tables?: Record<string, string>; manifest?: unknown };
    snapshots.set(id, [...snapshots.get(id) ?? [], { text: snapshot, tables: Object.values(tables), manifest: !!manifest }]);
  }
  // The first CLI releases have no manifest and belong to a hosted draft. Their
  // imported run or uploaded tables still show where they came from.
  const imported = new Set(rows.runs.filter(r => r.worker_id === "local-cli").map(r => r.notebook_id));
  const pages = new Map<string, Entry & { cli: boolean }>();
  // Clearing runs would erase the only evidence for these, so mark them for good.
  const unmarked: string[] = [];
  for (const a of rows.artifacts) {
    pages.set(a.id, { id: a.id, owner: a.owner_id, title: a.title, kind: "artifact",
      visibility: a.published_hash ? a.visibility : "unpublished", cli: false });
  }
  for (const p of rows.publications) {
    const uploads = "releases/cli/" + createHash("sha256").update(p.owner_id).digest("hex") + "/";
    const marked = p.notebook_id.startsWith("local:")
      || (snapshots.get(p.id) ?? []).some(s => s.manifest || s.tables.some(key => key.startsWith(uploads)));
    const cli = marked || imported.has(p.notebook_id);
    if (cli && !marked) unmarked.push(p.id);
    pages.set(p.id, { id: p.id, owner: p.owner_id, title: p.title, kind: p.kind,
      visibility: p.version ? p.visibility : "unpublished", cli });
  }
  const files = rows.datasets.map(d => ({ id: d.id, owner: d.owner_id, title: d.name, kind: "file", visibility: d.status }));

  // A kept page can load another page or a public file by ID. Follow those
  // references until nothing new turns up.
  const kept = new Map<string, Entry>();
  const queue: Entry[] = [];
  const retain = ({ id, owner, title, kind, visibility }: Entry, reason: string) => {
    if (kept.has(id)) return;
    const entry = { id, owner, title, kind, visibility, reason };
    kept.set(id, entry);
    queue.push(entry);
  };
  for (const page of pages.values()) if (page.cli) retain(page, "published with the CLI");
  const candidates = [...pages.values(), ...files];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const text = (snapshots.get(next.id) ?? []).map(s => s.text).join("\n");
    for (const other of candidates) if (text.includes(other.id)) retain(other, "used by " + next.id);
  }

  const drafts = rows.drafts.map(d => ({ id: d.id, owner: d.owner_id, title: d.title, kind: "draft", visibility: "private" }));
  const remove: Entry[] = [...pages.values(), ...files].filter(e => !kept.has(e.id))
    .map(({ id, owner, title, kind, visibility }) => ({ id, owner, title, kind, visibility }));
  remove.push(...drafts);

  const gone = new Set(remove.filter(e => e.kind !== "draft").map(e => e.id));
  const protectedKeys = new Set([...kept.keys()].flatMap(id => (snapshots.get(id) ?? []).flatMap(s => s.tables)));
  const keys = new Set<string>();
  for (const id of gone) for (const s of snapshots.get(id) ?? []) for (const key of s.tables) {
    // Uploads are shared by content and bundled tables ship with the site. Leave both.
    if (key.startsWith("releases/runs/")) keys.add(key);
  }
  for (const run of rows.runs) {
    const outputs = run.output_prefix ? (JSON.parse(run.outputs ?? "[]") as string[]).map(name => run.output_prefix + name) : [];
    const retained = (JSON.parse(run.retained ?? "[]") as { key: string }[]).map(t => t.key);
    for (const key of [...outputs, ...retained, ...JSON.parse(run.pending_delete ?? "[]") as string[]]) {
      if (key.startsWith("runs/")) keys.add(key);
    }
  }
  for (const f of rows.revisionFiles) if (gone.has(f.artifact_id)) keys.add(`artifacts/${f.artifact_id}/${f.hash}/${f.path}`);
  for (const r of rows.revisions) if (gone.has(r.artifact_id)) keys.add(`compiled/v1/${r.artifact_id}/${r.hash}.json`);
  for (const a of rows.artifacts) {
    const image = gone.has(a.id) && a.presentation && (JSON.parse(a.presentation) as { thumbnail?: string }).thumbnail;
    if (image) keys.add(`thumbnails/${a.id}/${image}.png`);
  }
  for (const f of files) if (gone.has(f.id)) keys.add("datasets/" + f.id);
  const objects = [...keys].filter(key => !protectedKeys.has(key)).sort();

  const sql = [...chunks(unmarked.sort(), 100)].map(part =>
    `update "publication" set "notebook_id" = 'local:' || "notebook_id" where "id" in (${part.map(quote).join(", ")});`);
  sql.push(...retiredTables.map(table => `delete from "${table}";`));
  const ids = (list: Entry[]) => [...chunks([...new Set(list.map(e => e.id))].sort(), 100)].map(part => part.map(quote).join(", "));
  const oldFiles = remove.filter(e => e.kind === "file");
  const oldPages = remove.filter(e => e.kind !== "file" && e.kind !== "draft");
  for (const list of ids(oldPages)) {
    sql.push(`delete from "publication_release" where "publication_id" in (${list});`, `delete from "publication" where "id" in (${list});`,
      `delete from "revision_file" where "artifact_id" in (${list});`, `delete from "revision" where "artifact_id" in (${list});`,
      `delete from "artifact_star" where "artifact_id" in (${list});`, `delete from "artifact" where "id" in (${list});`);
  }
  for (const list of ids(oldFiles)) sql.push(`delete from "dataset" where "id" in (${list});`);
  for (const list of ids(remove.filter(e => !kept.has(e.id)))) sql.push(`delete from "library_activity" where "content_id" in (${list});`);

  const fingerprint = createHash("sha256").update(JSON.stringify([objects, sql])).digest("hex").slice(0, 12);
  return { remove, keep: [...kept.values()], objects, sql, fingerprint };
}
