import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { CliReceipt, CliReview } from "@models/protocol";
import { parseNotebook } from "@models/notebook";
import { notebookPath } from "../lib/urls";
import { ReleaseLinks } from "../notebook/ReleaseLinks";
import { notebookItems } from "../notebook/targets";
import { prior } from "./receipts";
import { publish, review, type Resource } from "./client";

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

function Success({ receipt, saved, plan, close }: { receipt: CliReceipt; saved: boolean; plan: CliReview; close: () => void }) {
  const { source, kind, title, tables } = plan;
  const items = kind === "notebook"
    ? notebookItems(parseNotebook(source.files[source.entry]), tables.map(t => t.name)) : [];
  return <>
    <p role="status">Version {receipt.version} is ready.</p>
    <div className="local-copy">
      <strong>Where to keep editing</strong>
      <p>Your private hosted draft contains the files you included. Editing it leaves your local files and this release unchanged.</p>
      {saved && <p className="muted">Use the Local or Hosted menu to switch copies in this browser.</p>}
      <div className="row">
        <button type="button" onClick={close}>Back to local notebook</button>
        <Link to={notebookPath(receipt.notebookId)}>Edit hosted copy</Link>
      </div>
    </div>
    <h3>Release links</h3>
    <p>{audience[plan.visibility]}</p>
    <ReleaseLinks release={{ id: receipt.id, kind, title }} items={items} />
    {!saved && <p role="alert">This browser couldn’t save the published version. The next publish may create a separate release.</p>}
  </>;
}

export function PublishDialog({ initialPath, project, resources, account, accountName, query, close }: {
  initialPath: string; project: string; resources: Resource[]; account?: string; accountName?: string; query: URLSearchParams; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState(initialPath);
  const notebook = path === project;
  const requested = query.get("review");
  const access = query.get("visibility");
  const [mode, setMode] = useState<Mode>(notebook && (requested === "full" || requested === "reproducible") ? requested : "presentation");
  const [visibility, setVisibility] = useState<Visibility>(access === "public" || access === "unlisted" ? access : "private");
  const [result, setResult] = useState<Awaited<ReturnType<typeof publish>> & { plan: CliReview }>();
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
    try {
      const result = await publish(account, path, plan, separate ? undefined : base, setProgress);
      setResult({ ...result, plan });
      dialog.current?.scrollTo(0, 0);
    } catch (e) { setError((e as Error).message); setPlan(undefined); }
    finally { setProgress(""); }
  }

  return <dialog ref={dialog} className="new-artifact local-review" aria-labelledby="local-review-title"
    onCancel={event => { event.preventDefault(); if (!progress) close(); }}>
    <h2 id="local-review-title">{!result ? "Publish and share"
      : result.plan.visibility === "private" ? "Private release saved" : "Published"}</h2>
    {result ? <Success {...result} close={close} /> : <>
      <p className="muted">{accountName && <>Publishing as <strong>{accountName}</strong>. </>}Upload starts when you confirm.</p>
      <div className="local-options">
        <label className="local-target">Publish as
          <select disabled={!!progress} value={path} onChange={event => {
            setPath(event.target.value);
            setMode("presentation");
            setConfirmed(false);
            setPlan(undefined);
          }}>
            <option value={project}>Notebook · Individual links for included results</option>
            {resources.filter(r => r.mode === "preview").map(r =>
              <option key={r.id} value={project + "/" + r.id}>Artifact · {r.id}</option>)}
            {resources.filter(r => r.mode === "table").flatMap(r =>
              (r.outputs.length > 1 ? r.outputs.map(o => o.name) : [r.id]).map(name =>
                <option key={name} value={project + "/" + name}>Dataset · {name}</option>))}
          </select>
        </label>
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
      {notebook ? <p>{mode === "presentation"
        ? "Includes prose, view code, the data behind each view and final tables."
        : "Includes notebook code, inputs and intermediate results."}
        {mode === "reproducible" && " Requires a matching verification run."}</p>
        : <p>This result gets its own link and audience. Check the included files and tables below.</p>}
      <p>{audience[visibility]} Readers can access the listed source and data.</p>
      {error ? <><p role="alert">{error}</p><button onClick={() => setRetry(retry + 1)}>Review again</button></> :
        plan ? <>
          <strong>{plan.title}</strong>
          <p className="muted">{base && !separate ? "Updates version " + base.version : "New " + plan.kind + " release"}</p>
          <div className="local-copy">
            <strong>Publishing from this computer</strong>
            <p>{base && !separate
              ? <>This updates your <Link to={notebookPath(base.notebookId)}>private hosted draft</Link> and its release.</>
              : "This saves the included files as a private hosted draft and creates a release for your chosen audience."}
              {" "}Your local files stay here. The two copies don’t sync. Readers see the released version until you publish an update.</p>
          </div>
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
    {!result && <div className="row">
      {progress && <span role="status">{progress}</span>}
      <button disabled={!!progress} onClick={close}>Close</button>
      {account && <button className="primary" disabled={!!progress || !confirmed || !plan} onClick={submit}>
        {progress ? "Publishing…" : "Confirm publish"}
      </button>}
    </div>}
  </dialog>;
}
