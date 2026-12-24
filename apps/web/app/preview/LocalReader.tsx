import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { ArrowUpRight, Play, Upload } from "lucide";
import type { LocalPreviewTable } from "@models/protocol";
import { Icon } from "../notebook/Icon";
import { ReadCode, ReadInput, Reader } from "../notebook/Reader";
import { ReaderWorkspace, ReaderProse, type ReadStep } from "../notebook/ReaderWorkspace";
import { duration } from "../notebook/RunStatus";
import { LivePreview, type PreviewResult } from "../notebook/Output";
import { ResultStatus } from "../notebook/ResultFooter";
import { ReadTable } from "./ReadTable";
import { PairingPrompt } from "./PairingPrompt";
import { PairingRequired, preview, run, type Output, type Preview, type Resource } from "./client";
import { PublishDialog, bytes } from "./PublishDialog";

const states = {
  current: "Current", running: "Running", stale: "Stale", failed: "Failed", blocked: "Blocked",
  cleared: "Cleared", uncomputed: "Not run",
} as const;

function usePreview(path?: string) {
  const [needsPairing, setNeedsPairing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const resume = () => setAttempt(previous => previous + 1);
  const [value, setValue] = useState<Preview>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer: number, since = "";
    async function poll() {
      let delay = document.hidden ? 5000 : 1200;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
        const result = await preview(path!, since, signal);
        if (controller.signal.aborted) return;
        if (result?.error) throw Error(result.error);
        if (result) { setValue(result); since = result.id; }
        setNeedsPairing(false);
        setError("");
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof PairingRequired) {
          setNeedsPairing(true);
          window.addEventListener("storage", stored, { signal: controller.signal });
          window.addEventListener("hashchange", resume, { signal: controller.signal });
          return;
        }
        setNeedsPairing(false);
        setError((e as Error).message);
        delay = 4000;
      }
      timer = window.setTimeout(poll, delay);
    }
    function stored(event: StorageEvent) {
      if (event.key === "models:preview:" + path && event.newValue) resume();
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, attempt]);
  return { value, error, needsPairing, resume };
}

function Artifact({ path, frame, report }: {
  path: string; frame: string | null; report?: (result: PreviewResult) => void;
}) {
  const { value, error } = usePreview(path);
  if (!frame) return <p role="alert">Configure the sandbox to preview this artifact.</p>;
  return <>
    {error && <p role="alert">{error}</p>}
    {!error && !value && <p role="status">Loading artifact…</p>}
    {(value?.stale || error && value) && <p className="muted">Showing the last successful data.</p>}
    {value?.source && <LivePreview frame={frame} code={value.source} published="" onPreview={report} localTable={value.table} />}
  </>;
}

function Result({ output, table, primary }: { output: Output; table?: LocalPreviewTable; primary: boolean }) {
  const sample = table ?? (output.sample && {
    rows: output.sample, columns: output.columns, total: output.rows ?? output.sample.length,
  });
  return <>
    <div className="row local-stats">
      <ResultStatus state={states[output.status]} />
      {output.status === "current" && "Current"}
      {output.cached && <span>Cached</span>}
      {output.durationMs != null && <span>{duration(output.durationMs)}</span>}
      {output.bytes != null && <span>{bytes(output.bytes)}</span>}
      {output.finishedAt && <time dateTime={output.finishedAt}>{new Date(output.finishedAt).toLocaleString()}</time>}
      {sample && output.status !== "current" && <strong>Last successful result</strong>}
    </div>
    {output.error && <pre role="alert">{output.error}</pre>}
    {sample && <ReadTable name={output.name} sample={sample} primary={primary} status={{ state: states[output.status] }} />}
  </>;
}

