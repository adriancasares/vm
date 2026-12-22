import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ExecutableBlock, NotebookFiles, Run } from "@models/protocol";
import { createPortal } from "react-dom";
import { PanelBottomClose, PanelBottomOpen, Play } from "lucide";
import { Icon } from "./Icon";
import { ResultFooter } from "./ResultFooter";
import { ResultTable } from "./ResultTable";
import type { CompileResult } from "@models/compile";
import { blockCode, computation, fileIds } from "./plan";
import { api } from "./client";
import LocalPreview from "../editor/LocalPreview";
import { PromoteArtifact } from "./Promote";
import { duration, failedStep, Spinner, useClock } from "./RunStatus";

// Mount only after the reader opens the side panel or opts into this cell.
function LivePreview({ frame, code, published, id, name }: {
  frame: string; code: string; published: string; id?: string; name?: string;
}) {
  const [error, setError] = useState("");
  const [compiled, setCompiled] = useState<CompileResult>();
  const binding = useMemo(() => id && name ? { id, output: name } : undefined, [id, name]);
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
      if (active) { setCompiled(result); setError(""); }
    }
    const timer = setTimeout(() => load().catch(e => { if (active) setError(e.message); }), 250);
    return () => { active = false; clearTimeout(timer); };
  }, [code, published]);
  const preview = compiled && <div className="nb-frame">
    <LocalPreview src={frame} result={compiled} signedIn={false} runInput={binding} />
  </div>;
  return <>
    {error && <p role="alert">{error}</p>}
    {preview}
  </>;
}

type Toolbar = { target: HTMLElement; hidden: boolean };

function Artifact({ frame, source, block, id, name, display, menu, inspect, toolbar, details }: {
  frame: string | null; source: NotebookFiles; block: ExecutableBlock; id?: string; name?: string;
  display: "inline" | "panel"; menu?: HTMLElement; inspect?: (key: string) => void;
  toolbar?: Toolbar; details?: ReactNode;
}) {
  const [showInline, setShowInline] = useState(false);
  const [showData, setShowData] = useState(false);
  const published = block.source.type === "published" ? block.source.reference : "";
  const code = published ? "" : blockCode(source, block);
  const ready = !name || !!id;
  const save = ready && code && <PromoteArtifact source={code} title={block.id}
    input={id && name ? { runId: id, name } : undefined} />;

  const inline = display === "inline";
  const data = !inline && !!name && !!id;
  return <>
    {data && showData && <ResultTable id={id} name={name} multiple={false} />}
    <div className="nb-artifact-view" hidden={data && showData}>
      {(!inline || showInline) && (!frame ? <p className="muted">Configure the sandbox to preview.</p>
        : ready ? <LivePreview frame={frame} code={code} published={published} id={id} name={name} />
        : null)}
    </div>
    {inline && <ResultFooter name={block.id} open={() => inspect?.(block.id)} />}
    {menu ? createPortal(<>
      {frame && <button type="button" onClick={() => {
        menu.closest<HTMLElement>("[popover]")?.hidePopover();
        setShowInline(!showInline);
      }}>
        <Icon shape={showInline ? PanelBottomClose : PanelBottomOpen} />
        {showInline ? "Hide inline preview" : "Show inline preview"}
      </button>}
      {save}
    </>, menu) : toolbar && (save || details || data) && createPortal(
      <div className="nb-footer" hidden={toolbar.hidden}>
        {data && <div className="nb-switch" role="group" aria-label="Artifact view">
          <button type="button" aria-pressed={!showData} onClick={() => setShowData(false)}>Results</button>
          <button type="button" aria-pressed={showData} onClick={() => setShowData(true)}>Data</button>
        </div>}
        {details}{save}
      </div>, toolbar.target)}
  </>;
}

