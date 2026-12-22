import { useEffect, useState } from "react";
import type { Run, WorkerInfo } from "@models/protocol";

/** 850 ms, 4.2 s, 12 s, 3 min 05 s. */
export function duration(ms: number): string {
  if (ms < 1000) return Math.max(0, Math.round(ms)) + " ms";
  if (ms < 10_000) return (ms / 1000).toFixed(1) + " s";
  if (ms < 60_000) return Math.round(ms / 1000) + " s";
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
}

/** Re-renders every `ms` while `on`. Returns the current time. */
export function useClock(on: boolean, ms = 100): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [on, ms]);
  return now;
}

function phase(run: Run): string {
  const p = run.progress;
  switch (p?.phase) {
    case "inputs": return "Loading inputs";
    case "container": return "Starting container";
    case "step": return p.step ? "Running " + p.step : "Running";
    case "uploading": return "Uploading results";
    default: return "Starting";
  }
}

/**
 * What an active run is doing and for how long, so waiting on an offline
 * worker or a queue reads differently from slow execution.
 */
export function ActiveRun({ run, worker, online, ahead }: {
  run: Run; worker?: WorkerInfo; online: boolean | undefined; ahead: number;
}) {
  const now = useClock(true);
  const name = worker?.name ?? "the worker";
  if (run.status === "queued") {
    const waited = duration(now - run.createdAt);
    let detail: string;
    if (online === false) detail = `${name} is offline. The run starts when it connects.`;
    else if (ahead) detail = `Waiting for ${ahead} earlier run${ahead === 1 ? "" : "s"} on ${name}.`;
    else detail = `Waiting for ${name} to pick it up.`;
    return <p role="status" className="nb-run" data-state="queued">
      <b>Queued</b> {waited} <span className="muted">· {detail}</span>
    </p>;
  }
  const started = run.startedAt ?? run.createdAt;
  const at = run.progress?.at;
  return <p role="status" className="nb-run" data-state="running">
    <b>{phase(run)}</b>{at && run.progress?.phase === "step" && " " + duration(now - at)}
    <span className="muted"> · {duration(now - started)} on {name}
      {run.startedAt && " · queued " + duration(run.startedAt - run.createdAt)}</span>
  </p>;
}

/** The finished run's total, wait and per-step times. */
export function RunTimes({ run }: { run: Run }) {
  if (!run.finishedAt) return null;
  const total = duration(run.finishedAt - run.createdAt);
  const ran = run.startedAt && duration(run.finishedAt - run.startedAt);
  const queued = run.startedAt && duration(run.startedAt - run.createdAt);
  const steps = Object.entries(run.progress?.steps ?? {});
  return <span className="nb-times">
    {total}{ran && <span className="muted"> (queued {queued}, ran {ran})</span>}
    {steps.length > 0 && <span className="muted"> · {steps.map(([id, ms]) => id + " " + duration(ms)).join(", ")}</span>}
  </span>;
}
