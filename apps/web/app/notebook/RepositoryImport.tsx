import { useState } from "react";
import type { NotebookFiles } from "@models/protocol";
import { githubOrigin, githubRepository, localRepository, readNotebook, type Repository } from "./repository";

export function RepositoryImport({ source, onImport }: {
  source?: NotebookFiles;
  onImport: (source: NotebookFiles, title: string) => void;
}) {
  const origin = githubOrigin(source);
  const [repo, setRepo] = useState<Repository>();
  const [entry, setEntry] = useState("");
  const [review, setReview] = useState<Awaited<ReturnType<typeof readNotebook>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function clear() {
    setRepo(undefined);
    setEntry("");
    setReview(undefined);
    setError("");
  }
  async function load(read: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await read(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not read the repository."); }
    finally { setBusy(false); }
  }
  function scan(open: () => Repository | Promise<Repository>) {
    clear();
    void load(async () => {
      const tree = await open();
      if (!tree.entries.length) throw Error("No *.notebook.md files found.");
      setRepo(tree);
      if (source && tree.entries.includes(source.entry)) setEntry(source.entry);
    });
  }

  return <details className="repository-import">
    <summary>{origin ? "Check for GitHub updates" : "Import from GitHub or a folder"}</summary>
    {origin && <p>Imported from {origin.repo} at <code>{origin.sha}</code> · {source?.entry}</p>}
    <fieldset disabled={busy}>
      <form onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        scan(() => githubRepository(String(data.get("repo")), String(data.get("ref"))));
      }}>
        <label>Public GitHub repository
          <input name="repo" required placeholder="owner/repository" defaultValue={origin?.repo} onChange={clear} />
        </label>
        <label>Branch or commit
          <input name="ref" placeholder="HEAD" defaultValue={origin?.ref} onChange={clear} />
        </label>
        <button type="submit">Find notebooks</button>
      </form>
      <label>Or choose a local checkout, including private repositories
        <input type="file" multiple {...{ webkitdirectory: "" }} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) scan(() => localRepository(files));
        }} />
      </label>
      {repo && <>
        {repo.git && <p>{repo.git.repo} · <code>{repo.git.sha}</code></p>}
        <label>Notebook path
          <select value={entry} onChange={event => {
            setEntry(event.target.value);
            setReview(undefined);
            setError("");
          }}>
            <option value="">Select a notebook</option>
            {repo.entries.map(path => <option key={path}>{path}</option>)}
          </select>
        </label>
        <button type="button" disabled={!entry} onClick={() => load(async () => {
          setReview(await readNotebook(repo, entry, source));
        })}>Review files</button>
      </>}
      {review && <>
        <p>Only these files will be imported. Check for private data before continuing.</p>
        <ul>{Object.keys(review.source.files).map(path => <li key={path}><code>{path}</code></li>)}</ul>
        <button type="button" onClick={() => {
          onImport(review.source, review.title);
          clear();
        }}>Import notebook</button>
      </>}
    </fieldset>
    {busy && <p role="status">Reading repository…</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
