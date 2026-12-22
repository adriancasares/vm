import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker } from "react-router";
import type { NotebookFiles, NotebookRevision, Run, WorkerInfo } from "@models/protocol";
import { api } from "./client";
import { useDraft } from "./draft";
import { GithubStatus } from "./GithubStatus";
import { editBlocks, readDocument } from "./document-edit";
import { fileIds } from "./plan";
import { ArrowLeft, Ellipsis, Play } from "lucide";
import { Icon } from "./Icon";
import { Datasets } from "./Inputs";
import { Document } from "./Document";
import { RepositoryImport } from "./RepositoryImport";
import { Access } from "./Access";
import { useRunSocket } from "./events";
import { ActiveRun, duration, RunPill, RunTimes, useFinished } from "./RunStatus";

interface Props {
  source: NotebookRevision;
  host: string;
  workers: WorkerInfo[];
  runs: Run[];
  frame: string | null;
}

export function Workspace(props: Props) {
  const [source, setSource] = useState<NotebookFiles>(props.source);
  const [documentVersion, resetDocument] = useState(0);
  const [title, setTitle] = useState(props.source.title);
  const workerVersion = useRef(0);
  const [workers, setWorkers] = useState(props.workers);
  const [selected, setSelected] = useState(() =>
    // Old registrations linger, so start with the worker that was running last.
    [...workers].sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0))[0]?.id ?? "");
  const [runs, setRuns] = useState(props.runs);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const quick = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [remoteRevision, setRemoteRevision] = useState(props.source.revision);
  const draft = useDraft(props.source, source, title, remoteRevision);
  const { saved, dirty, conflict, save } = draft;
  const path = "notebooks/" + saved.id;
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const leave = blocker;
    function ask() {
      if (confirm("Discard unsaved notebook changes and leave?")) leave.proceed();
      else leave.reset();
    }
    if (conflict) ask();
    else save(true).then(() => leave.proceed(), ask);
  }, [blocker]);
  useEffect(() => {
    // A rejected save may mean another session saved first.
    if (draft.error) api<string>(path + "?head").then(setRemoteRevision, () => {});
  }, [draft.error, path]);
  // Oldest first: the worker claims in that order.
  const pending = runs.filter(r => r.status === "queued" || r.status === "running").reverse();
  const active = pending.at(-1);
  const worker = workers.find(w => w.id === selected);
  const [now, setNow] = useState<number>();
  const [missing, setMissing] = useState<string[]>([]);
  const parsed = useMemo(() => readDocument(source), [source]);
  const { doc } = parsed;
  const checks = doc ? fileIds(doc.inputs).map(id => "check=" + id).join("&") : "";
  useEffect(() => {
    if (!checks) { setMissing([]); return; }
    let current = true;
    async function check() {
      try {
        const ids = await api<string[]>("notebooks?" + checks);
        if (current) setMissing(ids);
      } catch (e) { if (current) setError((e as Error).message); }
    }
    void check();
    const timer = window.setInterval(check, 30000);
    return () => { current = false; clearInterval(timer); };
  }, [checks]);

  const refreshRuns = useCallback(() => {
    api<Run[]>("runs?notebookId=" + saved.id).then(setRuns, (e: Error) => setError(e.message));
  }, [saved.id]);
  const socket = useRunSocket(saved.id, refreshRuns);
  // A polling-only worker never holds a socket, so a recent poll also counts as online.
  const isOnline = (w: WorkerInfo) => !!socket.online?.includes(w.id)
    || (!!now && !!w.lastSeen && now - w.lastSeen < 45000);
  const known = !!socket.online || !!now;
  const online = worker && known ? isOnline(worker) : undefined;
  const runner = active && workers.find(w => w.id === active.workerId);
  const runnerOnline = runner && known ? isOnline(runner) : undefined;
  const finished = useFinished(runs, active);
  const runningBlock = active?.status === "running" && active.progress?.phase === "step" ? active.progress.step : undefined;

  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const version = workerVersion.current;
        const [list, devices, head] = await Promise.all([
          api<Run[]>("runs?notebookId=" + saved.id), api<WorkerInfo[]>("workers"), api<string>(path + "?head"),
        ]);
        if (!stopped) {
          setRemoteRevision(head);
          // An older poll can finish after registering or revoking a worker.
          if (version === workerVersion.current) setWorkers(devices);
          setRuns(list);
          setNow(Date.now());
        }
      } catch (e) { if (!stopped) setError((e as Error).message); }
      // With a live socket, changes arrive as events; this only catches stragglers.
      if (!stopped) timer = window.setTimeout(refresh, socket.live ? 15000 : active ? 1400 : 10000);
    }
    if (!busy) void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [active?.id, busy, saved.id, path, socket.live]);

  async function action(task: () => Promise<void>) {
    setBusy(true); setError("");
    try { await task(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function cancel() {
    if (active) void action(async () => { await api("runs?id=" + active.id, "DELETE"); });
  }

  function run(target?: string) {
    if (!worker) {
      if (!options.current?.matches(":popover-open")) options.current?.showPopover();
      if (!workers.length) options.current!.querySelector<HTMLDetailsElement>(".nb-worker")!.open = true;
      options.current?.querySelector<HTMLElement>(workers.length ? ".nb-worker-selector" : ".nb-worker summary")?.focus();
      return;
    }
    options.current?.hidePopover();
    void action(async () => {
      const snapshot = await save();
      const next = await api<Run>(path + "/run", "POST", { workerId: worker.id, revision: snapshot.revision, target });
      setRuns(current => [next, ...current]);
    });
  }

  return <article className="nb-work" onKeyDown={event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save().catch(() => {});
    }
  }}>
    <header className="nb-head nb-tools">
      <Link className="nb-back" to="/notebooks" aria-label="Notebooks" title="Back to notebooks">
        <Icon shape={ArrowLeft} />
      </Link>
      <input className="nb-title" value={title} aria-label="Notebook title" maxLength={200}
        placeholder="Untitled notebook" onChange={e => setTitle(e.target.value)}
        onBlur={() => { if (!title.trim()) setTitle(saved.title); }}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
      <GithubStatus source={source} />
      {dirty && draft.error && !conflict
        ? <button className="nb-save" type="button" disabled={draft.saving} title="Try saving again (⌘/Ctrl + S)"
          onClick={() => { save().catch(() => {}); }}>Save</button>
        : <span className="muted nb-saved" data-unsaved={(dirty && conflict) || undefined}>
          {!dirty ? "Saved" : conflict ? "Not saved" : "Saving…"}</span>}
      {active ? <RunPill run={active} worker={runner} online={runnerOnline} disabled={busy} onCancel={cancel} />
        : <button type="button" className="primary" disabled={busy} onClick={() => run()}>
          <Icon shape={Play} /> Run all
        </button>}
      <button type="button" className="nb-more" aria-label="Notebook options" title="Notebook options"
        popoverTarget="notebook-options"><Icon shape={Ellipsis} /></button>
    </header>
    <div className="nb-options" ref={options} id="notebook-options" popover="auto">
      <div className="notebook-editor nb-edit">
        <div className="quick" ref={quick} onClick={e => {
          if ((e.target as Element).closest("button")) options.current?.hidePopover();
        }} />
      </div>
      {doc && <Datasets doc={doc} update={inputs => setSource(editBlocks(source, { ...doc, inputs }, doc.blocks))} />}
      <div className="nb-tools">
        <select className="nb-worker-selector" value={worker?.id ?? ""} aria-label="Active worker" onChange={e => setSelected(e.target.value)}>
          <option value="">Select a worker</option>
          {workers.map(w => <option value={w.id} key={w.id}>{w.name}</option>)}
        </select>
        {worker && online !== undefined && <span className="muted" data-online={online}>{online ? "Online" : "Offline"}</span>}
      </div>
      <details className="nb-history">
        <summary>Run history · {runs.length}</summary>
        {!runs.length && <p>No runs yet.</p>}
        {runs.map(run => <div className="row" key={run.id}>
          <b>{run.status}</b> · Revision {run.revision} · {new Date(run.createdAt).toISOString()}
          {run.finishedAt && <> · <RunTimes run={run} /></>}
          {Object.entries(run.inputs ?? {}).map(([alias, ref]) => <code key={alias}>{alias} = {ref}</code>)}
          {run.outputs.map(name => <a key={name} href={"/api/v1/runs?" + new URLSearchParams({id:run.id, output:name})}
            download={name + ".arrow"}>{name} ↓</a>)}
        </div>)}
      </details>
      <Access id={saved.id} host={props.host} workerId={selected} onWorker={device => {
        workerVersion.current++;
        setWorkers(list => device ? [...list.filter(w => w.id !== device.id), device] : list.filter(w => w.id !== selected));
        setSelected(device?.id ?? "");
      }} />
      <RepositoryImport source={source} onImport={(next, label) => {
        if (confirm("Replace the working files with this import? Your current files stay in the previous revision.")) void action(async () => {
          await save();
          options.current?.hidePopover();
          setSource(next); setTitle(label); resetDocument(v => v + 1);
        });
      }} />
      <span className="muted">Private · Revision {saved.revision}</span>
    </div>
    {conflict && <p className="nb-history">
      A newer revision is available. {dirty && "Autosave is paused. Loading it will discard your unsaved edits."}{" "}
      <button disabled={busy} onClick={() => {
        if (!dirty || confirm("Replace your unsaved changes with the saved revision?")) void action(async () => {
          const latest = await api<NotebookRevision>(path);
          draft.load(latest); setSource(latest); resetDocument(v => v + 1); setTitle(latest.title); setError("");
        });
      }}>Load revision {remoteRevision}</button>
    </p>}
    {(error || (draft.error && !conflict)) && <p role="alert">{error || draft.error}</p>}
    {finished && <div className="nb-toast" role="status" data-state={finished.status}>
      {finished.status === "completed"
        ? <><span aria-hidden="true">✓</span> Completed in {duration((finished.finishedAt ?? Date.now()) - finished.createdAt)}</>
        : <><span aria-hidden="true">!</span> Run failed</>}
    </div>}
    {active && <ActiveRun run={active} worker={runner} online={runnerOnline}
      ahead={pending.filter(r => r.workerId === active.workerId && r !== active).length} />}
    {runs[0]?.error && <p role="alert">Run failed · {runs[0].error}</p>}
    <Document parsed={parsed} key={documentVersion} quick={quick}
      source={source} onChange={setSource} onRun={run} running={busy || !!active} runningBlock={runningBlock}
      results={{ missing, frame: props.frame, runs, active }} />
  </article>;
}
