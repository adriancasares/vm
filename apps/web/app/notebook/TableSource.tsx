import { useState } from "react";
import { Check, Copy } from "lucide";
import { Link } from "react-router";
import type { Notebook } from "@models/protocol";
import { viewerPath } from "../lib/urls";
import type { Route } from "../routes/+types/viewer";
import { Icon } from "./Icon";
import { isArtifact, resultNames } from "./plan";

type Release = Extract<Route.ComponentProps["loaderData"], { page: "release" }>;

function Reference({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState(false);
  if (fallback) return <input readOnly aria-label={label} value={value} onFocus={e => e.target.select()} />;
  return <button className="table-reference" type="button" title={"Copy " + label}
    aria-label={copied ? "Copied " + label : "Copy " + label} onBlur={() => setCopied(false)}
    onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied(true); }
      catch { setFallback(true); }
    }}>
    <code>{value}</code><Icon shape={copied ? Check : Copy} />
  </button>;
}

export function TableSource({ page, doc, name }: { page: Release; doc: Notebook; name: string }) {
  const primary = page.kind === "dataset" && page.primary === name;
  const dataset = primary ? page : page.datasets?.[name];
  const block = doc.blocks.find(b => "source" in b && !isArtifact(b) && resultNames(b).includes(name));
  const inputs = block && "source" in block ? Object.values(block.inputs) : [];
  const book = viewerPath(page) + (page.kind === "notebook" ? "" : "?view=notebook");
  const historical = page.version !== page.latest;
  const source = dataset && !primary ? <Link to={viewerPath(dataset)}>{dataset.title}</Link>
    : <Link to={book + (historical ? (book.includes("?") ? "&" : "?") + "version=" + page.version : "")}>
      {doc.title || page.title}
    </Link>;
  return <>
    {primary && page.description && <p className="release-description">{page.description}</p>}
    <div className="table-origin">
      <span>{block ? <>Computed in {block.language === "sql" ? "SQL" : "Python"}
        {inputs.length > 0 && <> from {inputs.join(", ")}</>} · </> : !dataset ? "Saved snapshot from " : "From "}
        {source}</span>
      {dataset ? <Reference label="dataset ID" value={`datasets/${dataset.id}@${dataset.version}`} />
        : <Reference label="table reference" value={`datasets/${page.id}@${page.version}/${name}`} />}
    </div>
  </>;
}
