import { expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { sourceArchive, githubChanges, githubOrigin, githubRepository, localRepository, readNotebook } from "../app/notebook/repository";

const entry = "analysis/forecast.notebook.md";
const notebook = [
  "+++", 'title = "Forecast"', "+++",
  '```python id="baseline" src="../shared/baseline.py"', "```",
  '```python id="repeat" src="../shared/baseline.py"', "```",
].join("\n");

function file(path: string, content: string) {
  const bytes = new TextEncoder().encode(content);
  return { webkitRelativePath: "repo/" + path, size: bytes.length, arrayBuffer: vi.fn(async () => bytes.buffer) } as unknown as File;
}

it("resolves a public ref once, then fetches selected files by SHA and retains provenance", async () => {
  const sha = "a".repeat(40), tree = "b".repeat(40), blob = "c".repeat(40), shared = "d".repeat(40);
  const info = (path: string, sha: string, content: string, mode = "100644") =>
    ({ path, sha, size: content.length, mode, type: "blob" });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ sha, commit: { tree: { sha: tree } } }))
    .mockResolvedValueOnce(Response.json({ truncated: false, tree: [
      info("x.notebook.md", blob, ""), info(entry, blob, notebook), info("shared/baseline.py", shared, "pass"),
      info("link.notebook.md", shared, "", "120000"),
    ] }))
    .mockResolvedValueOnce(new Response(notebook))
    .mockResolvedValueOnce(new Response("pass"));
  const repository = await githubRepository("https://github.com/team/research.git", "work/test", request);
  expect(repository.entries).toEqual([entry, "x.notebook.md"]);
  expect(request).toHaveBeenCalledTimes(2);
  const { title, source } = await readNotebook(repository, entry);
  expect(title).toBe("Forecast");
  expect(source.files["shared/baseline.py"]).toBe("pass");
  expect(githubOrigin(source)).toMatchObject({ repo: "team/research", ref: "work/test", sha });
  expect(source.files[entry]).toContain('uid="');
  expect(await githubChanges(source)).toEqual([]);
  const { "shared/baseline.py": _, ...rest } = source.files;
  expect(await githubChanges({ entry, files: { ...rest, [entry]: source.files[entry].replaceAll("\n", "\r\n"), "new.sql": "" } }))
    .toEqual([{ path: "new.sql", status: "Added" }, { path: "shared/baseline.py", status: "Removed" }]);
  expect(await githubChanges({ entry, files: { ...source.files, "shared/baseline.py": "print(1)" } }))
    .toEqual([{ path: "shared/baseline.py", status: "Edited" }]);
  const legacy = { ".models-origin.json": JSON.stringify({ repo: "team/research", ref: "work/test", sha, path: entry }) };
  expect(await githubChanges({ entry, files: { ...rest, ...legacy } })).toEqual([]);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "commits/work%2Ftest", "git/trees/" + tree + "?recursive=1", "git/blobs/" + blob, "git/blobs/" + shared,
  ].map(path => "https://api.github.com/repos/team/research/" + path));
  for (const [, init] of request.mock.calls) expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
});

it("inspects local file names without reading other notebook or dotfile contents", async () => {
  const secret = file(".env", "private");
  const other = file("x.notebook.md", "unrelated");
  const shared = file("shared/baseline.py", "pass");
  const repo = localRepository([file(entry, notebook), shared, other, secret, file(".git/old.notebook.md", "")]);
  expect(repo.entries).toEqual([entry, "x.notebook.md"]);
  expect(shared.arrayBuffer).not.toHaveBeenCalled();
  const { source } = await readNotebook(repo, entry);
  expect(source).toEqual({ entry, files: { [entry]: notebook, "shared/baseline.py": "pass" } });
  expect(shared.arrayBuffer).toHaveBeenCalledOnce();
  expect(secret.arrayBuffer).not.toHaveBeenCalled();
  expect(other.arrayBuffer).not.toHaveBeenCalled();
});

it("rejects hidden or missing source files, escaped paths, oversized files and non-project URLs", async () => {
  for (const [path, error] of [["../.env", "Unsupported"], ["../../secret.py", "escapes"], ["missing.py", "Missing"]]) {
    const source = notebook.replaceAll("../shared/baseline.py", path);
    await expect(readNotebook(localRepository([file(entry, source)]), entry)).rejects.toThrow(error);
  }
  const large = file(entry, "x".repeat(256 * 1024 + 1));
  await expect(readNotebook(localRepository([large]), entry)).rejects.toThrow("256 KiB");
  expect(large.arrayBuffer).not.toHaveBeenCalled();
  const request = vi.fn<typeof fetch>();
  await expect(githubRepository("https://example.com/user/repo", "main", request)).rejects.toThrow("public GitHub");
  expect(request).not.toHaveBeenCalled();
});

it("round trips a monorepo notebook with working edits and no origin or unrelated files", async () => {
  const files = { [entry]: notebook, "shared/baseline.py": "print('Δ')", ".models-origin.json": "{}" };
  const zip = await sourceArchive({ entry, files });
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(entries)).toEqual([entry, "shared/baseline.py"]);
  const checkout = localRepository(Object.entries(entries).map(([path, bytes]) => file(path, strFromU8(bytes))));
  const { source } = await readNotebook(checkout, entry);
  expect(source.files).toEqual({ [entry]: notebook, "shared/baseline.py": "print('Δ')" });
  for (const bad of ["../script", ".git/config", "shared/.env", "SHARED/baseline.py"]) {
    await expect(sourceArchive({ entry, files: { ...files, [bad]: "" } })).rejects.toThrow(/path/);
  }
});
