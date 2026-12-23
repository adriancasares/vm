import { useId, useRef, useState } from "react";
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
  const request = useRef(0);
  const [preview, setPreview] = useState<Review | null>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function apply(review?: Review) {
    const current = ++request.current;
    setError("");
    if (!review) setPreview(undefined);
    setMessage(review ? "" : "Checking saved copies…");
    try {
      const next = await submit(review?.review);
      if (current !== request.current) return;
      setPreview(next ?? null);
      if (review) setMessage("Freed " + size(review.bytes) + ".");
      else setMessage(next?.bytes ? "" : "No saved copies to delete.");
    } catch (e) {
      if (current !== request.current) return;
      setPreview(undefined);
      setMessage("");
      setError((e as Error).message);
    }
  }
  return <section className="nd-clear" aria-label={"Free up space " + id} data-drag-label="Free up space">
    <button type="button" popoverTarget={dialog} aria-haspopup="dialog" disabled={disabled}>
      <Icon shape={Eraser} />Free up space
    </button>
    <div className="nd-settings nd-clear-info" id={dialog} popover="auto" role="dialog" aria-label="Free up space"
      onBeforeToggle={event => {
        if (event.newState === "closed") request.current++;
        else if (names.length) void apply();
      }}>
      {names.length ? <>
        <strong>Future runs</strong>
        <p>Run all uses these tables without saving copies. No step below this button needs them.</p>
        <ul>{names.map(name => <li key={name}>
          <b>{name}</b>
          <span>{preview === undefined ? "—" : preview?.names.includes(name) ? "Saved" : "Not saved"}</span>
        </li>)}</ul>
        <strong>Run history</strong>
        <p>You can delete saved copies to free up space. Your source data and publications stay available.</p>
        {error && <div role="alert">{error}</div>}
      </> : <>
        <strong>No tables to remove here</strong>
        <p>Move this button below the last step that uses a table. The notebook always keeps final results and tables used by artifacts.</p>
      </>}
      <div className="nd-bar">
        {!!names.length && message && <span role="status">{message}</span>}
        <button type="button" popoverTarget={dialog} popoverTargetAction="hide">
          {names.length && preview?.bytes ? "Cancel" : "Close"}
        </button>
        {!!names.length && !!preview?.bytes && <button type="button" className="nd-delete" disabled={disabled}
          onClick={() => apply(preview)}>Delete {size(preview.bytes)}</button>}
      </div>
    </div>
  </section>;
}
