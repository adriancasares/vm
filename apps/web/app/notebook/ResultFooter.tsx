import { Check, Circle, CircleAlert, Clock } from "lucide";
import { Icon } from "./Icon";
import { duration, RunProgress, Spinner, type RunActivity } from "./RunStatus";

export type ResultState = "Current" | "Stale" | "Running" | "Failed" | "Blocked" | "Cleared" | "Not run" | "Not shown" | "Loading";

export interface ResultStatusProps { state: ResultState; detail?: string }

export function ResultStatus({ state, detail }: ResultStatusProps) {
  const icon = state === "Current" ? Check : state === "Stale" ? Clock
    : state === "Failed" || state === "Blocked" ? CircleAlert : Circle;
  return <span className="nd-result-status" data-state={state} title={detail ?? state} aria-live="polite">
    {state === "Running" || state === "Loading" ? <Spinner /> : <Icon shape={icon} />}
    {state !== "Current" && state}
  </span>;
}

export function ResultFooter({ name, status, activity, rows, columns, time, input, open }: {
  name: string; status: ResultStatusProps; activity?: RunActivity;
  rows?: string; columns?: number; time?: string; input?: string; open?: () => void;
}) {
  const cancel = activity?.onCancel;
  const done = activity?.run.status === "completed" ? activity.run : undefined;
  const indicator = cancel ? <RunProgress {...activity} /> : <>
    <ResultStatus {...status} />
    {done?.finishedAt != null && <span className="nd-completed" role="status">Completed in {duration(done.finishedAt - done.createdAt)}</span>}
  </>;
  const label = cancel ? (activity.run.status === "queued" ? "Queued" : "Running") : status.state;
  const footer = !open ? <div className="nb-footer nd-table-footer">{indicator}</div> : <button type="button" className="nb-footer nd-table-footer"
    aria-label={"Open results for " + name + " in side panel"} aria-description={label} onClick={open}>
    <span className="nd-result-label">{indicator}<span className="nd-table-name">{name}</span></span>
    <span className="nd-stats" aria-live="polite">
      {rows === undefined ? <>
        <span>Artifact</span>
        {input && <span>From {input}</span>}
      </> : <>
        <span>{rows}</span>
        <span>{columns} {columns === 1 ? "col" : "cols"}</span>
        {time && <span>{time}</span>}
      </>}
    </span>
    <span className="nd-open">Open results</span>
  </button>;
  if (!cancel) return footer;
  return <div className="nd-active-footer">
    {footer}
    <button type="button" className="nd-cancel" aria-label="Cancel run" disabled={activity.disabled}
      onClick={cancel}>Cancel</button>
  </div>;
}
