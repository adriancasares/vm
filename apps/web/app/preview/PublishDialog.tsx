import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { CliReceipt, CliReview } from "@models/protocol";
import { prior, publish, review } from "./client";

type Mode = CliReview["mode"];
type Visibility = CliReview["visibility"];

export function bytes(n: number) {
  if (n < 1024) return n + " B";
  if (n < 1048576) return (n / 1024).toFixed(1) + " KiB";
  return (n / 1048576).toFixed(1) + " MiB";
}

const audience = {
  private: "Only you can view this release.",
  unlisted: "Anyone with the link can view this release.",
  public: "Anyone can find and view this release.",
};

function Contents({ plan }: { plan: CliReview }) {
  const files = Object.entries(plan.source.files);
  return <>
    <h3>Included · {bytes(plan.totalBytes + files.reduce((sum, [, source]) => sum + new TextEncoder().encode(source).length, 0))}</h3>
    <ul className="local-files">
      {files.map(([name, source]) => <li key={name}>
        <code>{name}</code><span>{bytes(new TextEncoder().encode(source).length)}</span>
      </li>)}
      {plan.tables.map(table => <li key={"arrow/" + table.name}>
        <code>{table.name} · Arrow</code><span>{bytes(table.bytes)}</span>
      </li>)}
    </ul>
    {!!plan.excluded.length && <details><summary>Excluded ({plan.excluded.length})</summary>
      <ul>{plan.excluded.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </details>}
    {plan.warnings.map((text, i) => <p className="local-warning" key={i}>{text}</p>)}
  </>;
}

function Success({ receipt, saved }: { receipt: CliReceipt; saved: boolean }) {
  const [message, setMessage] = useState("");
  const url = new URL(receipt.url, location.origin).href;
  return <>
    <p>Version {receipt.version} is ready.</p>
    <p><Link to={receipt.url}>View release</Link> · <Link to={"/notebooks/" + receipt.notebookId}>Edit private notebook</Link></p>
    <input aria-label="Release URL" readOnly value={url} onFocus={e => e.target.select()} />
    <button onClick={() => navigator.clipboard.writeText(url).then(() => setMessage("Copied"),
      () => setMessage("Select the link above to copy it."))}>Copy link</button>
    <span role="status">{message}</span>
    {!saved && <p role="alert">This browser couldn’t save the published version. The next publish may create a separate release.</p>}
  </>;
}

export function PublishDialog({ path, notebook, account, accountName, query, close }: {
  path: string; notebook: boolean; account?: string; accountName?: string; query: URLSearchParams; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const requested = query.get("review");
  const access = query.get("visibility");
  const [mode, setMode] = useState<Mode>(notebook && (requested === "full" || requested === "reproducible") ? requested : "presentation");
  const [visibility, setVisibility] = useState<Visibility>(access === "public" || access === "unlisted" ? access : "private");
  const [result, setResult] = useState<Awaited<ReturnType<typeof publish>>>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<CliReview>();
  const [base, setBase] = useState<CliReceipt>();
  const [separate, setSeparate] = useState(false);
  const [retry, setRetry] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setPlan(undefined);
    setError("");
    setConfirmed(false);
    setSeparate(false);
    setBase(account ? prior(account, path, mode) : undefined);
    review(path, { mode, visibility }, controller.signal).then(value => {
      if (!controller.signal.aborted) setPlan(value);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [account, mode, path, visibility, retry]);

  async function submit() {
    if (!account || !plan || progress || !confirmed || plan.mode !== mode || plan.visibility !== visibility) return;
    try { setResult(await publish(account, path, plan, separate ? undefined : base, setProgress)); }
    catch (e) { setError((e as Error).message); setPlan(undefined); }
    finally { setProgress(""); }
  }

  return <dialog ref={dialog} className="new-artifact local-review" aria-labelledby="local-review-title"
    onCancel={event => { event.preventDefault(); if (!progress) close(); }}>
    <h2 id="local-review-title">{result ? "Published" : "Review publication"}</h2>
    {result ? <Success {...result} /> : <>
      {accountName && <p>Publishing as <strong>{accountName}</strong></p>}
      <p className="muted">Review locally. Upload starts only when you confirm.</p>
      <div className="local-options">
        {notebook && <label>Include
          <select disabled={!!progress} value={mode} onChange={event => setMode(event.target.value as Mode)}>
            <option value="presentation">Presentation</option>
            <option value="full">Full notebook</option>
            <option value="reproducible">Reproducible</option>
          </select>
        </label>}
        <label>Visibility
          <select disabled={!!progress} value={visibility} onChange={event => setVisibility(event.target.value as Visibility)}>
            <option value="private">Private</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
          </select>
        </label>
      </div>
      {notebook && <p>{mode === "presentation"
        ? "Includes prose, view code, the data behind each view and final tables."
        : "Includes notebook code, inputs and intermediate results."}
        {mode === "reproducible" && " Requires a matching verification run."}</p>}
      <p>{audience[visibility]} Readers can access the listed source and data.</p>
      {error ? <><p role="alert">{error}</p><button onClick={() => setRetry(retry + 1)}>Review again</button></> :
        plan ? <>
          <strong>{plan.title}</strong>
          <p className="muted">{base && !separate ? "Updates version " + base.version : "New " + plan.kind + " release"}</p>
          {base && <label className="local-confirm">
            <input type="checkbox" disabled={!!progress} checked={separate}
              onChange={e => { setSeparate(e.target.checked); setConfirmed(false); }} />
            Create a separate notebook and release. Future updates from this browser will use the new link.
          </label>}
          <Contents plan={plan} />
          {account ? <label className="local-confirm">
            <input type="checkbox" disabled={!!progress} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            I reviewed the included files and can share them with this audience.
          </label> : <p>Close this review and sign in above to publish.</p>}
        </> : <p role="status">Preparing local review…</p>}
    </>}
    <div className="row">
      {progress && <span role="status">{progress}</span>}
      <button disabled={!!progress} onClick={close}>{result ? "Done" : "Close"}</button>
      {!result && account && <button className="primary" disabled={!!progress || !confirmed || !plan} onClick={submit}>
        {progress ? "Publishing…" : "Confirm publish"}
      </button>}
    </div>
  </dialog>;
}
