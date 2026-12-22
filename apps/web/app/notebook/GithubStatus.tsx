import { useEffect, useState } from "react";
import type { NotebookFiles } from "@models/protocol";
import { githubChanges, githubOrigin } from "./repository";

/** Compare the working files with the imported commit. Nothing is fetched or pushed. */
export function GithubStatus({ source }: { source: NotebookFiles }) {
  const [changes, setChanges] = useState<Awaited<ReturnType<typeof githubChanges>>>([]);
  useEffect(() => {
    let current = true;
    void githubChanges(source).then(next => { if (current) setChanges(next); });
    return () => { current = false; };
  }, [source]);
  const origin = githubOrigin(source);
  if (!origin || !changes.length) return null;
  const base = "https://github.com/" + origin.repo;
  return <>
    <button type="button" className="nb-github" popoverTarget="nb-github" title="Differs from the imported GitHub commit"
      aria-label={"Differs from GitHub in " + changes.length + (changes.length === 1 ? " file" : " files")}>
      <span>GitHub · </span>{changes.length} changed
    </button>
    <div id="nb-github" popover="auto" className="nb-files">
      <strong>Differs from GitHub</strong>
      <p>Compared with <a href={base + "/tree/" + origin.sha} target="_blank" rel="noreferrer">{origin.repo} at {origin.sha.slice(0, 7)}</a>.
        Edits save here and are not pushed.</p>
      <ul>{changes.map(({ path, status }) => <li key={path}>
        {status === "Added" ? <span>{path}</span>
          : <a href={base + "/blob/" + origin.sha + "/" + path} title="Open the original on GitHub"
            target="_blank" rel="noreferrer">{path}</a>}
        <span className="muted">{status}</span>
      </li>)}</ul>
    </div>
  </>;
}
