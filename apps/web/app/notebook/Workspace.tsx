import { StarButton, useRecordView } from "../Activity";
import { PublicationProvider, Publications } from "./Promote";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { executionOrder } from "@models/notebook";
import type { NotebookFiles, NotebookRevision, Run, StateIcon, WorkerInfo } from "@models/protocol";
import { api } from "./client";
import { ClearCell, StorageMeter, type Review } from "./Storage";
import { useDraft } from "./draft";
import { GithubStatus } from "./GithubStatus";
import { readDocument } from "./document-edit";
import { inputRefs, isArtifact, localRunMessage, type InputDetails } from "./plan";
import { InputLookup } from "./Inputs";
import { RotateCcw } from "lucide";
import { Icon } from "./Icon";
import { useViewer } from "./Tabs";
import { NotebookLocation } from "./NotebookLocation";
import { EditorWorkspace } from "./EditorWorkspace";
import { Output } from "./Output";
import { EditNotebookAvatar } from "./NotebookAvatar";
import { RepositoryImport } from "./RepositoryImport";
import { Access } from "./Access";
import { useRunSocket } from "./events";
import { failedStep, RunTimes, useFinished } from "./RunStatus";

interface Props {
  accountId: string;
  focus?: string | null;
  starred?: boolean;
  source: NotebookRevision;
  icon: StateIcon;
  host: string;
  workers: WorkerInfo[];
  runs: Run[];
  frame: string | null;
}

