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

/** Why a run is waiting, or where it is running. */
function detail(run: Run, name: string, online: boolean | undefined, ahead: number): string {
  if (run.status === "running") return `${phase(run)} on ${name}.`;
  if (online === false) return `Queued. ${name} is offline. The run starts when it connects.`;
  if (ahead) return `Queued. Waiting for ${ahead} earlier run${ahead === 1 ? "" : "s"} on ${name}.`;
  return `Queued. Waiting for ${name} to pick it up.`;
}

/** The step a failed run stopped at, if it got that far. */
export function failedStep(run: Run): string | undefined {
  return run.status === "failed" && run.progress?.phase === "step" ? run.progress.step : undefined;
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

export function Spinner() {
  return <span className="nb-spin" aria-hidden="true" />;
}

/**
 * What the current run is doing and for how long, then how it ended. It sits
 * in the header's spare space, so it never moves the document or the buttons.
 */
export function RunPill({ run, worker, online, ahead, onCancel, disabled }: {
  run: Run; worker?: WorkerInfo; online: boolean | undefined; ahead: number; onCancel: () => void; disabled?: boolean;
}) {
  const active = run.status === "queued" || run.status === "running";
  const now = useClock(active);
  const name = worker?.name ?? "the worker";
  if (!active) {
    const done = run.status === "completed";
    return <span className="nb-pill" data-state={run.status} role="status">
      <span className="nb-mark" aria-hidden="true">{done ? "✓" : "!"}</span>
      <span className="nb-pill-label">{done
        ? "Completed in " + duration((run.finishedAt ?? now) - run.createdAt)
        : (failedStep(run) ?? "Run") + " failed"}</span>
    </span>;
  }
  const text = detail(run, name, online, ahead);
  const label = run.status === "running" ? phase(run) : online === false ? "Waiting for " + name : "Queued";
  const since = run.status === "queued" ? run.createdAt
    : (run.progress?.phase === "step" ? run.progress.at : undefined) ?? run.startedAt ?? run.createdAt;
  return <span className="nb-pill" data-state={run.status} title={text}>
    <Spinner />
    <span className="nb-pill-label" aria-hidden="true">{label}</span>
    <span className="nb-time" aria-hidden="true">{duration(now - since)}</span>
    <span className="nd-announce" role="status">{text}</span>
    <button type="button" className="nb-pill-cancel" disabled={disabled} onClick={onCancel}
      aria-label="Cancel run" title="Cancel run">×</button>
  </span>;
}

/** A run that finished while this page watched it, shown briefly. */
export function useFinished(runs: Run[], active: Run | undefined, ms = 4500): Run | undefined {
  const [watched, setWatched] = useState<string>();
  const [shown, setShown] = useState<Run>();
  useEffect(() => { if (active) setWatched(active.id); }, [active?.id]);
  useEffect(() => {
    if (!watched || active?.id === watched) return;
    const run = runs.find(r => r.id === watched);
    if (!run || run.status === "queued" || run.status === "running") return;
    setWatched(undefined);
    if (run.status !== "cancelled") setShown(run);
  }, [runs, active?.id, watched]);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(undefined), ms);
    return () => clearTimeout(timer);
  }, [shown, ms]);
  // A new run replaces the toast.
  return !active && shown && runs.some(run => run.id === shown.id) ? shown : undefined;
}
