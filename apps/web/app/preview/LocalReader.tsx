import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { ArrowUpRight, Play, Upload } from "lucide";
import type { NotebookRevision } from "@models/protocol";
import { localNotebookPath } from "../lib/urls";
import { Icon } from "../notebook/Icon";
import { ReadCode, ReadInput, Reader } from "../notebook/Reader";
import { ReaderWorkspace, ReaderProse, type ReadStep } from "../notebook/ReaderWorkspace";
import { LivePreview, type PreviewResult } from "../notebook/Output";
import { usePublishedPages } from "../pageLinks";
import { LocalBar } from "./LocalBar";
import { LocalEditor } from "./LocalEditor";
import { Result, TablePanel, tableSource } from "./LocalResults";
import { usePreview } from "./usePreview";
import { ReadTable } from "./ReadTable";
import { PairingPrompt } from "./PairingPrompt";
import { run, type Resource } from "./client";
import { PublishDialog } from "./PublishDialog";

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

interface Props { account: ReactNode; project: string; block?: string; frame: string | null; accountId?: string; accountName?: string }

export function LocalReader({ project, block, frame, account, accountId, accountName }: Props) {
  const { value, error, needsPairing, resume, saved } = usePreview(project);
  // Losing the edit lease must never unmount a draft in progress.
  const [previous, setPrevious] = useState<NotebookRevision>();
  useEffect(() => { if (value?.editable) setPrevious(value.editable); }, [value?.editable]);
  const disk = value?.editable ?? previous;
  const summary = value?.summary;
  const current = summary?.resources.find(item => item.id === block?.split(".")[0]);
  const path = block ? project + "/" + block : project;
  const detail = usePreview(!disk && current?.mode === "table" ? path : undefined);
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  const [reviewPath, setReviewPath] = useState(query.has("review") ? path : "");
  const [pending, setPending] = useState("");
  const [verified, setVerified] = useState(false);
  useEffect(() => setVerified(false), [disk?.revision]);
  const [failure, setFailure] = useState("");
  const busy = !!pending || summary?.run.status === "running";

  const pages = usePublishedPages(project, summary && !needsPairing ? accountId : undefined, !!summary?.canPublish, !!reviewPath);

  async function execute(target: string, verify = false, save?: () => Promise<NotebookRevision>) {
    if (!confirm("Run " + (verify ? "all blocks and repeat in a clean directory to verify results" : target === project ? "all blocks" : target.split("/").at(-1) + " and its inputs") +
      " on your computer? Only run code you trust. It can access your local files.")) return false;
    setPending(target);
    setFailure("");
    setVerified(false);
    try { await save?.(); await run(target, verify); setVerified(verify); resume(); return true; }
    catch (e) { setFailure((e as Error).message); return false; }
    finally { setPending(""); }
  }

  if (needsPairing && !disk) return <PairingPrompt project={project} connected={resume} />;
  if (!summary) return <section className="release-body connecting">
    <h1>Local notebook</h1>
    {error ? <p role="alert">{error} Retrying…</p> : <p role="status">Connecting to Models on this computer…</p>}
  </section>;
  const title = block || summary.title;
  function actions(target: string, allowRun: boolean, allowPublish: boolean) {
    return <div className="row local-actions">
      {allowRun && summary?.canRun && <button disabled={busy || !!error} onClick={() => execute(target)}>
        <Icon shape={Play} />{pending === target ? "Running…" : "Run"}
      </button>}
      {allowPublish && summary?.canPublish && <button
        disabled={busy || !!error} onClick={() => setReviewPath(target)}><Icon shape={Upload} />Publish</button>}
    </div>;
  }
  function cell(item: Resource) {
    const href = project + "/" + item.id;
    const multiple = item.outputs.length > 1;
    const view = item.mode === "preview";
    const selected = block?.includes(".") ? item.outputs.filter(o => o.name === block) : item.outputs;
    const links = item.inputs.map((input, i) => <span key={input}>{i > 0 && ", "}
      <Link to={localNotebookPath(project) + "#block-" + input.split(".")[0]}>{input}</Link></span>);
    const provenance = block && selected.length <= 1 && (detail.value?.table || selected[0]?.sample)
      ? tableSource(item, links) : undefined;
    const results = <>
      {selected.map(output => <div key={output.name}>
        {multiple && !block?.includes(".") && <div className="row">
          <Link to={localNotebookPath(project) + "/" + output.name}>{output.name}</Link>{actions(project + "/" + output.name, false, true)}
        </div>}
        <Result output={output} primary={!!block && selected.length === 1} provenance={provenance}
          table={block && output === selected[0] ? detail.value?.table : undefined} />
      </div>)}
      {block && !selected.length && detail.value?.table &&
        <ReadTable name={item.id} sample={detail.value.table} primary provenance={provenance} />}
      {item.mode === "declaration" && !selected.length && <p className="muted">Declaration only</p>}
    </>;
    const dependencies = !provenance && !!links.length && <div className="row local-deps">Uses {links}</div>;
    const label = item.label === "Inline" ? undefined : item.label;
    if (block) return <>
      {view && <Artifact path={href} frame={frame} />}
      {!provenance && label && !item.source && <code>{label}</code>}
      {dependencies}
      {results}
      {item.source && <Reader>
        <ReadCode name={item.id} language={item.kind} code={item.source} file={label} />
      </Reader>}
    </>;
    const toolbar = <>
      <Link to={localNotebookPath(href)} aria-label={"Open " + item.id} title={"Open " + item.id}><Icon shape={ArrowUpRight} /></Link>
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
  const publishable = !block || current && current.mode !== "declaration" && (current.outputs.length <= 1 || block.includes("."));
  const header = (tools?: ReactNode, onTitle?: () => void) => <LocalBar project={project} pages={pages}
    title={summary.title} block={block} kind={current?.mode === "preview" ? "artifact" : "dataset"}
    tools={tools} account={account} onTitle={onTitle} disabled={busy || !!error}
    run={summary.canRun && (!block || current) ? () => execute(path) : undefined}
    verify={summary.canRun && !block ? () => execute(project, true) : undefined}
    publish={summary.canPublish && publishable ? () => setReviewPath(path) : undefined} />;
  const notices = <>
    {needsPairing && <PairingPrompt project={project} connected={resume} />}
    {verified && <p role="status">The verification run matched the original results.</p>}
    {!disk && <details><summary>Local preview · How to edit locally</summary>
      Run <code>votermodels open</code> without <code>--read-only</code> and open the printed link.
    </details>}
    {block && !current && <p role="alert">This block is no longer available.</p>}
    {error && <p role="alert">{error} Showing the last preview while reconnecting.</p>}
    {detail.error && <p role="alert">{detail.error}</p>}
    {(failure || summary.run.error) && <pre role="alert">{failure || summary.run.error}</pre>}
  </>;
  const dialog = reviewPath && summary.canPublish && <PublishDialog initialPath={reviewPath} project={project} resources={summary.resources} title={disk?.title ?? summary.title}
    account={accountId} accountName={accountName} query={query} close={() => setReviewPath("")} />;
  if (disk) return <>
    <LocalEditor project={project} block={block} disk={disk} summary={summary} frame={frame}
      pages={pages} account={account} notices={notices} disabled={busy || !!error} writable={!!value?.editable && !needsPairing}
      saved={saved} execute={execute} review={setReviewPath} />
    {dialog}
  </>;
  const pageTitle = <title>{title + " · Local notebook · Models"}</title>;
  if (block) return <>
    {pageTitle}{header()}
    <div className="library datasets release-page">
      <section className={"release-body" + (current?.mode === "preview" ? " local-artifact" : " dataset-body")}>
        {notices}
        {current && cell(current)}
        {dialog}
      </section>
    </div>
  </>;

  const steps: ReadStep[] = summary.resources.filter(item => item.kind !== "input").map(item => ({
    id: item.id, language: item.kind, inputs: item.inputs, outputs: item.outputs.map(output => output.name),
    file: item.source !== undefined && item.label !== "Inline" ? item.label : undefined,
    preview: item.mode === "preview" ? report => <Artifact path={project + "/" + item.id} frame={frame} report={report} /> : undefined,
  }));
  const files = Object.fromEntries(steps.flatMap(step => step.file ? [[step.file, entries.get(step.id)!.source!]] : []));
  return <>
    {pageTitle}
    <ReaderWorkspace local title={title} id={project.slice(-12)} source={{ entry: "", files }} steps={steps}
      renderHeader={header}
      heading={<div className="reader-info">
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
