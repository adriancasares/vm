import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseNotebook } from "@models/notebook";
import type { Notebook, NotebookRevision, Run, Visibility } from "@models/protocol";
import { api } from "./client";
import { exposedTables, matches, selectedRun, targets, type Listing, type OwnedPublication, type Sharing, type Target } from "./targets";

const Open = createContext<(name?: string) => void>(() => {});

export function PromoteTable({ name }: { name: string; runId: string }) {
  const open = useContext(Open);
  return <button type="button" onClick={() => open(name)}>Publish dataset</button>;
}

export function PromoteArtifact({ title }: { title: string }) {
  const open = useContext(Open);
  return <button type="button" onClick={() => open(title)}>Publish artifact</button>;
}

export function Publications() {
  const open = useContext(Open);
  return <button type="button" onClick={() => open()}>Publications</button>;
}

interface Review {
  doc: Notebook;
  source: NotebookRevision;
  runs: Run[];
  list: OwnedPublication[];
  name?: string;
}

export function PublicationProvider({ children, save, runs }: {
  children: ReactNode; save: () => Promise<NotebookRevision>; runs: Run[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  async function open(name?: string) {
    setReview(undefined);
    setError("");
    dialog.current?.showModal();
    try {
      const { id, revision } = await save();
      const [source, list] = await Promise.all([
        api<NotebookRevision>("notebooks/" + id + "?revision=" + revision),
        api<OwnedPublication[]>("publications?notebook=" + id),
      ]);
      setReview({ source, doc: parseNotebook(source.files[source.entry]), list, runs, name });
    } catch (e) { setError((e as Error).message); }
  }
  return <Open.Provider value={open}>
    {children}
    <dialog className="nb-publications" ref={dialog} aria-label="Publications">
      <header className="section-heading"><h2>Publications</h2>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button></header>
      {review ? <ReviewForm {...review} refresh={() => open()} /> :
        error ? <p role="alert">{error}</p> : <p>Loading saved revision…</p>}
    </dialog>
  </Open.Provider>;
}

function ReviewForm({ doc, source, runs, list, name, refresh }: Review & { refresh: () => void }) {
  const choices = targets(doc);
  const initial = choices.find(t => t.name === name) ?? choices[0];
  const [target, setTarget] = useState(initial);
  const [previous, setPrevious] = useState(list.find(p => matches(p, initial)));
  const [title, setTitle] = useState(previous?.title ?? name ?? source.title);
  const [description, setDescription] = useState(previous?.description ?? "");
  const [visibility, setVisibility] = useState<Visibility>(previous?.visibility ?? "private");
  const [sharing, setSharing] = useState<Sharing>(previous?.sharing ?? (target.kind === "notebook" ? "full" : "final"));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Listing>();
  const tables = exposedTables(doc, target, sharing);
  const run = selectedRun(runs, tables);
  const missing = !!tables.length && !run;
  const full = sharing === "full";
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { setConfirmed(false); }, [target, sharing, visibility, previous]);
  function choose(t: Target, p?: OwnedPublication) {
    setTarget(t); setPrevious(p);
    setTitle(p?.title ?? (t.kind === "notebook" ? source.title : t.name));
    setDescription(p?.description ?? "");
    setVisibility(p?.visibility ?? "private");
    setSharing(p?.sharing ?? (t.kind === "notebook" ? "full" : "final"));
    setError("");
    form.current?.scrollIntoView({ block: "nearest" });
  }
  async function submit(withdraw?: OwnedPublication) {
    setBusy(true); setError("");
    try {
      if (withdraw) {
        await api("publications/" + withdraw.id + "/withdraw", "POST", { version: withdraw.version });
        refresh();
      } else {
        setDone(await api<Listing>("publications" + (previous ? "/" + previous.id : ""), "POST", {
          notebookId: source.id, revision: source.revision, kind: target.kind, name: target.name,
          title, description, visibility, sharing, version: previous?.version, runId: run?.id, tables, confirmed,
        }));
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (done) return <section>
    <p role="status"><strong>{done.title}</strong> · v{done.version} · {done.visibility}</p>
    <div className="row">
      <a href={"/p/" + done.id} target="_blank" rel="noopener">View release ↗</a>
      {done.kind === "artifact" && <>
        <a href={"/m/" + done.id} target="_blank" rel="noopener">View artifact ↗</a>
        <a href={"/edit/" + done.id}>Edit artifact</a>
      </>}
      <button type="button" onClick={refresh}>All publications</button>
    </div>
  </section>;
  return <>
    {list.map(p => {
      const t = choices.find(o => matches(p, o));
      return <div className="nb-release" key={p.id}>
        <div><strong>{p.title}</strong><br /><span className="muted">{p.kind} · {p.visibility} · {p.version
          ? "v" + p.version + " from revision " + p.revision : "Draft"}</span></div>
        {!!p.version && <a href={"/p/" + p.id} target="_blank" rel="noopener">View ↗</a>}
        {p.visibility !== "private" && <button type="button" disabled={busy} onClick={() => {
          if (confirm("Make " + p.title + " private? Existing copies will still work.")) void submit(p);
        }}>Withdraw</button>}
        {t ? <button type="button" disabled={busy} onClick={() => choose(t, p)}>Review</button> : "Block missing"}
      </div>;
    })}
    <form ref={form} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={busy}>
        <label>Publish from revision {source.revision}
          <select value={target.name} onChange={event => {
            const t = choices.find(item => item.name === event.target.value)!;
            choose(t, list.find(p => matches(p, t)));
          }}>
            {choices.map(t => <option key={t.name} value={t.name}>{t.kind === "notebook" ? t.name : t.kind + " · " + t.name}</option>)}
          </select>
        </label>
        {previous && <div className="row">Updating {previous.title}
          <button type="button" onClick={() => choose(target)}>Create separate publication</button></div>}
        <label>Title<input value={title} required maxLength={200} onChange={e => setTitle(e.target.value)} /></label>
        <label>Description<textarea value={description} onChange={e => setDescription(e.target.value)} /></label>
        <div className="row">
          {target.kind !== "notebook" && <label>Share<select value={sharing} onChange={e => setSharing(e.target.value as Sharing)}>
            <option value="final">Final result only</option><option value="full">Entire notebook</option>
          </select></label>}
          <label>Visibility<select value={visibility} onChange={e => setVisibility(e.target.value as Visibility)}>
            <option value="private">Private</option><option value="unlisted">Anyone with the link</option>
            <option value="public">Public</option>
          </select></label>
        </div>
        <section>
          <strong>{full ? "All blocks, notes and referenced code" : target.kind === "artifact" ? "Visualization source" : "Frozen result"}</strong>
          {!!tables.length && <p>Every row and column in {tables.join(", ")}. {run && "Run from revision " + run.revision + " · " + new Date(run.createdAt).toLocaleString()}</p>}
          {full && <p>Includes frozen copies of inputs, even private files. Original files stay private.</p>}
          {missing && <p role="alert">Run {full ? "all blocks" : "this block"} first to freeze the results.</p>}
          {visibility !== "private" && <label className="row"><input type="checkbox" required checked={confirmed}
            onChange={e => setConfirmed(e.target.checked)} />I approve sharing this source and data with readers.</label>}
        </section>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={missing || !title.trim() || visibility !== "private" && !confirmed}>
          {busy ? "Saving…" : previous?.version ? "Update published version" : visibility === "private" ? "Save private release" : "Publish"}
        </button>
      </fieldset>
    </form>
  </>;
}
