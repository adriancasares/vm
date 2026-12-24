import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, type readDocument } from "./document-edit";
import { FileEditor } from "./Files";
import { Connections } from "./Inputs";
import { isArtifact, resultNames } from "./plan";
import { Output, type PreviewResult, type Results } from "./Output";
import type { RunActivity } from "./RunStatus";
import { ResultFooter } from "./ResultFooter";
import { Prose } from "./Prose";
import type { Tab, Viewer } from "./Tabs";
import { NotebookPanels, type ViewerToolbar } from "./NotebookPanels";
import "./document.css";

const CellCode = lazy(() => import("./CellCode"));
const RichDocument = lazy(() => import("./RichDocument"));

interface DocumentProps {
  focus?: string | null;
  header: ReactNode;
  renderClear: (id: string) => ReactNode;
  heading: ReactNode;
  parsed: ReturnType<typeof readDocument>;
  quick: RefObject<HTMLDivElement | null>;
  source: NotebookFiles;
  onChange: (next: NotebookFiles) => void;
  /** The block the worker is executing now. */
  runningBlock?: string;
  activity?: RunActivity;
  results: Results;
  resultsVersion: number;
  viewer: Viewer;
}

function Graph({ doc, source, results }: { doc: Notebook } & Pick<DocumentProps, "source" | "results">) {
  const ordered = executionOrder(doc);
  return <>
    <h2>Execution order</h2>
    {!ordered.length && <p>Add a code block to see the execution order.</p>}
    <ol className="nd-graph">
      {ordered.map(block => <li key={block.id}>
        <div>{Object.entries(block.inputs).map(([local, input]) => <code key={local}>{input}</code>)}
          {!Object.keys(block.inputs).length && <span className="muted">No inputs</span>}</div>
        <span aria-hidden="true">→</span>
        <div><strong>{block.id}</strong> <small>{block.language.toUpperCase()}</small><Output {...results} source={source} block={block} display="graph" /></div>
        <span aria-hidden="true">→</span>
        <div>{block.outputs.length ? block.outputs.map(out => <code key={out}>{block.id}.{out}</code>)
          : <code>{block.language === "tsx" || block.language === "artifact" ? "Preview" : block.id}</code>}</div>
      </li>)}
    </ol>
  </>;
}

