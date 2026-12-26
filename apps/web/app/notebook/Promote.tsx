import { ArrowLeft, ChevronRight, Link2, X } from "lucide";
import { Icon } from "./Icon";
import { CopyLink, ReleaseLinks, releaseIcons } from "./ReleaseLinks";
import { viewerPath, type NotebookItem } from "../lib/urls";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseNotebook } from "@models/notebook";
import type { Notebook, NotebookRevision, Run, Visibility } from "@models/protocol";
import { descriptionLimit } from "../publish/options";
import { api } from "./client";
import { exposedTables, matches, notebookItems, selectedRun, targets, type Listing, type OwnedPublication, type Sharing, type Target } from "./targets";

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
  return <button type="button" onClick={() => open()}>Publish</button>;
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
    <dialog className="nb-publications" ref={dialog} aria-label="Publish and share">
      <header><h2>Publish and share</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><Icon shape={X} /></button></header>
      <p className="muted">You’re publishing from your private hosted draft. Readers see the version you publish. Later edits stay private until you update the release. Local files stay unchanged.</p>
      {review ? <PublishMenu {...review} refresh={() => open()} /> :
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
        <span><strong className="content-title">{p.title}</strong> · {p.visibility} · {p.sharing === "full" ? "All code, notes and frozen inputs" : "Final result"}
          {!!tables.length && <small>All rows and columns in {tables.join(", ")} · {run ? new Date(run.createdAt).toLocaleString() : "Run first"}</small>}
        </span>
      </label>)}
      <button type="button" disabled={busy || !selected.length} onClick={update}>
        {busy ? "Updating…" : "Approve and update selected (" + selected.length + ")"}
      </button>
    </section>}
  </details>;
}

const audience = {
  private: "Only you can open these links.",
  unlisted: "Anyone with a link can view this release.",
  public: "Anyone can find this release in Explore.",
};

const kinds = {
  notebook: { label: "Notebook", detail: "All notes, code and tables, with a link for each result." },
  artifact: { label: "Artifact", detail: "An interactive view, its code and any input table." },
  dataset: { label: "Dataset", detail: "A table readers can search, download and reuse." },
};

type Selection = { target: Target; previous?: OwnedPublication };
type Links = { release: Listing; items: NotebookItem[] };

function PublishMenu(review: Review & { refresh: () => void }) {
  const { doc, source, list, name, refresh } = review;
  const choices = targets(doc);
  const published = list.filter(p => p.version);
  const remaining = choices.filter(t => !published.some(p => matches(p, t)));
  const [selection, select] = useState<Selection | undefined>(() => {
    const target = choices.find(t => t.name === name);
    if (!target) return;
    const existing = list.filter(p => matches(p, target));
    if (existing.length <= 1) return { target, previous: existing[0] };
  });
  const [links, showLinks] = useState<Links>();
  const [withdrawing, setWithdrawing] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    heading.current?.closest("dialog")?.scrollTo(0, 0);
  }, [selection, links]);

  async function withdraw(p: OwnedPublication) {
    if (!confirm("Make " + p.title + " private? Existing copies will still work.")) return;
    setWithdrawing(true);
    try {
      await api("publications/" + p.id + "/withdraw", "POST", { version: p.version });
      refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setWithdrawing(false); }
  }

  const back = <button type="button" className="nb-publish-back" onClick={links ? refresh : () => select(undefined)}>
    <Icon shape={ArrowLeft} /> All publications
  </button>;
  if (links) return <>
    <h3 ref={heading} tabIndex={-1} role="status">{links.release.visibility === "private" ? "Private release saved" : "Published"} · v{links.release.version}</h3>
    <p>{audience[links.release.visibility]}</p>
    <ReleaseLinks {...links} />
    {back}
  </>;
  if (selection) return <>
    {back}
    <h3 ref={heading} tabIndex={-1}>
      {selection.previous?.version ? "Update" : "Publish"} {selection.target.kind}
      {selection.target.kind !== "notebook" && " · " + selection.target.name}
    </h3>
    <ReviewForm key={selection.previous?.id ?? "new"} {...review} {...selection} done={showLinks}
      separate={() => select({ target: selection.target })} />
  </>;

  return <>
    {published.length > 0 && <>
      <h3 ref={heading} tabIndex={-1}>Your releases</h3>
      {published.map(p => {
        const target = choices.find(t => matches(p, t));
        return <div className="nb-release" key={p.id}>
          <div className="nb-release-row">
            <Icon shape={releaseIcons[p.kind]} />
            <div>
              <a href={viewerPath(p)} target="_blank" rel="noopener">{p.title} ↗</a>
              <small>{kinds[p.kind].label}{target && p.kind !== "notebook" && target.name !== p.title && " · " + target.name} · {p.visibility} · v{p.version}</small>
            </div>
            {target ? <button type="button" aria-label={"Manage " + p.kind + " " + p.title}
              onClick={() => select({ target, previous: p })}>Manage</button> : <span>Block missing</span>}
          </div>
          <div className="row">
            {p.items?.length ? <details className="release-menu">
              <summary><Icon shape={Link2} /> Share links ({1 + p.items.length})</summary>
              <ReleaseLinks release={p} items={p.items} />
            </details> : <CopyLink path={viewerPath(p)} label={p.kind + " " + p.title} />}
            {p.visibility !== "private" && <button type="button" disabled={withdrawing}
              onClick={() => withdraw(p)}>Withdraw</button>}
          </div>
        </div>;
      })}
      {error && <p role="alert">{error}</p>}
      <UpdateGroup {...review} />
    </>}
    {remaining.length > 0 && <>
      <h3 ref={published.length ? undefined : heading} tabIndex={-1}>
        {published.length ? "Publish separately" : "What do you want to publish?"}
      </h3>
      <p className="muted">Each release has its own audience. Your working draft stays private.</p>
      {(["notebook", "artifact", "dataset"] as const).map(kind => {
        const available = remaining.filter(t => t.kind === kind);
        if (!available.length) return null;
        return <div className="nb-publish-kind" key={kind}>
          <div className="nb-release-row">
            <Icon shape={releaseIcons[kind]} />
            <div><strong>{kinds[kind].label}</strong><small>{kinds[kind].detail}</small></div>
          </div>
          {available.map(target => {
            const previous = list.find(p => matches(p, target));
            const label = previous?.title ?? (kind === "notebook" ? source.title : target.name);
            return <button type="button" key={target.name} aria-label={"Publish " + kind + " " + label}
              onClick={() => select({ target, previous })}>
              <span className="content-title">{label}</span><Icon shape={ChevronRight} />
            </button>;
          })}
        </div>;
      })}
    </>}
  </>;
}

