import { discoverNotebooks, ensureBlockIds, parseNotebook, resolveFile } from "@models/notebook";
import type { NotebookFiles } from "@models/protocol";

type GitRevision = { repo: string; ref: string; sha: string };
type Origin = GitRevision & { files?: Record<string, string> }; // path -> fingerprint at import
export type Repository = {
  git?: GitRevision;
  entries: string[];
  read(path: string): Promise<string>;
};

const originFile = ".models-origin.json";
const shaPattern = /^[a-f0-9]{40}$/;
const fileLimit = 256 * 1024;
const isSourcePath = (path: string) => path.length <= 200 &&
  path.split("/").every(part => /^[a-zA-Z0-9_@+-][a-zA-Z0-9._@+-]*$/.test(part));

function repositoryName(input: string) {
  const repo = input.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "").replace(/\.git$/, "");
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo)) {
    throw Error("Enter a public GitHub repository such as owner/repository.");
  }
  return repo;
}

export function githubOrigin(source?: NotebookFiles): Origin | undefined {
  if (!source?.files[originFile]) return;
  try {
    const { repo, ref, sha, path, files } = JSON.parse(source.files[originFile]);
    if (repo === repositoryName(repo) && typeof ref === "string" && typeof sha === "string" &&
      shaPattern.test(sha) && path === source.entry) {
      const known = files && typeof files === "object" && Object.values(files).every(v => typeof v === "string");
      return { repo, ref, sha, ...(known && { files }) };
    }
  } catch { /* Untrusted or edited metadata does not configure a repository. */ }
}

