import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import type { ExecutableBlock, LocalPreviewTable, NotebookFiles, Run } from "@models/protocol";
import { createPortal } from "react-dom";
import type { ViewerToolbar } from "./NotebookPanels";
import { PlayButton } from "./PlayButton";
import { ResultFooter, ResultStatus, type ResultStatusProps } from "./ResultFooter";
import { ResultTable } from "./ResultTable";
import type { CompileResult } from "@models/compile";
import { type InputStatus, blockCode, freshness, isArtifact, resultNames, resultRun } from "./plan";
import { api } from "./client";
import LocalPreview from "../editor/LocalPreview";
import { PromoteArtifact } from "./Promote";
import { duration, failedStep, useClock, type RunActivity } from "./RunStatus";

export interface PreviewResult { source: string; state: "Current" | "Failed" }
interface PreviewProps {
  preview?: PreviewResult;
  onPreview?: (result: PreviewResult) => void;
}

// Live artifacts only mount inside the viewer.
export function LivePreview({ frame, code, published, debounce = 250, id, name, onPreview, release, localTable }: PreviewProps & {
  frame: string; code: string; published: string; debounce?: number; id?: string; name?: string;
  localTable?: LocalPreviewTable;
  release?: { publication: string; version: number; table?: string };
}) {
  const [error, setError] = useState("");
  const source = published || code;
  const report = useEffectEvent((state: PreviewResult["state"]) => onPreview?.({ source, state }));
  const [compiled, setCompiled] = useState<{ source: string; result: CompileResult }>();
  const binding = useMemo(() => localTable ? { localTable } : id && name ? { id, output: name } : undefined,
    [id, name, localTable]);
  useEffect(() => {
    let active = true;
    async function load() {
      let result: CompileResult;
      if (published) {
        const match = /^([a-zA-Z0-9]{12})@([a-f0-9]{64})$/.exec(published);
        if (!match) throw Error("Use the public artifact ID followed by @ and its published revision hash.");
        result = await api<CompileResult>("artifacts/" + match[1] + "/preview/" + match[2]);
      } else {
        const { compile } = await import("@models/compile");
        result = await compile({ "model.tsx": code }, { entry: "model.tsx" });
      }
      if (!result.ok) throw Error(result.diagnostics[0].message);
      if (active) { setCompiled({ source, result }); setError(""); }
    }
    const timer = setTimeout(() => load().catch(e => {
      if (!active) return;
      setError(e.message);
      report("Failed");
    }), debounce);
    return () => { active = false; clearTimeout(timer); };
  }, [code, published, debounce]);
  const preview = compiled && <div className="nb-frame">
    <LocalPreview src={frame} result={compiled.result} signedIn={false} runInput={release ?? binding}
      onStatus={state => {
        // A previous preview can still be live while its replacement compiles.
        if (compiled.source !== source || error) return;
        if (state === "Live") report("Current");
        if (state === "Error") report("Failed");
      }} />
  </div>;
  return <>
    {error && <p role="alert">{error}</p>}
    {preview}
  </>;
}

function Artifact({ frame, source, block, id, name, display, menu, inspect, toolbar, details, status, activity, preview, onPreview }: PreviewProps & {
  frame: string | null; source: NotebookFiles; block: ExecutableBlock; id?: string; name?: string;
  display: "inline" | "panel"; menu?: HTMLElement; inspect?: (key: string) => void;
  toolbar?: ViewerToolbar; details?: ReactNode; status: ResultStatusProps; activity?: RunActivity;
}) {
  const published = block.source.type === "published" ? block.source.reference : "";
  const code = published ? "" : blockCode(source, block);
  const save = code && <PromoteArtifact title={block.id} />;

  if (display === "inline") {
    let indicator = status;
    if (!frame) indicator = { state: "Blocked", detail: "Configure the sandbox to preview." };
    else if (!preview) indicator = { state: "Loading" };
    else if (preview.source !== (published || code)) indicator = { state: "Stale", detail: "Artifact code changed" };
    else if (preview.state === "Failed") indicator = { state: "Failed" };
    return <>
      <ResultFooter name={block.id} status={indicator} activity={activity} input={name} open={() => inspect?.(block.id)} />
      {menu && save && createPortal(save, menu)}
    </>;
  }

  return <ArtifactView toolbar={toolbar} details={details} save={save}
    data={name && id && <ResultTable id={id} name={name} multiple={false} />}>
    {frame ? <LivePreview frame={frame} code={code} published={published} id={id} name={name} onPreview={onPreview} />
      : <p className="muted">Configure the sandbox to preview.</p>}
  </ArtifactView>;
}

export function ArtifactView({ toolbar, data, details, save, children }: {
  toolbar?: ViewerToolbar; data?: ReactNode; details?: ReactNode; save?: ReactNode; children: ReactNode;
}) {
  const [showData, setShowData] = useState(false);
  return <>
    {showData && data}
    <div className="nb-artifact-view" hidden={!!data && showData}>{children}</div>
    {toolbar && (save || details || data) && createPortal(
      <div className="nb-footer" hidden={toolbar.hidden}>
        {data && <div className="nb-switch" role="group" aria-label="Artifact view">
          <button type="button" aria-pressed={!showData} onClick={() => setShowData(false)}>Results</button>
          <button type="button" aria-pressed={showData} onClick={() => setShowData(true)}>Data</button>
        </div>}
        {details}{save}
      </div>, toolbar.target)}
  </>;
}

