// Lists, and on request deletes, what hosted notebooks, uploads and the artifact
// editor left behind. Pages published with the CLI stay. See the web README.
//
//   node scripts/cleanup-hosted.ts --local
//   node scripts/cleanup-hosted.ts --production --profile personal
//   … --delete <code printed by the preview>
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { plan, type Entry, type Rows } from "./cleanup-plan.ts";

const { values: v } = parseArgs({ options: {
  local: { type: "boolean" }, production: { type: "boolean" }, delete: { type: "string" },
  profile: { type: "string" }, "persist-to": { type: "string" },
} });
if (!!v.local === !!v.production) throw Error("Choose --local or --production.");
if (v.production && v["persist-to"]) throw Error("--persist-to is for --local.");

const web = fileURLToPath(new URL("..", import.meta.url));
const run = promisify(execFile);
const common = ["--config", "wrangler.jsonc", ...(v.profile ? ["--profile", v.profile] : []),
  ...(v.production ? ["--remote", "--env", "production"] : ["--local", ...(v["persist-to"] ? ["--persist-to", v["persist-to"]] : [])])];
async function wrangler(...args: string[]) {
  const { stdout } = await run("pnpm", ["exec", "wrangler", ...args, ...common], { cwd: web, maxBuffer: 1024 ** 3 });
  return stdout;
}
async function query<T>(sql: string): Promise<T[]> {
  const text = await wrangler("d1", "execute", "models", "--json", "--command", sql);
  return (JSON.parse(text.slice(text.indexOf("["))) as { results: T[] }[])[0]!.results;
}
// Snapshots hold whole notebooks, so read big tables a page at a time.
async function all<T>(columns: string, table: string, size = 1000): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = await query<T>(`select ${columns} from "${table}" order by rowid limit ${size} offset ${rows.length}`);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

async function read() {
  const rows: Rows = {
    publications: await all("id, owner_id, notebook_id, kind, title, visibility, version", "publication"),
    releases: await all("publication_id, snapshot", "publication_release", 25),
    artifacts: await all("id, owner_id, title, visibility, published_hash, presentation", "artifact"),
    revisions: await all("artifact_id, hash", "revision"),
    revisionFiles: await all("artifact_id, hash, path", "revision_file"),
    drafts: await query(`select id, owner_id, title from "notebook_revision" as r
      where version = (select max(version) from "notebook_revision" where id = r.id) order by id`),
    runs: await all("id, notebook_id, worker_id, output_prefix, outputs, retained, pending_delete", "notebook_run", 200),
    datasets: await all("id, owner_id, name, status", "dataset"),
  };
  const users = await all<{ id: string; name: string; email: string }>("id, name, email", "user");
  return { rows, users: new Map(users.map(u => [u.id, u.name + " <" + u.email + ">"])) };
}

const printable = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
function list(heading: string, entries: Entry[], users: Map<string, string>) {
  console.log("\n" + heading + " (" + entries.length + ")");
  for (const [owner, mine] of Map.groupBy(entries, e => e.owner)) {
    console.log("  " + printable(users.get(owner) ?? "Unknown owner " + owner));
    for (const e of mine) {
      console.log("    " + [e.kind.padEnd(8), e.visibility.padEnd(11), e.id, printable(e.title)].join("  ") + (e.reason ? "  (" + e.reason + ")" : ""));
    }
  }
}

const { rows, users } = await read();
const result = plan(rows);
list("KEEP", result.keep, users);
list("DELETE", result.remove, users);
const shared = result.remove.filter(e => ["public", "unlisted"].includes(e.visibility)).length;
console.log("\n" + result.remove.length + " items from " + new Set(result.remove.map(e => e.owner)).size + " accounts, " + shared +
  " with a working public or unlisted link. " + result.objects.length + " stored files.");
console.log("Also clears all hosted run history, workers, agent sessions and API tokens.");

if (v.delete === undefined) {
  console.log("\nPreview only. Nothing was deleted. To delete exactly this, add --delete " + result.fingerprint);
} else {
  if (v.delete !== result.fingerprint) throw Error("The content changed since that preview. Nothing was deleted. Review the list above and use the new code " + result.fingerprint + ".");
  if (v.production) {
    // The previous site could still create hosted content while this runs.
    const { status } = await fetch("https://votermodels.com/api/v1/workers", { redirect: "manual" });
    if (status !== 404) throw Error("votermodels.com still serves hosted notebooks (" + status + "). Deploy the removal first. Nothing was deleted.");
  }
  // Files go first. The rows still name them, so a failed run can be repeated.
  let done = 0;
  const pending = [...result.objects];
  await Promise.all(Array.from({ length: v.local ? 1 : 6 }, async () => {
    for (let key = pending.shift(); key !== undefined; key = pending.shift()) {
      await wrangler("r2", "object", "delete", "models-artifacts/" + key);
      if (++done % 25 === 0) console.log(done + " of " + result.objects.length + " files deleted");
    }
  }));
  const dir = mkdtempSync(join(tmpdir(), "models-cleanup-"));
  try {
    const file = join(dir, "cleanup.sql");
    writeFileSync(file, result.sql.join("\n"));
    await wrangler("d1", "execute", "models", "--yes", "--file", file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const after = plan((await read()).rows);
  if (after.remove.length || after.keep.length !== result.keep.length) throw Error("Some content differs from the plan. Run the preview again.");
  console.log("\nDeleted. " + after.keep.length + " kept items are still in place.");
}