// Compare only this block's transitive computation with its last successful snapshot.
// Changing prose, presentation order or an unrelated file doesn't invalidate a table.
function useFreshness(source: NotebookFiles, run: Run | undefined, target: string, missing: string[]) {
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
  return useMemo(() => {
    let now;
    try { now = computation(source, target); }
    catch (e) { return { label: "Blocked", error: (e as Error).message }; }
    const unavailable = fileIds(now.inputs).filter(id => missing.includes(id));
    if (unavailable.length) return { label: "Blocked", error: "Unavailable public file " + unavailable.join(", ") };
    if (!run) return { label: "Uncomputed" };
    try {
      const sameVersions = Object.entries(now.inputs).every(([alias, ref]) => run.inputs?.[alias] === ref);
      if (base && sameVersions && JSON.stringify(computation(base, target)) === JSON.stringify(now)) {
        return { label: "Current" };
      }
    } catch { /* A new block can reuse the name of an older output. */ }
    return { label: "Stale" };
  }, [source, run, target, base, missing]);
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

export interface Results {
  frame: string | null;
  runs: Run[];
  active?: Run;
  missing: string[];
  onRun: (target: string) => void;
  running: boolean;
}

export function Output({ source, block, frame, runs, active, missing, onRun, running, display, menu, slot, inspect, selection, toolbar }: Results & {
  source: NotebookFiles; block: ExecutableBlock;
  display: "inline" | "panel" | "graph";
  menu?: HTMLElement;
  /** Beside an inline cell's controls. Status goes here so it never resizes the cell. */
  slot?: HTMLElement;
  inspect?: (key: string) => void;
  selection?: string;
  toolbar?: Toolbar;
}) {
  const visual = block.language === "tsx" || block.language === "artifact";
  const names = visual ? Object.values(block.inputs)
    : block.outputs.length ? block.outputs.map(o => block.id + "." + o) : [block.id];
  const run = names.length ? runs.find(r => r.status === "completed" && names.every(n => r.outputs.includes(n))) : undefined;
  const settled = runs.find(r => r === run || failedStep(r) === block.id);
  const failure = settled !== run ? settled?.error : undefined;
  const status = useFreshness(source, run, block.id, missing);
  const progress = active?.status === "running" && active.progress?.phase === "step"
    && active.progress.step === block.id ? active.progress : undefined;
  const now = useClock(!!progress);
  const took = run?.progress?.steps?.[block.id];
  const tables = selection && selection !== block.id ? names.filter(name => name === selection) : names;
  if (!visual && !tables.length) return <p className="muted">This output is no longer declared.</p>;
  if (visual && names.length > 1) return <p role="alert">Bind one result table to this preview.</p>;
  const inline = display === "inline";
  const brief = progress ? "Running" : failure ? "Failed" : status.label === "Stale" ? "Stale" : undefined;
  const details = progress && !inline ? <div className="nb-status" data-state="Running">
    Running · {duration(now - (progress.at ?? now))}
  </div> : (!inline || status.label === "Blocked") && names.length > 0 && <div className="nb-status" data-state={status.label}>
    {status.label}{run && " · Revision " + run.revision}{took != null && " · ran in " + duration(took)}
    {status.error && " · " + status.error}
  </div>;
  const inToolbar = visual && display === "panel" && run && !status.error;
  return <>
    {inline && slot && brief && createPortal(<span className="nb-status" data-state={brief}
      title={brief === "Stale" ? "The code or inputs changed since revision " + run?.revision : undefined}>
      {brief}{progress && <span className="nb-time">{duration(now - (progress.at ?? now))}</span>}
    </span>, slot)}
    {!inToolbar && details}
    {display !== "graph" && failure && <RunError text={failure} step={block.id} />}
    {display !== "graph" && !run && names.length > 0 &&
      <div className="nd-empty">
        <button type="button" className="nd-run" disabled={running || !!status.error}
          title={status.error || (visual ? "Run inputs for " + block.id : undefined)}
          aria-label={"Run " + block.id + (inline ? "" : " from preview")}
          onClick={() => onRun(block.id)}>
          {progress ? <Spinner /> : <Icon shape={Play} />}
          {progress ? "Running…" : visual ? "Run inputs" : "Run"}
        </button>
      </div>}
    {display !== "graph" && visual && <Artifact frame={frame} source={source} block={block} display={display}
      toolbar={toolbar} details={inToolbar && details}
      menu={menu} inspect={inspect} id={run?.id} name={names[0]} />}
    {display !== "graph" && !visual && run && tables.map(name =>
      <ResultTable key={name} id={run.id} name={name} menu={menu}
        took={name === tables[0] ? took : undefined} multiple={tables.length > 1} inspect={inspect} />)}
  </>;
}