// The editor normalizes line endings, so they don't count as a difference.
async function fingerprint(text: string) {
  const bytes = new TextEncoder().encode(text.replace(/\r\n?/g, "\n"));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Files that differ from the imported commit. Imports without fingerprints report none. */
export async function githubChanges(source: NotebookFiles) {
  const original = githubOrigin(source)?.files;
  if (!original) return [];
  const paths = new Set([...Object.keys(original), ...Object.keys(source.files)]);
  paths.delete(originFile);
  const changes: { path: string; status: "Edited" | "Added" | "Removed" }[] = [];
  for (const path of [...paths].sort()) {
    if (!Object.hasOwn(source.files, path)) changes.push({ path, status: "Removed" });
    else if (!Object.hasOwn(original, path)) changes.push({ path, status: "Added" });
    else if (await fingerprint(source.files[path]) !== original[path]) changes.push({ path, status: "Edited" });
  }
  return changes;
}

type SourceFile = { size: number; bytes(): Promise<ArrayBuffer> };

function repository(files: Map<string, SourceFile>, git?: GitRevision): Repository {
  return {
    git,
    entries: discoverNotebooks([...files.keys()].filter(isSourcePath)),
    async read(path) {
      const file = files.get(path);
      if (!file) throw Error(`Missing source file: ${path}`);
      if (file.size > fileLimit) throw Error(`${path} exceeds 256 KiB.`);
      const bytes = await file.bytes();
      if (bytes.byteLength !== file.size) throw Error(`Source size changed for ${path}. Scan again.`);
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    },
  };
}

export function localRepository(files: Iterable<File>): Repository {
  const index = new Map<string, SourceFile>();
  for (const file of files) {
    const path = file.webkitRelativePath.split("/").slice(1).join("/");
    if (isSourcePath(path)) index.set(path, { size: file.size, bytes: () => file.arrayBuffer() });
  }
  return repository(index);
}

type TreeItem = { type: string; mode: string; sha: string; size: number; path: string };

/** Resolve the branch once, then only use immutable tree and blob IDs. */
export async function githubRepository(input: string, revision: string, request = fetch): Promise<Repository> {
  const repo = repositoryName(input);
  const ref = revision.trim() || "HEAD";
  if (ref === "." || ref === "..") throw Error("Enter a branch or commit.");
  async function get(path: string, raw = false) {
    const response = await request(`https://api.github.com/repos/${repo}/${path}`, {
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" },
    });
    if (!response.ok) throw Error(`GitHub returned ${response.status}. Check the repository and revision or choose a local folder.`);
    return response;
  }

  const commit: { sha: string; commit: { tree: { sha: string } } } = await (await get("commits/" + encodeURIComponent(ref))).json();
  const sha = commit.sha, tree = commit.commit.tree.sha;
  if (!shaPattern.test(sha) || !shaPattern.test(tree)) throw Error("Invalid GitHub commit.");
  const listing: { truncated: boolean; tree: TreeItem[] } =
    await (await get("git/trees/" + tree + "?recursive=1")).json();
  if (listing.truncated) throw Error("GitHub returned a partial tree. Choose a local checkout instead.");
  const index = new Map<string, SourceFile>();
  for (const item of listing.tree) {
    if (item.type !== "blob" || !["100644", "100755"].includes(item.mode) ||
        !isSourcePath(item.path) || !shaPattern.test(item.sha)) continue;
    index.set(item.path, {
      size: item.size,
      bytes: async () => (await get("git/blobs/" + item.sha, true)).arrayBuffer(),
    });
  }
  return repository(index, { repo, ref, sha });
}

/** Read the chosen entry and explicit source references only. Never execute imports. */
export async function readNotebook(repo: Repository, entry: string, previous?: NotebookFiles) {
  if (!repo.entries.includes(entry)) throw Error("Choose a notebook from the list.");
  const text = await repo.read(entry);
  const doc = parseNotebook(text);
  const files = new Map([[entry, text]]);
  for (const block of doc.blocks) {
    if (block.language === "markdown" || block.language === "input" || block.source.type !== "file") continue;
    const path = resolveFile(entry, block.source.path);
    if (!isSourcePath(path) || !/\.(?:py|sql|[jt]sx?)$/.test(path)) throw Error(`Unsupported source path: ${path}`);
    if (files.has(path)) continue;
    if (files.size >= 50) throw Error("A notebook can contain up to 50 files.");
    files.set(path, await repo.read(path));
  }
  if (repo.git) {
    // Compare against the source as it will be saved. Adding generated IDs
    // on the server alone would immediately mark a fresh import as edited.
    const normalized = ensureBlockIds({ entry, files: { [entry]: text } }, previous);
    files.set(entry, normalized.files[entry]);
    const originals: [string, string][] = [];
    for (const [path, source] of files) originals.push([path, await fingerprint(source)]);
    files.set(originFile, JSON.stringify({ ...repo.git, path: entry, files: Object.fromEntries(originals) }, null, 2));
  }
  const bytes = [...files.values()].reduce((n, s) => n + new TextEncoder().encode(s).length, 0);
  if (bytes > 1024 * 1024) throw Error("Notebook files exceed 1 MiB.");
  const title = doc.title ?? entry.split("/").at(-1)!.replace(/\.notebook\.md$/, "");
  return { source: { entry, files: Object.fromEntries(files) }, title };
}

// Export working files only. The origin is private editor metadata and a
// downloaded archive must not place files inside a checkout's .git directory.
export async function sourceArchive(source: NotebookFiles) {
  const { zipSync, strToU8 } = await import("fflate");
  const entries: Record<string, Uint8Array> = Object.create(null);
  const paths = new Set<string>();
  for (const [path, text] of Object.entries(source.files)) {
    if (path === originFile) continue;
    if (!isSourcePath(path) || path.split("/").some(s => s.endsWith(".") || s === "__proto__")) {
      throw Error("Rename the unsupported path before exporting: " + path);
    }
    if (paths.has(path.toLowerCase())) throw Error("Two paths differ only in case: " + path);
    paths.add(path.toLowerCase());
    entries[path] = strToU8(text);
  }
  return new Blob([new Uint8Array(zipSync(entries))], { type: "application/zip" });
}
