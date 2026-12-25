import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { executionOrder, serializeNotebook } from "@models/notebook";
import type { NotebookFiles, NotebookRevision } from "@models/protocol";
import { EditorWorkspace } from "../notebook/EditorWorkspace";
import { useDraft } from "../notebook/draft";
import { changeFile, readDocument } from "../notebook/document-edit";
import { InputLookup } from "../notebook/Inputs";
import { NotebookAvatar, notebookIcon } from "../notebook/NotebookAvatar";
import { ArtifactView, LivePreview, type OutputProps } from "../notebook/Output";
import { blockCode, isArtifact, resultNames } from "../notebook/plan";
import { PlayButton } from "../notebook/PlayButton";
import { ResultFooter, ResultStatus } from "../notebook/ResultFooter";
import { useViewer } from "../notebook/Tabs";
import { saveLocal, type Output, type Summary } from "./client";
import { Result, states, TablePanel } from "./LocalResults";
import { ReadTable } from "./ReadTable";
import { usePreview } from "./usePreview";

interface Props {
  project: string;
  block?: string;
  disk: NotebookRevision;
  summary: Summary;
  frame: string | null;
  account: ReactNode;
  notices: ReactNode;
  disabled: boolean;
  writable: boolean;
  saved: (next: NotebookRevision) => void;
  execute: (target: string, verify: boolean, save: () => Promise<NotebookRevision>) => Promise<boolean>;
  review: (request: { path: string; origin: DOMRect }) => void;
}

export function LocalEditor({ project, block, disk, summary, frame, account, notices, disabled, writable, saved, execute, review }: Props) {
  const [source, setSource] = useState<NotebookFiles>(disk);
  const [version, setVersion] = useState(0);
  const options = useRef<HTMLDivElement>(null);
  const viewer = useViewer(block ?? summary.resources.find(item => item.mode === "preview")?.id);
  const parsed = useMemo(() => readDocument(source), [source]);
  const { doc } = parsed;
  const [emptyTitle, setEmptyTitle] = useState(false);
  const title = emptyTitle ? "" : doc?.title ?? disk.title;
  const draft = useDraft(disk, source, title, disk.revision, async (base, next) => {
    if (!writable) throw Error("Restart models dev with --allow-edit to save these changes.");
    const result = await saveLocal(project, base, next);
    saved({ ...base, ...next, ...result, title: title.trim() || base.title });
    return result;
  });
  const { save, conflict, dirty } = draft;
  function load() {
    draft.load(disk);
    setSource(disk);
    setEmptyTitle(false);
    setVersion(v => v + 1);
  }
  // A new disk revision may come from a text editor, another tab or a run.
  // Keep unsaved work mounted until the author explicitly discards it.
  useEffect(() => {
    const unlinked = Object.keys(source.files).some(name => !Object.hasOwn(disk.files, name));
    if (!dirty && !draft.saving && (conflict || unlinked)) load();
  }, [conflict, dirty, disk, draft.saving, source]);

  function rename(value: string) {
    if (!doc) return;
    setEmptyTitle(!value.trim());
    if (value.trim()) setSource(changeFile(source, source.entry, serializeNotebook({ ...doc, title: value })));
  }
  const running = disabled || conflict || !writable || !doc;
  async function run(target?: string, verify = false) {
    if (running || !summary.canRun || !doc) return;
    const path = target ? project + "/" + target : project;
    if (await execute(path, verify, save)) {
      const last = target ?? executionOrder(doc).at(-1)?.id;
      if (last) viewer.inspect(last);
    }
  }
  function publish(button: HTMLButtonElement, target?: string) {
    if (!running && summary.canPublish) {
      const origin = button.getBoundingClientRect();
      save().then(() => review({ path: target ? project + "/" + target : project, origin }), () => {});
    }
  }
  const onRun = summary.canRun ? run : undefined;
  const outputs = useMemo(() => new Map(summary.resources.flatMap(item =>
    item.outputs.map(output => [output.name, output] as const))), [summary]);
  const inputs = {
    status: {}, labels: Object.fromEntries(Object.values(doc?.inputs ?? {}).map(ref => [ref, ref])),
    local(id: string) {
      const output = outputs.get(id);
      return output && <Result output={output} primary={false} inspect={viewer.inspect} />;
    },
  };
  return <InputLookup value={inputs}>
    <EditorWorkspace local documentVersion={version} draft={draft} source={source} onChange={setSource} parsed={parsed}
      title={title} setTitle={rename} options={options} viewer={viewer} resultsVersion={0}
      avatar={<div className="nb-avatar"><NotebookAvatar icon={notebookIcon(disk.id)} size={64} /></div>}
      publishing={<>{account}{summary.canPublish && <button disabled={running} onClick={e => publish(e.currentTarget)}>Publish</button>}</>}
      tools={summary.canRun && <button disabled={running} onClick={() => run(undefined, true)}>Verify</button>}
      onRun={onRun} running={running}
      renderClear={() => <p className="muted">Run all clears earlier intermediate tables after their last use.</p>}
      renderInput={name => <TablePanel path={project + "/" + name} output={outputs.get(name)} />}
      renderOutput={output => <LocalOutput {...output} project={project} frame={frame} outputs={outputs}
        running={running} run={onRun} publish={summary.canPublish ? publish : undefined} />}
      notices={<>
        {!writable && <p role="alert">Local editing disconnected. Restart models dev with --allow-edit to save. Your draft is still here.</p>}
        {conflict && dirty && <p className="nb-history" role="alert">
          Files changed on disk. Autosave is paused. Download your draft from Files before discarding edits.{" "}
          <button onClick={() => { if (confirm("Discard your unsaved edits and use the files on disk?")) load(); }}>Reload from disk</button>
        </p>}
        {notices}
      </>}>
      <span className="muted">Editing {disk.entry} on this computer</span>
      {!summary.canRun && <p>To run SQL or Python, start models dev with <code>--allow-run</code>.</p>}
      {!summary.canPublish && <p>To publish, start models dev with <code>--allow-publish</code>.</p>}
    </EditorWorkspace>
  </InputLookup>;
}

