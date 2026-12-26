import type { ReactNode } from "react";
import type { LocalPreviewTable } from "@models/protocol";
import { datasetReference, hostedInput } from "../notebook/plan";
import { duration } from "../notebook/RunStatus";
import { ResultStatus } from "../notebook/ResultFooter";
import { ReadTable } from "./ReadTable";
import type { Output, Resource } from "./client";
import { bytes } from "./inventory";
import { usePreview } from "./usePreview";

export const states = {
  current: "Current", running: "Running", stale: "Stale", failed: "Failed", blocked: "Blocked",
  cleared: "Cleared", uncomputed: "Not run",
} as const;

export function tableSource(item?: Resource, links?: ReactNode) {
  if (!item) return;
  if (item.kind === "input") {
    const ref = datasetReference(item.label);
    const source = hostedInput(ref);
    if (source?.kind === "datasets") return "From " + ref;
    if (source?.kind === "frozen") return "From a saved snapshot";
    if (source?.kind === "files") return "From a private file";
    if (/^(local|raw)\//.test(ref)) return "From " + ref.split("/").at(-1);
    return;
  }
  const language = item.kind === "sql" ? "SQL" : item.kind === "python" ? "Python" : undefined;
  if (language) return <>Computed in {language}{item.inputs.length > 0 && <> from {links ?? item.inputs.join(", ")}</>}</>;
}

export function Result({ output, table, primary, inspect, provenance }: {
  inspect?: (name: string) => void; output: Output; table?: LocalPreviewTable; primary: boolean; provenance?: ReactNode;
}) {
  const sample = table ?? (output.sample && {
    rows: output.sample, columns: output.columns, total: output.rows ?? output.sample.length,
  });
  return <>
    <div className="row local-stats">
      <ResultStatus state={states[output.status]} />
      {output.status === "current" && "Current"}
      {output.cached && <span>Cached</span>}
      {output.durationMs != null && <span>{duration(output.durationMs)}</span>}
      {output.bytes != null && <span>{bytes(output.bytes)}</span>}
      {output.finishedAt && <time dateTime={output.finishedAt}>{new Date(output.finishedAt).toLocaleString()}</time>}
      {sample && output.status !== "current" && <strong>Last successful result</strong>}
    </div>
    {output.error && <pre role="alert">{output.error}</pre>}
    {sample && <ReadTable name={output.name} sample={sample} primary={primary} provenance={provenance}
      inspect={inspect} status={{ state: states[output.status] }} />}
  </>;
}

export function TablePanel({ path, output }: { path: string; output?: Output }) {
  const { value, error } = usePreview(path);
  if (error) return <p role="alert">{error}</p>;
  const provenance = tableSource(value?.item);
  // Keep the search field mounted as the full table replaces the inline sample.
  if (output) return <Result output={output} table={value?.table} primary provenance={provenance} />;
  if (value?.table) return <ReadTable name={path.split("/").at(-1)!} sample={value.table} primary provenance={provenance} />;
  return <p className="muted">{value ? "No rows available." : "Loading rows…"}</p>;
}
