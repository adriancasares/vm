import type { LocalPreviewTable } from "@models/protocol";
import { duration } from "../notebook/RunStatus";
import { ResultStatus } from "../notebook/ResultFooter";
import { ReadTable } from "./ReadTable";
import type { Output } from "./client";
import { bytes } from "./PublishDialog";
import { usePreview } from "./usePreview";

export const states = {
  current: "Current", running: "Running", stale: "Stale", failed: "Failed", blocked: "Blocked",
  cleared: "Cleared", uncomputed: "Not run",
} as const;

export function Result({ output, table, primary, inspect }: { inspect?: (name: string) => void; output: Output; table?: LocalPreviewTable; primary: boolean }) {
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
    {sample && <ReadTable name={output.name} sample={sample} primary={primary} inspect={inspect} status={{ state: states[output.status] }} />}
  </>;
}

export function TablePanel({ path, output }: { path: string; output?: Output }) {
  const { value, error } = usePreview(path);
  if (error) return <p role="alert">{error}</p>;
  // Keep the search field mounted as the full table replaces the inline sample.
  if (output) return <Result output={output} table={value?.table} primary />;
  if (value?.table) return <ReadTable name={path.split("/").at(-1)!} sample={value.table} primary />;
  return <p className="muted">{value ? "No rows available." : "Loading rows…"}</p>;
}
