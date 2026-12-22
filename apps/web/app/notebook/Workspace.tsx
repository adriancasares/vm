import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker } from "react-router";
import type { NotebookFiles, NotebookRevision, Run, WorkerInfo } from "@models/protocol";
import { api } from "./client";
import { parseNotebook } from "@models/notebook";
import { fileIds } from "./plan";
import { ArrowLeft, Check, Ellipsis } from "lucide";
import { Wordmark } from "../LibraryHeader";
import { Icon } from "./Icon";
import { Document, type NotebookView } from "./Document";
import { RepositoryImport } from "./RepositoryImport";
import { Access } from "./Access";
import { Output } from "./Output";
import { useRunSocket } from "./events";
import { ActiveRun, duration, RunPill, RunTimes, useFinished, useVisible } from "./RunStatus";

interface Props {
  source: NotebookRevision;
  host: string;
  workers: WorkerInfo[];
  runs: Run[];
  frame: string | null;
}

export function Workspace(props: Props) {
  const [saved, setSaved] = useState(props.source);
  const [source, setSource] = useState<NotebookFiles>(props.source);
  const [documentVersion, resetDocument] = useState(0);
  const [title, setTitle] = useState(saved.title);
  const workerVersion = useRef(0);
  const [workers, setWorkers] = useState(props.workers);
  const [selected, setSelected] = useState(workers[0]?.id ?? "");
  const [runs, setRuns] = useState(props.runs);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<NotebookView>("Document");
  const quick = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const dirty = saved.files !== source.files || saved.title !== title || saved.entry !== source.entry;
  const path = "notebooks/" + saved.id;
  const [remoteRevision, setRemoteRevision] = useState(saved.revision);
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (confirm("Discard unsaved notebook changes and leave?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  // Oldest first: the worker claims in that order.
  const pending = runs.filter(r => r.status === "queued" || r.status === "running").reverse();
  const active = pending.at(-1);
  const worker = workers.find(w => w.id === selected);
  const [now, setNow] = useState<number>();
  const [missing, setMissing] = useState<string[]>([]);
  const entry = source.files[source.entry];
  const checks = useMemo(() => {
    try { return fileIds(parseNotebook(entry).inputs).map(id => "check=" + id).join("&"); }
    catch { return ""; } // Files shows the parse diagnostic.
  }, [entry]);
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

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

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
  const toolbar = useRef<HTMLDivElement>(null);
  const toolbarVisible = useVisible(toolbar);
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

  async function save() {
    if (!dirty) return saved;
    const next = await api<NotebookRevision>(path, "PUT", {
      entry: source.entry, files: source.files, title, revision: saved.revision,
    });
    // Preserve changes made while saving.
    setSaved({ ...next, files: source.files });
    setRemoteRevision(next.revision);
    if (!title.trim()) setTitle(current => current === title ? next.title : current);
    return next;
  }

  function cancel() {
    if (active) void action(async () => { await api("runs?id=" + active.id, "DELETE"); });
  }

  function run(target?: string) {
    if (!worker) {
      options.current?.showPopover();
      if (!workers.length) options.current!.querySelector<HTMLDetailsElement>(".nb-worker")!.open = true;
      options.current?.querySelector<HTMLElement>(workers.length ? "select" : ".nb-worker summary")?.focus();
      return;
    }
    void action(async () => {
      const snapshot = await save();
      const next = await api<Run>(path + "/run", "POST", { workerId: worker.id, revision: snapshot.revision, target });
      setRuns(current => [next, ...current]);
    });
  }

  return <>
    <header className="nb-head nb-tools" ref={toolbar}>
      <Wordmark />
      <Link className="nb-back" to="/notebooks" aria-label="Notebooks"><Icon shape={ArrowLeft} /><span>Notebooks</span></Link>
      <select className="nb-view" aria-label="Notebook view" value={view}
        onChange={e => setView(e.target.value as NotebookView)}>
        <option>Document</option>
        <option>Graph</option>
        <option>Files</option>
      </select>
      <div className="notebook-editor nb-edit"><div className="quick" ref={quick} /></div>
      {dirty ? <button type="button" disabled={busy} onClick={() => void action(async () => { await save(); })}>Save</button>
        : <span className="nb-saved" title={"Private · Revision " + saved.revision}><Icon shape={Check} /> Saved</span>}
      {active ? <RunPill run={active} worker={runner} online={runnerOnline} disabled={busy} onCancel={cancel} />
        : <button className="primary" disabled={busy} onClick={() => run()} aria-label="Run all">▶ <span>Run all</span></button>}
      <button type="button" className="nb-more" aria-label="Notebook options" title="Notebook options"
        popoverTarget="notebook-options"><Icon shape={Ellipsis} /></button>
    </header>
    <div className="nb-options" ref={options} id="notebook-options" popover="auto">
      <span className="muted">Private · Revision {saved.revision}</span>
      <div className="nb-tools">
        <select value={worker?.id ?? ""} aria-label="Active worker" onChange={e => setSelected(e.target.value)}>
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
        if (confirm("Replace the working files with this import? Save to create a new revision.")) {
          options.current?.hidePopover(); setView("Document");
          setSource(next); setTitle(label); resetDocument(v => v + 1);
        }
      }} />
    </div>
    <article className="nb-work">
      <input className="nb-title" value={title} onChange={e => setTitle(e.target.value)}
        aria-label="Notebook title" maxLength={200} placeholder="Untitled notebook" />
      {Number(remoteRevision) > Number(saved.revision) && <p className="nb-history">
        A newer revision is available. {dirty && "Loading it will discard your unsaved edits."}{" "}
        <button disabled={busy} onClick={() => {
          if (!dirty || confirm("Replace your unsaved changes with the saved revision?")) void action(async () => {
            const latest = await api<NotebookRevision>(path);
            setView("Document"); setSaved(latest); setSource(latest); resetDocument(v => v + 1); setTitle(latest.title); setError("");
          });
        }}>Load revision {remoteRevision}</button>
      </p>}
      {error && <p role="alert">{error}</p>}
      {active && !toolbarVisible && <RunPill floating run={active} worker={runner} online={runnerOnline}
        disabled={busy} onCancel={cancel} />}
      {finished && <div className="nb-toast" role="status" data-state={finished.status}>
        {finished.status === "completed"
          ? <><span aria-hidden="true">✓</span> Completed in {duration((finished.finishedAt ?? Date.now()) - finished.createdAt)}</>
          : <><span aria-hidden="true">!</span> Run failed</>}
      </div>}
      {active && <ActiveRun run={active} worker={runner} online={runnerOnline}
        ahead={pending.filter(r => r.workerId === active.workerId && r !== active).length} />}
      {runs[0]?.error && <p role="alert">Run failed · {runs[0].error}</p>}
      <Document key={documentVersion + view} view={view} quick={quick} openFiles={() => setView("Files")}
        source={source} onChange={setSource} onRun={run} running={busy || !!active} runningBlock={runningBlock}
        renderOutput={(block, statusOnly) => <Output missing={missing} statusOnly={statusOnly} source={source} block={block}
          frame={props.frame} runs={runs} active={active} />} />
    </article>
  </>;
}
