import { Check, Circle, CircleAlert, Clock } from "lucide";
import { Icon } from "./Icon";

/** 850 ms, 4.2 s, 12 s, 3 min 05 s. */
export function duration(ms: number): string {
  if (ms < 1000) return Math.max(0, Math.round(ms)) + " ms";
  if (ms < 10_000) return (ms / 1000).toFixed(1) + " s";
  if (ms < 60_000) return Math.round(ms / 1000) + " s";
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
}

export type ResultState = "Current" | "Stale" | "Running" | "Failed" | "Blocked" | "Cleared" | "Not run" | "Not shown" | "Loading";

export interface ResultStatusProps { state: ResultState; detail?: string }

export function ResultStatus({ state, detail }: ResultStatusProps) {
  const icon = state === "Current" ? Check : state === "Stale" ? Clock
    : state === "Failed" || state === "Blocked" ? CircleAlert : Circle;
  return <span className="nd-result-status" data-state={state} title={detail ?? state} aria-live="polite">
    {state === "Running" || state === "Loading" ? <span className="nb-spin" aria-hidden="true" /> : <Icon shape={icon} />}
    {state !== "Current" && state}
  </span>;
}

export function ResultFooter({ name, status, rows, columns, time, input, open }: {
  name: string; status: ResultStatusProps;
  rows?: string; columns?: number; time?: string; input?: string; open?: () => void;
}) {
  const indicator = <ResultStatus {...status} />;
  return !open ? <div className="nb-footer nd-table-footer">{indicator}</div> : <button type="button" className="nb-footer nd-table-footer"
    aria-label={"Open results for " + name + " in side panel"} aria-description={status.state} onClick={open}>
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
}