type LocalOutputProps = OutputProps & Pick<Props, "frame" | "project"> & {
  outputs: Map<string, Output>;
  run?: (id: string) => void;
  publish?: (button: HTMLButtonElement, id: string) => void;
  running: boolean;
};

function LocalOutput(props: LocalOutputProps) {
  const { block, project, outputs, source, display, inspect, selection, playSlot, menu, run, publish, running, preview } = props;
  const visual = isArtifact(block);
  const names = resultNames(block);
  const input = names[0];
  const state = outputs.get(input)?.status;
  const code = block.source.type === "published" ? "" : blockCode(source, block);
  const status = visual && !preview ? (props.shown ? "Loading" : "Not shown") : visual && preview?.state === "Failed" ? "Failed"
    : visual && preview?.source !== code ? "Stale" : state ? states[state] : visual ? "Current" : "Not run";
  if (display === "graph") return <div className="nb-status"><ResultStatus state={status} />{status === "Current" && status}</div>;
  if (display === "panel") {
    if (visual) return <LocalArtifact key={input} {...props} code={code} input={input} />;
    return <>{names.filter(name => selection === block.id || name === selection).map(name =>
      <TablePanel key={name} path={project + "/" + name} output={outputs.get(name)} />)}</>;
  }
  return <>
    {playSlot && (visual || run) && createPortal(<PlayButton action={visual ? "Show" : "Run"} name={block.id}
      disabled={!visual && running} onClick={() => visual ? inspect?.(block.id) : run?.(block.id)} />, playSlot)}
    {menu && publish && createPortal(visual
      ? <button disabled={running} onClick={e => publish(e.currentTarget, block.id)}>Publish artifact</button>
      : names.map(name => <button disabled={running} key={name} onClick={e => publish(e.currentTarget, names.length > 1 ? name : block.id)}>Publish dataset{names.length > 1 && " " + name}</button>), menu)}
    {visual ? <ResultFooter name={block.id} input={input} status={{ state: status }} open={() => inspect?.(block.id)} />
      : names.map(name => <Result key={name} output={outputs.get(name) ?? { name, status: "uncomputed" }} primary={false} inspect={inspect} />)}
  </>;
}

function LocalArtifact({ project, frame, block, toolbar, input, code, onPreview, run, running, outputs }: LocalOutputProps & {
  input?: string; code: string;
}) {
  const path = input ? project + "/" + input : undefined;
  const { value, error } = usePreview(path);
  if (!frame) return <p role="alert">Configure the sandbox to preview this artifact.</p>;
  if (block.source.type === "published") return <p>Published artifacts are unavailable locally.</p>;
  if (Object.keys(block.inputs).length > 1) return <p role="alert">Bind one result table to this preview.</p>;
  if (path && !value?.table) return <div className="nb-footer">
    {error || (value ? "No input table available." : "Loading input…")}
    {run && <button disabled={running} onClick={() => run(block.id)}>Run inputs</button>}
  </div>;
  const output = input && outputs.get(input);
  return <ArtifactView toolbar={toolbar} data={input && <ReadTable name={input} sample={value?.table} primary />}>
    {output && output.status !== "current" && <p className="muted">Showing the last successful data.</p>}
    {error && <p role="alert">{error}</p>}
    <LivePreview frame={frame} code={code} published="" onPreview={onPreview} localTable={value?.table} />
  </ArtifactView>;
}