function ReviewForm({ doc, source, runs, target, previous, done, separate }: Review & Selection & {
  done: (links: Links) => void; separate: () => void;
}) {
  const [title, setTitle] = useState(previous?.title ?? (target.kind === "notebook" ? source.title : target.name));
  const [description, setDescription] = useState(previous?.description ?? "");
  const [visibility, setVisibility] = useState<Visibility>(previous?.visibility ?? "private");
  const [sharing, setSharing] = useState<Sharing>(previous?.sharing ?? (target.kind === "notebook" ? "full" : "final"));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tables = exposedTables(doc, target, sharing);
  const run = selectedRun(runs, tables);
  const missing = !!tables.length && !run;
  const full = sharing === "full";

  async function submit() {
    setBusy(true); setError("");
    try {
      const release = await api<Listing>("publications" + (previous ? "/" + previous.id : ""), "POST", {
        notebookId: source.id, revision: source.revision, kind: target.kind, name: target.name,
        title, description, visibility, sharing, version: previous?.version, runId: run?.id, tables, confirmed,
      });
      done({ release, items: target.kind === "notebook" ? notebookItems(doc, tables) : [] });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return <form onSubmit={event => { event.preventDefault(); void submit(); }}>
    <fieldset disabled={busy}>
      {!!previous?.version && <p className="muted">This updates v{previous.version} from revision {previous.revision}. Existing links will open the new version.</p>}
      <label>Title<input value={title} required maxLength={200} onChange={e => setTitle(e.target.value)} /></label>
      <label>Description (optional)<textarea rows={2} maxLength={descriptionLimit} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="row">
        {target.kind !== "notebook" && <label>Include<select value={sharing} onChange={e => {
          setSharing(e.target.value as Sharing); setConfirmed(false);
        }}>
          <option value="final">Final result only</option><option value="full">Entire notebook</option>
        </select></label>}
        <label>Visibility<select value={visibility} onChange={e => {
          setVisibility(e.target.value as Visibility); setConfirmed(false);
        }}>
          <option value="private">Private · Only me</option><option value="unlisted">Unlisted · Anyone with the link</option>
          <option value="public">Public · Listed in Explore</option>
        </select></label>
      </div>
      <section>
        <strong>{full ? "All blocks, notes and referenced code" : target.kind === "artifact" ? "Visualization source" : "Frozen table"}</strong>
        {!!tables.length && <p>Every row and column in {tables.join(", ")}.</p>}
        {full && Object.keys(doc.inputs).length > 0 && <p>Includes frozen copies of inputs, even private files. Original files stay private.</p>}
        {target.kind === "notebook" && <p>Readers can open individual results or browse the whole notebook.</p>}
        <small>Revision {source.revision}{run && " · Run from revision " + run.revision + " · " + new Date(run.createdAt).toLocaleString()}</small>
        {missing && <p role="alert">{full && doc.blocks.some(b => b.language === "clear")
          ? "In Notebook options, choose Run all and keep intermediates once to freeze every table."
          : "Run " + (full ? "all blocks" : "this block") + " first to freeze the results."}</p>}
        {visibility !== "private" && <label className="row"><input type="checkbox" required checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)} /><span>I approve sharing this source and data with readers.</span></label>}
      </section>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={missing || !title.trim() || visibility !== "private" && !confirmed}>
        {busy ? "Saving…" : previous?.version ? "Update published version" : visibility === "private" ? "Save private release" : "Publish"}
      </button>
      {!!previous?.version && <button type="button" onClick={separate}>Create separate publication</button>}
    </fieldset>
  </form>;
}
