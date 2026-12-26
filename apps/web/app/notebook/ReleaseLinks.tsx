import { useState } from "react";
import { ChartNoAxesColumn, Check, Database, Link2, NotebookText } from "lucide";
import { notebookItemPath, viewerPath, type NotebookItem } from "../lib/urls";
import { Icon } from "./Icon";
import type { Listing } from "./targets";
import "./release-links.css";

export const releaseIcons = { notebook: NotebookText, artifact: ChartNoAxesColumn, dataset: Database };

export function CopyLink({ path, label }: { path: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  async function copy() {
    const url = new URL(path, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFallback("");
    } catch { setFallback(url); }
  }
  return <>
    <button type="button" className="release-copy" aria-label={copied ? "Copied " + label + " link" : "Copy " + label + " link"}
      onClick={copy} onBlur={() => setCopied(false)}>
      <Icon shape={copied ? Check : Link2} /><span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
    {fallback && <input readOnly aria-label={label + " URL"} value={fallback} onFocus={e => e.target.select()} />}
  </>;
}

export function ReleaseLinks({ release, items, includePage = true }: {
  release: Pick<Listing, "id" | "kind" | "title">; items: NotebookItem[]; includePage?: boolean;
}) {
  const page = { kind: release.kind, name: release.title, path: viewerPath(release) };
  const links = [...(includePage ? [page] : []), ...items.map(item => ({ ...item, path: notebookItemPath(release, item) }))];
  return <div className="release-links">
    {items.length > 0 && <p>Each link opens a different view of the same page. All links give readers the same access.</p>}
    {links.map(({ kind, name, path }) => <div key={path}>
      <Icon shape={releaseIcons[kind]} />
      <a href={path} data-kind={kind} target="_blank" rel="noopener" aria-label={`View ${kind} ${name}`}>
        <small>{kind}</small><strong>{name} ↗</strong>
        <small className="release-path">{path}</small>
      </a>
      <CopyLink path={path} label={kind + " " + name} />
    </div>)}
  </div>;
}