function useFreshness(source: NotebookFiles, run: Run | undefined, target: string, missing: InputStatus) {
  const [base, setBase] = useState<NotebookFiles>();
  const notebook = run?.notebookId, version = run?.revision;
  useEffect(() => {
    let current = true;
    if (notebook && version) {
      api<NotebookFiles>("notebooks/" + notebook + "?revision=" + version)
        .then(value => { if (current) setBase(value); })
        .catch(() => { if (current) setBase(undefined); });
    }
    return () => { current = false; };
  }, [notebook, version]);
  return useMemo(() => freshness(source, run, base, target, missing), [source, run, target, base, missing]);
}

/** The exception itself, with the worker's traceback one click away. */
function RunError({ text, step }: { text: string; step: string }) {
  const last = text.trim().split("\n").at(-1)!;
  const prefix = "ValueError: " + step + ": ";
  return <div className="nb-error" role="alert">
    {last.startsWith(prefix) ? last.slice(prefix.length) : last}
    {text.trim() !== last && <details><summary>Traceback</summary><pre>{text}</pre></details>}
  </div>;
}

interface Results {
  frame: string | null;
  runs: Run[];
  active?: Run;
  missing: InputStatus;
  onRun: (target: string) => void;
  running: boolean;
}

export type OutputProps = PreviewProps & {
  source: NotebookFiles; block: ExecutableBlock;
  display: "inline" | "panel" | "graph";
  menu?: HTMLElement;
  playSlot?: HTMLElement;
  activity?: RunActivity;
  inspect?: (key: string) => void;
  selection?: string;
  shown?: boolean;
  toolbar?: ViewerToolbar;
};

export function Output({ source, block, frame, runs, active, missing, onRun, running, display, menu, playSlot, activity, inspect, selection, toolbar, shown, preview, onPreview }: Results & OutputProps) {
  const visual = isArtifact(block);
  const names = resultNames(block);
  const run = resultRun(runs, block);
  const settled = runs.find(r => r === run || failedStep(r) === block.id);
  const failure = settled !== run ? settled?.error : undefined;
  const status = useFreshness(source, run, block.id, missing);
  const progress = active?.status === "running" && active.progress?.phase === "step"
    && active.progress.step === block.id ? active.progress : undefined;
  const now = useClock(!!progress && display !== "inline");
  const took = run?.progress?.steps?.[block.id];
  const tables = selection && selection !== block.id ? names.filter(name => name === selection) : names;
  const cleared = visual ? [] : tables.filter(name => !run?.outputs.includes(name)
    && runs.some(r => r.cleared?.includes(name)));
  if (!visual && !tables.length) return <p className="muted">This output is no longer declared.</p>;
  if (visual && names.length > 1) return <p role="alert">Bind one result table to this preview.</p>;
  const inline = display === "inline";
  const needsRun = !run && names.length > 0;
  const firstShow = visual && inline && !shown;
  const state = progress ? "Running" : failure ? "Failed" : status.error ? "Blocked"
    : !run && cleared.length ? "Cleared"
    : firstShow || needsRun ? (visual ? "Not shown" : "Not run")
    : status.label === "Stale" ? "Stale" : "Current";
  const indicator: ResultStatusProps = { state, detail: state === "Stale"
    ? "The code or inputs changed since revision " + run?.revision : status.error };
  const details = progress ? <div className="nb-status" data-state="Running">
    Running · {duration(now - (progress.at ?? now))}
  </div> : names.length > 0 && <div className="nb-status" data-state={status.label}>
    {status.label}{run && " · Revision " + run.revision}{took != null && " · ran in " + duration(took)}
    {status.error && " · " + status.error}
  </div>;
  if (display === "graph") return details;
  const inToolbar = visual && !inline && run && !status.error;
  const action = visual ? "Show" : "Run";
  const shortcut = inline && block.source.type !== "published" ? " (⌘/Ctrl + Enter)" : "";
  const play = <PlayButton action={action} name={block.id + (inline ? "" : " from preview")}
    disabled={(!visual || needsRun) && (running || !!status.error)}
    title={status.error || (visual && needsRun ? "Run inputs for " + block.id : action + shortcut)}
    onClick={() => visual && inline ? inspect?.(block.id) : onRun(block.id)} />;
  return <>
    {inline && playSlot && createPortal(play, playSlot)}
    {!inline && !inToolbar && details}
    {inline && status.error && <p role="alert">{status.error}</p>}
    {failure && <RunError text={failure} step={block.id} />}
    {(needsRun || firstShow) && (inline
      ? <ResultFooter name={block.id} status={indicator} activity={activity} />
      : <div className="nb-footer">{play}<ResultStatus {...indicator} /></div>)}
    {visual && !needsRun && !firstShow && <Artifact frame={frame} source={source} block={block} display={display}
      toolbar={toolbar} details={inToolbar && details} status={indicator} activity={activity} preview={preview} onPreview={onPreview}
      menu={menu} inspect={inspect} id={run?.id} name={names[0]} />}
    {cleared.map(name => {
      const schema = runs.find(r => r.cleared?.includes(name))?.progress?.schemas?.[name];
      return schema ? <details className="nd-schema" key={name}>
        <summary>{name} · {schema.rows.toLocaleString("en-US")} {schema.rows === 1 ? "row" : "rows"}
          {" · "}{schema.columns.length} {schema.columns.length === 1 ? "column" : "columns"}</summary>
        <code>{schema.columns.join(", ")}</code>
      </details> : (run || !inline) && <p key={name} className="muted">Cleared · {name}. Run this cell to restore its result.</p>;
    })}
    {!visual && run && tables.filter(name => run.outputs.includes(name)).map(name =>
      <ResultTable key={name} id={run.id} name={name} menu={menu} status={indicator}
        activity={name === tables[0] ? activity : undefined}
        took={name === tables[0] ? took : undefined} multiple={tables.length > 1} inspect={inspect} />)}
  </>;
}
