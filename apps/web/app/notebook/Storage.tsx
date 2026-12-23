import { useId, useState } from "react";
import { Eraser } from "lucide";
import type { Notebook, Run } from "@models/protocol";
import { MiB, notebookLimit } from "../lib/datasets";
import { Icon } from "./Icon";
import { intermediates } from "./plan";

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  return bytes < MiB ? Math.ceil(bytes / 1024) + " KiB" : Number((bytes / MiB).toFixed(1)) + " MiB";
}

export function StorageMeter({ runs }: { runs: Run[] }) {
  const legacy = runs.some(run => run.outputs.length && !run.sizes);
  const used = runs.reduce((sum, run) => sum + Object.values(run.sizes ?? {}).reduce((n, bytes) => n + bytes, 0), 0);
  const title = legacy ? "Run all to measure older results" : "Retained notebook results";
  return <span className="nb-storage" title={title}>
    {!legacy && <meter aria-label="Result storage" min={0} max={notebookLimit} value={used} />}
    {legacy ? "Older results" : size(used)} / {size(notebookLimit)}
  </span>;
}

export interface Review { review: string; names: string[]; bytes: number }

export function ClearCell({ id, doc, disabled, submit }: {
  id: string; doc: Notebook; disabled: boolean;
  submit: (review?: string) => Promise<Review | undefined>;
}) {
  const names = intermediates(doc, id);
  const dialog = useId();
  const [preview, setPreview] = useState<Review>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function apply(review?: Review) {
    setError("");
    setPreview(undefined);
    if (!names.length) { setMessage(""); return; }
    setMessage(review ? "Clearing…" : "Checking saved copies…");
    try {
      const next = await submit(review?.review);
      if (review) setMessage("Cleared " + size(review.bytes) + ".");
      else setMessage(next?.bytes ? "" : "No saved copies to clear.");
      setPreview(next?.bytes ? next : undefined);
    } catch (e) {
      setMessage("");
      setError((e as Error).message);
    }
  }
  return <section className="nd-clear" aria-label={"Clear intermediates " + id} data-drag-label="Clear intermediates">
    <button type="button" popoverTarget={dialog} aria-haspopup="dialog" disabled={disabled}>
      <Icon shape={Eraser} />Clear intermediates
    </button>
    <div className="nd-settings nd-clear-info" id={dialog} popover="auto" role="dialog" aria-label="Clear intermediates"
      onBeforeToggle={event => { if (event.newState === "open") void apply(); }}>
      {names.length ? <>Run all skips saving <b>{names.join(", ")}</b>.</>
        : "No intermediate tables to clear here. Final results, artifact inputs and tables used below stay available."}
      {preview && <div>
        Remove saved copies of <b>{preview.names.join(", ")}</b> from run history?
        Original files and publications stay available.
        <div className="nd-bar">
          <button type="button" disabled={disabled} onClick={() => apply(preview)}>Clear {size(preview.bytes)}</button>
          <button type="button" popoverTarget={dialog} popoverTargetAction="hide">Cancel</button>
        </div>
      </div>}
      {message && <div role="status">{message}</div>}
      {error && <div role="alert">{error}</div>}
    </div>
  </section>;
}