export function Document({ focus, header, renderClear, heading, source, onChange, runningBlock, activity, results, quick, resultsVersion, viewer,
  parsed: { doc, error } }: DocumentProps) {
  const { onRun, running } = results;
  const [issue, setIssue] = useState("");
  const { left, right } = viewer;
  const showingNotebook = left.active?.kind === "notebook";
  // Rebuild rich content only when the raw Markdown changes in the viewer.
  const [entryVersion, setEntryVersion] = useState(0);
  const [activeCode, setActiveCode] = useState<string>();
  const anchor = useRef<{ element: HTMLElement; top: number }>(undefined);
  function activate(id: string, element: HTMLElement) {
    if (id === activeCode) return;
    anchor.current = { element, top: element.getBoundingClientRect().top };
    setActiveCode(id);
  }
  // Folding a long cell above the next one must not move the click target out from under the pointer.
  useLayoutEffect(() => {
    const before = anchor.current;
    anchor.current = undefined;
    if (!before) return;
    const pane = before.element.closest<HTMLElement>(".nb-page");
    if (pane && !pane.hidden) pane.scrollTop += before.element.getBoundingClientRect().top - before.top;
  }, [activeCode]);
  const blocks = doc?.blocks.filter((b): b is ExecutableBlock => "source" in b) ?? [];
  useEffect(() => {
    if (!focus) return;
    const block = blocks.find(b => b.uid === focus && isArtifact(b));
    if (block) {
      setActiveCode(block.id);
      viewer.inspect(block.id);
    }
  }, [focus]);
  const find = (key: string) => blocks.find(b => b.id === key.split(".")[0]);
  // The worker only names a cell during a step. Keep queue and setup progress
  // on the requested cell, or the first executable cell for Run all.
  function activityCell() {
    if (!activity || !showingNotebook) return;
    const { run } = activity;
    const request = viewer.pendingResult.current;
    const target = request?.id === run.id && request.target ? find(request.target) : undefined;
    const step = runningBlock && find(runningBlock);
    if (step || target) return step || target;
    const cells = blocks.filter(block => !isArtifact(block));
    if (run.status === "completed") return cells.reverse().find(block => resultNames(block).some(name => run.outputs.includes(name)));
    if (run.progress?.phase === "uploading") return cells.at(-1) ?? blocks.at(-1);
    return cells[0] ?? blocks[0];
  }
  const reporting = activityCell();
  const [previews, setPreviews] = useState(new Map<string, { version: number; result: PreviewResult }>());
  function recordPreview(id: string, result: PreviewResult) {
    setPreviews(prev => new Map(prev).set(id, { version: resultsVersion, result }));
  }
  useEffect(() => {
    const request = viewer.pendingResult.current;
    if (!request) return;
    const run = results.runs.find(run => run.id === request.id);
    if (!run || run.status === "queued" || run.status === "running") return;
    viewer.pendingResult.current = undefined;
    if (!doc || run.status !== "completed") return;
    // Show a preview only for an explicit target or the final step of Run all.
    const block = executionOrder(doc).reverse().find((block, index) => {
      if (request.target && request.target !== block.id) return false;
      if (!request.target && index > 0 && isArtifact(block)) return false;
      const names = resultNames(block);
      return !names.length || names.some(name => run.outputs.includes(name));
    });
    if (!block) return;
    if (!isArtifact(block) && left.tabs.some(tab => tab.kind === "result" && tab.value === block.id)) return;
    viewer.inspect(block.id);
  }, [doc, results.runs, viewer]);

  function inspect(key: string) {
    const block = find(key);
    if (block && isArtifact(block)) {
      const [input] = resultNames(block);
      if (input && !results.runs.some(run => run.status === "completed" && run.outputs.includes(input))) {
        if (!running) onRun(block.id);
        return;
      }
    }
    viewer.inspect(key);
  }
  function blockFor(tab?: Tab) {
    if (tab?.kind === "result") return find(tab.value);
    if (tab?.kind !== "file") return;
    const origin = tab.sourceBlock && blocks.find(b => b.id === tab.sourceBlock);
    if (origin && blockFile(source, origin) === tab.value) return origin;
    return blocks.find(b => blockFile(source, b) === tab.value);
  }
  const current = blockFor(right.active);
  // Opening a file can reveal its cell. Receiving results must keep the reading position.
  const reveal = useCallback((cell: HTMLElement | null) => {
    if (cell && showingNotebook && !cell.contains(document.activeElement)) cell.scrollIntoView({ block: "nearest" });
  }, [showingNotebook]);
  function write(next: NotebookFiles) { setIssue(""); onChange(next); }
  function openEntry() { setIssue(""); viewer.openFile(source.entry); }
  function follow(href: string) {
    if (/^https?:\/\//i.test(href)) {
      try { viewer.open("link", new URL(href).href); } catch { setIssue("Check the link address."); }
      return;
    }
    try {
      const file = resolveFile(source.entry, href);
      if (Object.hasOwn(source.files, file)) { viewer.openFile(file); return; }
    } catch { /* Only repository files and web links can be opened. */ }
    setIssue("Could not find this file in the notebook.");
  }

  function content(tab: Tab, toolbar?: ViewerToolbar) {
    const { kind, value } = tab;
    if (kind === "file") {
      return <FileEditor file={value} source={source} block={blockFor(tab)} running={running} onRun={onRun}
        inspect={inspect} change={code => {
          if (value === source.entry) setEntryVersion(v => v + 1);
          write(changeFile(source, value, code));
        }} />;
    }
    if (!doc) return <p className="muted">{error}</p>;
    if (kind === "graph") return <div className="nd"><Graph doc={doc} source={source} results={results} /></div>;
    const block = find(value);
    return block ? <Output {...results} source={source} block={block} display="panel" selection={value}
      onPreview={result => recordPreview(block.id, result)}
      toolbar={toolbar} />
      : <p className="muted">This block is no longer in the notebook.</p>;
  }

  return <NotebookPanels viewer={viewer} header={header} content={content}
    artifact={name => { const block = find(name); return !!block && isArtifact(block); }}
    notice={(error || issue) && <div className="nd-warning" role="alert">
      {error || issue} {right.active?.value !== source.entry && <button type="button" onClick={openEntry}>Edit source</button>}
    </div>}
    footer={activity?.onCancel && !reporting && <div className="nd-result">
      <ResultFooter name="Notebook" status={{ state: "Running" }} activity={activity} />
    </div>}>
      <div className="nd">
        {heading}
        {doc && <Suspense fallback={doc.blocks.map((block, i) => block.language === "markdown"
          ? <Prose key={i} content={block.content} /> : <p key={block.id}>{block.id}</p>)}>
          <RichDocument key={entryVersion} doc={doc} source={source} write={write} report={setIssue}
            files={openEntry} follow={follow} quick={quick} renderClear={renderClear}
            renderCell={(block, replace, actions) => {
              const file = blockFile(source, block);
              const busy = block.id === runningBlock;
              const selected = current?.id === block.id;
              const compute = !isArtifact(block);
              const savedPreview = previews.get(block.id);
              const preview = savedPreview?.version === resultsVersion ? savedPreview.result : undefined;
              const mounted = (tab: Tab) => tab.kind === "result" && tab.value === block.id;
              return <section className="nd-cell" aria-label={block.id}
                aria-current={selected || undefined} ref={selected && (right.active?.kind === "file" || block.uid === focus) ? reveal : undefined}
                onFocus={event => {
                  if (event.target.closest(".nd-code")) activate(block.id, event.currentTarget);
                }}
                onClick={event => {
                  const result = (event.target as Element).closest<HTMLElement>(".nd-result");
                  if (result) activate(block.id, result);
                }}
                data-running={busy || undefined} aria-busy={busy || undefined}>
                <Suspense fallback={null}>
                  <CellCode name={block.id} language={block.language} running={running}
                    active={activeCode === block.id} deactivate={() => setActiveCode(undefined)}
                    run={compute ? () => onRun(block.id) : undefined}
                    file={file} openFile={path => viewer.openFile(path, block.id)} inspect={inspect} actions={actions}
                    renderOutput={(menu, play, open) => <Output key={resultsVersion} {...results} source={source} block={block}
                      display="inline" menu={menu} playSlot={play} inspect={open} preview={preview}
                      activity={reporting?.id === block.id ? activity : undefined}
                      shown={!!preview || left.tabs.some(mounted) || right.tabs.some(mounted)} />}
                    published={block.source.type === "published" ? block.source.reference : undefined}
                    code={file ? source.files[file] : block.source.type === "inline" ? block.source.code : undefined}
                    change={code => file ? write(changeFile(source, file, code))
                      : replace({ ...block, source: { type: "inline", code } })}>
                    <Connections block={block} doc={doc} onChange={replace} />
                  </CellCode>
                </Suspense>
              </section>;
            }} />
        </Suspense>}
      </div>
  </NotebookPanels>;
}
