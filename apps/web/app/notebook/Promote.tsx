import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseNotebook } from "@models/notebook";
import type { Notebook, NotebookRevision, Run, Visibility } from "@models/protocol";
import { descriptionLimit } from "../publish/options";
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
  const request = useRef(0);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  async function open(name?: string) {
    const current = ++request.current;
    setReview(undefined);
    setError("");
    dialog.current?.showModal();
    try {
      const { id, revision } = await save();
      const [source, list] = await Promise.all([
        api<NotebookRevision>("notebooks/" + id + "?revision=" + revision),
        api<OwnedPublication[]>("publications?notebook=" + id),
      ]);
      if (current !== request.current) return;
      setReview({ source, doc: parseNotebook(source.files[source.entry]), list, runs, name });
    } catch (e) { if (current === request.current) setError((e as Error).message); }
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

function UpdateGroup({ source, list, doc, runs, refresh }: Review & { refresh: () => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<string[]>();
  const choices = targets(doc);
  const options = list.flatMap(p => {
    const t = choices.find(o => matches(p, o));
    if (!p.version || !t) return [];
    const tables = exposedTables(doc, t, p.sharing);
    return [{ p, t, tables, run: selectedRun(runs, tables) }];
  });
  if (options.length < 2) return null;
  async function update() {
    setBusy(true);
    const messages = [];
    for (const { p, t, tables, run } of options) {
      if (!selected.includes(p.id)) continue;
      try {
        const next = await api<Listing>("publications/" + p.id, "POST", {
          notebookId: source.id, revision: source.revision, kind: p.kind, name: t.name,
          title: p.title, description: p.description, visibility: p.visibility, sharing: p.sharing,
          version: p.version, runId: run?.id, tables, confirmed: true,
        });
        messages.push(p.title + " · updated to v" + next.version);
      } catch (e) { messages.push(p.title + " · " + (e as Error).message); }
    }
    setOutcomes(messages);
    setBusy(false);
  }
  return <details className="nb-group">
    <summary>Update multiple publications</summary>
    {outcomes ? <section role="status">
      {outcomes.map((text, index) => <p key={index}>{text}</p>)}
      <button type="button" onClick={refresh}>Refresh publications</button>
    </section> : <section>
      <p>Review revision {source.revision}. Each update keeps its audience and succeeds or fails independently.</p>
      {options.map(({ p, tables, run }) => <label key={p.id} className="row">
        <input type="checkbox" disabled={busy || (!!tables.length && !run)} checked={selected.includes(p.id)}
          onChange={e => setSelected(e.target.checked ? [...selected, p.id] : selected.filter(id => id !== p.id))} />
        <strong>{p.title}</strong> · {p.visibility} · {p.sharing === "full" ? "All code, notes and frozen inputs" : "Final result"}
        {!!tables.length && <span>All rows and columns in {tables.join(", ")} · {run ? new Date(run.createdAt).toLocaleString() : "Run first"}</span>}
      </label>)}
      <button type="button" disabled={busy || !selected.length} onClick={update}>
        {busy ? "Updating…" : "Approve and update selected (" + selected.length + ")"}
      </button>
    </section>}
  </details>;
}

function ReviewForm({ doc, source, runs, list, name, refresh }: Review & { refresh: () => void }) {
  const choices = targets(doc);
  const initial = choices.find(t => t.name === name) ??
    choices.find(t => list[0] && matches(list[0], t)) ?? choices[0];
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
    <UpdateGroup source={source} list={list} doc={doc} runs={runs} refresh={refresh} />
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
        <label>Description<textarea maxLength={descriptionLimit} value={description} onChange={e => setDescription(e.target.value)} /></label>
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
          {missing && <p role="alert">{full && doc.blocks.some(b => b.language === "clear")
            ? "In Notebook options, choose Run all and keep intermediates once to freeze every table."
            : "Run " + (full ? "all blocks" : "this block") + " first to freeze the results."}</p>}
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