export function Workspace(props: Props) {
  useRecordView(props.source.id);
  const [source, setSource] = useState<NotebookFiles>(props.source);
  const [documentVersion, resetDocument] = useState(0);
  const [title, setTitle] = useState(props.source.title);
  const workerVersion = useRef(0);
  const [workers, setWorkers] = useState(props.workers);
  const [selected, setSelected] = useState(() =>
    // Old registrations linger, so start with the worker that was running last.
    [...workers].sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0))[0]?.id ?? "");
  const [runHistory, setRunHistory] = useState(props.runs);
  const viewer = useViewer();
  const [resultsVersion, setResultsVersion] = useState(0);
  // Only the view is reset. Polling can still return every historical run.
  const resetKey = "models.notebook.cleared." + props.source.id;
  const [clearedThrough, setClearedThrough] = useState<number>();
  useEffect(() => {
    try { setClearedThrough(Number(localStorage.getItem(resetKey)) || 0); }
    catch { setClearedThrough(0); }
  }, [resetKey]);
  const runs = useMemo(() => clearedThrough === undefined ? []
    : runHistory.filter(run => run.createdAt > clearedThrough), [runHistory, clearedThrough]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const options = useRef<HTMLDivElement>(null);
  const [remoteRevision, setRemoteRevision] = useState(props.source.revision);
  const draft = useDraft(props.source, source, title, remoteRevision);
  const { saved, dirty, conflict, save } = draft;
  const path = "notebooks/" + saved.id;
  useEffect(() => {
    // A rejected save may mean another session saved first.
    if (draft.error) api<string>(path + "?head").then(setRemoteRevision, () => {});
  }, [draft.error, path]);
  // Oldest first: the worker claims in that order.
  const pending = runHistory.filter(r => r.status === "queued" || r.status === "running").reverse();
  const active = pending.at(-1);
  const worker = workers.find(w => w.id === selected);
  const [now, setNow] = useState<number>();
  const [inputs, setInputs] = useState<InputDetails>({ status: {}, labels: {} });
  const parsed = useMemo(() => readDocument(source), [source]);
  const { doc } = parsed;
  const checks = doc ? inputRefs(doc.inputs).map(ref => "input=" + encodeURIComponent(ref)).join("&") : "";
  useEffect(() => {
    if (!checks) { setInputs({ status: {}, labels: {} }); return; }
    let current = true;
    async function check() {
      try {
        const details = await api<InputDetails>("notebooks?" + checks + "&labels");
        if (current) setInputs(details);
      } catch (e) { if (current) setError((e as Error).message); }
    }
    void check();
    const timer = window.setInterval(check, 30000);
    return () => { current = false; clearInterval(timer); };
  }, [checks]);

  // Events and polls overlap, so a slow response must not undo a newer one.
  const requested = useRef(0);
  const applied = useRef(0);
  const loadRuns = useCallback(async () => {
    const request = ++requested.current;
    const list = await api<Run[]>("runs?notebookId=" + saved.id);
    if (request < applied.current) return;
    applied.current = request;
    setRunHistory(list);
  }, [saved.id]);
  const refreshRuns = useCallback(() => { loadRuns().catch((e: Error) => setError(e.message)); }, [loadRuns]);
  const socket = useRunSocket(saved.id, refreshRuns);
  // A polling-only worker never holds a socket, so a recent poll also counts as online.
  const isOnline = (w: WorkerInfo) => !!socket.online?.includes(w.id)
    || (!!now && !!w.lastSeen && now - w.lastSeen < 45000);
  const known = !!socket.online || !!now;
  const online = worker && known ? isOnline(worker) : undefined;
  const runner = active && workers.find(w => w.id === active.workerId);
  const runnerOnline = runner && known ? isOnline(runner) : undefined;
  const finished = useFinished(runs, active);
  // Hold a failure until another run settles, so starting one doesn't move the page.
  const settled = runs.find(r => r.status === "completed" || r.status === "failed");
  const failure = settled?.status === "failed" ? settled : undefined;
  const shown = active ?? finished;
  const runningBlock = active?.status === "running" && active.progress?.phase === "step" ? active.progress.step : undefined;

  useEffect(() => {
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const version = workerVersion.current;
        const [devices, head] = await Promise.all([
          api<WorkerInfo[]>("workers"), api<string>(path + "?head"), loadRuns(),
        ]);
        if (!stopped) {
          setRemoteRevision(head);
          // An older poll can finish after registering or revoking a worker.
          if (version === workerVersion.current) setWorkers(devices);
          setNow(Date.now());
        }
      } catch (e) { if (!stopped) setError((e as Error).message); }
      // With a live socket, changes arrive as events; this only catches stragglers.
      if (!stopped) timer = window.setTimeout(refresh, socket.live ? 15000 : active ? 1400 : 10000);
    }
    if (!busy) void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [active?.id, busy, loadRuns, path, socket.live]);

  async function action(task: () => Promise<void>) {
    setBusy(true); setError("");
    try { await task(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function resetResults() {
    const latest = runHistory.reduce((time, run) => Math.max(time, run.createdAt), clearedThrough ?? 0);
    setClearedThrough(latest);
    try { localStorage.setItem(resetKey, String(latest)); } catch { /* Storage is optional. */ }
    setError("");
    setResultsVersion(v => v + 1);
    viewer.clearResults();
  }

  function cancel() {
    if (active) void action(async () => { await api("runs?id=" + active.id, "DELETE"); });
  }

  async function clear(target: string, review?: string) {
    if (review) setBusy(true);
    try {
      const { revision } = await save(!review);
      const preview = await api<Review | undefined>(path + "/run", "POST", { action: "clear", revision, target, review });
      if (review) await loadRuns();
      return preview;
    } finally { if (review) setBusy(false); }
  }

  const order = doc ? executionOrder(doc) : [];
  const standalone = doc && !Object.keys(doc.inputs).length && order.every(isArtifact) && order.at(-1);
  const runLabel = !order.length ? null : standalone ? "Show artifact"
    : doc?.run === "local" ? "How to run locally" : worker ? "Run all" : "Connect compute";

  function run(target?: string, keepAll = false) {
    if (!target && standalone) {
      options.current?.hidePopover();
      viewer.inspect(standalone.id);
      return;
    }
    if (doc?.run === "local") {
      options.current?.hidePopover();
      setError(localRunMessage);
      return;
    }
    if (!worker) {
      if (!options.current?.matches(":popover-open")) options.current?.showPopover();
      if (!workers.length) options.current!.querySelector<HTMLDetailsElement>(".nb-worker")!.open = true;
      options.current?.querySelector<HTMLElement>(workers.length ? ".nb-worker-selector" : ".nb-worker summary")?.focus();
      return;
    }
    options.current?.hidePopover();
    void action(async () => {
      const snapshot = await save();
      const next = await api<Run>(path + "/run", "POST", { workerId: worker.id, revision: snapshot.revision, target, keepAll });
      viewer.pendingResult.current = { id: next.id, target };
      applied.current = ++requested.current;
      setRunHistory(current => [next, ...current.filter(r => r.id !== next.id)]);
    });
  }

  const notices = <>
    {conflict && <p className="nb-history">
      A newer revision is available. {dirty && "Autosave is paused. Loading it will discard your unsaved edits."}{" "}
      <button disabled={busy} onClick={() => {
        if (!dirty || confirm("Replace your unsaved changes with the saved revision?")) void action(async () => {
          const latest = await api<NotebookRevision>(path);
          draft.load(latest); setSource(latest); viewer.clear(); resetDocument(v => v + 1); setTitle(latest.title); setError("");
        });
      }}>Load revision {remoteRevision}</button>
    </p>}
    {error && <p role="alert">{error}</p>}
    {/* A cell shows its own error. This is for runs that stopped before reaching one. */}
    {failure && !doc?.blocks.some(b => b.language !== "markdown" && b.id === failedStep(failure)) &&
      <p role="alert">Run failed · {failure.error}</p>}
  </>;
  const running = busy || !!active;
  return <InputLookup value={inputs}><PublicationProvider save={save} runs={runs}>
    <EditorWorkspace key={documentVersion} focus={props.focus} parsed={parsed} viewer={viewer} resultsVersion={resultsVersion}
      draft={draft} source={source} onChange={setSource} title={title} setTitle={setTitle} options={options} notices={notices}
      avatar={<EditNotebookAvatar id={saved.id} icon={props.icon} />}
      identity={<><NotebookLocation account={props.accountId} notebookId={saved.id} />
        <StarButton id={saved.id} title={title} saved={!!props.starred} /><GithubStatus source={source} /></>}
      publishing={<><StorageMeter runs={runHistory} /><Publications /></>}
      tools={<button type="button" disabled={busy || !!active} aria-label="Reset notebook results"
        title="Clear results and errors. Keep code, text and run history." onClick={resetResults}>
        <Icon shape={RotateCcw} />
      </button>}
      renderClear={id => doc && <ClearCell id={id} doc={doc} disabled={running || conflict}
        submit={review => clear(id, review)} />}
      runningBlock={runningBlock} running={running} onRun={run} runLabel={runLabel} runs={runs}
      activity={shown && { run: shown, worker: runner, online: runnerOnline, disabled: busy,
        onCancel: active ? cancel : undefined, ahead: pending.filter(r => r.workerId === shown.workerId && r !== shown).length }}
      renderOutput={output => <Output {...output} missing={inputs.status} frame={props.frame}
        runs={runs} active={active} onRun={run} running={running} />}>
      <div className="nb-tools">
        <select className="nb-worker-selector" value={worker?.id ?? ""} aria-label="Active worker" onChange={e => setSelected(e.target.value)}>
          <option value="">Select a worker</option>
          {workers.map(w => <option value={w.id} key={w.id}>{w.name}</option>)}
        </select>
        {worker && online !== undefined && <span className="muted" data-online={online}>{online ? "Online" : "Offline"}</span>}
      </div>
      <StorageMeter runs={runHistory} />
      {runLabel === "Run all" && doc?.blocks.some(block => block.language === "clear") &&
        <button type="button" disabled={busy || !!active} onClick={() => run(undefined, true)}>
          Run all and keep intermediates once
        </button>}
      <details className="nb-history">
        <summary>Run history · {runHistory.length}</summary>
        {!runHistory.length && <p>No runs yet.</p>}
        {runHistory.map(run => <div className="row" key={run.id}>
          <b>{run.status}</b> · Revision {run.revision} · {new Date(run.createdAt).toISOString()}
          {run.finishedAt && <> · <RunTimes run={run} /></>}
          {Object.entries(run.inputs ?? {}).map(([alias, ref]) => <code key={alias}>{alias} = {ref}</code>)}
          {!!run.cleared?.length && <span className="muted">Cleared · {run.cleared.join(", ")}</span>}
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
          setSource(next); setTitle(label); viewer.clear(); resetDocument(v => v + 1);
        });
      }} />
      <span className="muted">Private · Revision {saved.revision}</span>
    </EditorWorkspace>
  </PublicationProvider></InputLookup>;
}