function TablePanel({ path, output }: { path: string; output?: Output }) {
  const { value, error } = usePreview(path);
  if (error) return <p role="alert">{error}</p>;
  // Keep the search field mounted as the full table replaces the inline sample.
  if (output) return <Result output={output} table={value?.table} primary />;
  if (value?.table) return <ReadTable name={path.split("/").at(-1)!} sample={value.table} primary />;
  return <p className="muted">{value ? "No rows available." : "Loading rows…"}</p>;
}

interface Props { account: ReactNode; project: string; block?: string; frame: string | null; accountId?: string; accountName?: string }

export function LocalReader({ project, block, frame, account, accountId, accountName }: Props) {
  const { value, error, needsPairing, resume } = usePreview(project);
  const summary = value?.summary;
  const current = summary?.resources.find(item => item.id === block?.split(".")[0]);
  const path = block ? project + "/" + block : project;
  const detail = usePreview(current?.mode === "table" ? path : undefined);
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  const [reviewPath, setReviewPath] = useState(query.has("review") ? path : "");
  const [pending, setPending] = useState("");
  const [verified, setVerified] = useState(false);
  const [failure, setFailure] = useState("");
  const busy = !!pending || summary?.run.status === "running";

  async function execute(target: string, verify = false) {
    if (!confirm("Run " + (verify ? "all blocks and repeat in a clean directory to verify results" : target === project ? "all blocks" : target.split("/").at(-1) + " and its inputs") +
      " on your computer? Only run code you trust. It can access your local files.")) return;
    setPending(target);
    setFailure("");
    setVerified(false);
    try { await run(target, verify); setVerified(verify); }
    catch (e) { setFailure((e as Error).message); }
    finally { setPending(""); }
  }

  if (needsPairing) return <PairingPrompt project={project} connected={resume} />;
  if (!summary) return <section className="release-body connecting">
    <h1>Local preview</h1>
    {error ? <p role="alert">{error} Retrying…</p> : <p role="status">Connecting to Models on this computer…</p>}
  </section>;
  const title = block || summary.title;
  function actions(target: string, allowRun: boolean, allowPublish: boolean, main = false) {
    return <div className="row local-actions">
      {allowRun && summary?.canRun && <button disabled={busy || !!error} onClick={() => execute(target)}>
        <Icon shape={Play} />{pending === target ? "Running…" : target === project ? "Run all" : "Run"}
      </button>}
      {target === project && summary?.canRun && <button disabled={busy || !!error}
        title="Run all and repeat in a clean directory to verify results" onClick={() => execute(target, true)}>Verify</button>}
      {allowPublish && summary?.canPublish && <button className={main ? "primary" : ""}
        disabled={busy || !!error} onClick={() => setReviewPath(target)}><Icon shape={Upload} />Publish</button>}
    </div>;
  }
  function cell(item: Resource) {
    const href = project + "/" + item.id;
    const multiple = item.outputs.length > 1;
    const view = item.mode === "preview";
    const selected = block?.includes(".") ? item.outputs.filter(o => o.name === block) : item.outputs;
    const results = <>
      {selected.map(output => <div key={output.name}>
        {multiple && !block?.includes(".") && <div className="row">
          <Link to={project + "/" + output.name}>{output.name}</Link>{actions(project + "/" + output.name, false, true)}
        </div>}
        <Result output={output} primary={!!block && selected.length === 1}
          table={block && output === selected[0] ? detail.value?.table : undefined} />
      </div>)}
      {block && !selected.length && detail.value?.table && <ReadTable name={item.id} sample={detail.value.table} primary />}
      {item.mode === "declaration" && !selected.length && <p className="muted">Declaration only</p>}
    </>;
    const dependencies = !!item.inputs.length && <div className="row local-deps">
      Uses {item.inputs.map(input => <Link key={input}
        to={project + "#block-" + input.split(".")[0]}>{input}</Link>)}
    </div>;
    const label = item.label === "Inline" ? undefined : item.label;
    if (block) return <>
      {view && <Artifact path={href} frame={frame} />}
      {label && !item.source && <code>{label}</code>}
      {dependencies}
      {results}
      {item.source && <Reader>
        <ReadCode name={item.id} language={item.kind} code={item.source} file={label} />
      </Reader>}
    </>;
    const toolbar = <>
      <Link to={href} aria-label={"Open " + item.id} title={"Open " + item.id}><Icon shape={ArrowUpRight} /></Link>
      {actions(href, !view, !multiple && item.mode !== "declaration")}
    </>;
    if (item.kind === "input") return <ReadInput key={item.id} name={item.id} reference={label} toolbar={toolbar}
      status={selected.find(o => o.status !== "current")?.status}>
      {results}
    </ReadInput>;
    const published = label && item.source === undefined && /^[a-zA-Z0-9]{12}@[a-f0-9]{64}$/.test(label) ? label : undefined;
    return <ReadCode key={item.id} name={item.id} language={item.kind} code={item.source}
      file={published ? undefined : label} published={published} toolbar={toolbar} options={dependencies}>
      {results}
    </ReadCode>;
  }

  const entries = new Map(summary.resources.map(item => [item.id, item]));
  const controls = actions(path, !block || !!current, !block || !!current && current.mode !== "declaration" &&
    (current.outputs.length <= 1 || block.includes(".")), true);
  const notices = <>
    {verified && <p role="status">The verification run matched the original results.</p>}
    {!summary.canRun && !summary.canPublish && <p className="muted">To run and publish here, start <code>models dev --allow-run --allow-publish</code>.</p>}
    {block && !current && <p role="alert">This block is no longer available.</p>}
    {error && <p role="alert">{error} Showing the last preview while reconnecting.</p>}
    {detail.error && <p role="alert">{detail.error}</p>}
    {(failure || summary.run.error) && <pre role="alert">{failure || summary.run.error}</pre>}
  </>;
  const dialog = reviewPath && summary.canPublish && <PublishDialog initialPath={reviewPath} project={project} resources={summary.resources}
    account={accountId} accountName={accountName} query={query} close={() => setReviewPath("")} />;
  const pageTitle = <title>{title + " · Local preview · Models"}</title>;
  if (block) return <section className={"release-body" + (current?.mode === "preview" ? " local-artifact" : " dataset-body")}>
    {pageTitle}
    <div className="row local-toolbar">
      <span className="badge">Local preview</span>
      <Link to={project}>{summary.title}</Link>
      {controls}
    </div>
    <h1>{title}</h1>
    {notices}
    {current && cell(current)}
    {dialog}
  </section>;

  const steps: ReadStep[] = summary.resources.filter(item => item.kind !== "input").map(item => ({
    id: item.id, language: item.kind, inputs: item.inputs, outputs: item.outputs.map(output => output.name),
    file: item.source !== undefined && item.label !== "Inline" ? item.label : undefined,
    preview: item.mode === "preview" ? report => <Artifact path={project + "/" + item.id} frame={frame} report={report} /> : undefined,
  }));
  const files = Object.fromEntries(steps.flatMap(step => step.file ? [[step.file, entries.get(step.id)!.source!]] : []));
  return <>
    {pageTitle}
    <ReaderWorkspace local title={title} id={project.slice(-12)} source={{ entry: "", files }} steps={steps}
      tools={<>{account}<div className="local-toolbar">{controls}</div></>}
      heading={<div className="reader-info"><span className="badge">Local preview</span>
        <span className="muted">{summary.resources.length} blocks</span>
        {notices}</div>}
      table={name => <TablePanel key={name} path={project + "/" + name}
        output={entries.get(name.split(".")[0])?.outputs.find(output => output.name === name)} />}>
      {summary.blocks.map((b, i) => {
        if ("markdown" in b) return <ReaderProse key={i} content={b.markdown} pageTitle={i === 0 ? summary.title : undefined} />;
        const item = entries.get(b.id);
        return item && cell(item);
      })}
    </ReaderWorkspace>
    {dialog}
  </>;
}
