import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ExecutableBlock, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, type readDocument } from "./document-edit";
import { FileEditor } from "./Files";
import { Connections } from "./Inputs";
import { isArtifact, resultNames } from "./plan";
import type { PreviewResult, OutputProps } from "./Output";
import { Prose } from "./Prose";
import type { View, Viewer } from "./useViewer";
import { ExecutionGraph, NotebookPanels, type ViewerToolbar } from "./NotebookPanels";
import "./document.css";

const CellCode = lazy(() => import("./CellCode"));
const RichDocument = lazy(() => import("./RichDocument"));

export interface DocumentProps {
  header: ReactNode;
  renderClear: (id: string) => ReactNode;
  heading: ReactNode;
  parsed: ReturnType<typeof readDocument>;
  quick: RefObject<HTMLDivElement | null>;
  source: NotebookFiles;
  onChange: (next: NotebookFiles) => void;
  renderOutput: (props: OutputProps) => ReactNode;
  renderInput?: (name: string) => ReactNode;
  running: boolean;
  onRun?: (target?: string) => void;
  documentVersion?: number;
  viewer: Viewer;
}

export function Document({ header, renderClear, heading, source, onChange, running, onRun, renderOutput, renderInput, quick, documentVersion, viewer,
  parsed: { doc, error } }: DocumentProps) {
  const [issue, setIssue] = useState("");
  // Reload source editors independently of live results in the viewer.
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
  const find = (key: string) => blocks.find(b => b.id === key.split(".")[0]);
  const [previews, setPreviews] = useState(new Map<string, PreviewResult>());
  function recordPreview(id: string, result: PreviewResult) {
    setPreviews(prev => new Map(prev).set(id, result));
  }
  function blockFor(view?: View) {
    if (view?.kind === "result") return find(view.value);
    if (view?.kind !== "file") return;
    const origin = view.sourceBlock && blocks.find(b => b.id === view.sourceBlock);
    if (origin && blockFile(source, origin) === view.value) return origin;
    return blocks.find(b => blockFile(source, b) === view.value);
  }
  const current = blockFor(viewer.active);
  // Opening a file can reveal its cell. Receiving results must keep the reading position.
  const reveal = useCallback((cell: HTMLElement | null) => {
    if (cell && !cell.contains(document.activeElement)) cell.scrollIntoView({ block: "nearest" });
  }, []);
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

  function content(view: View, toolbar?: ViewerToolbar) {
    const { kind, value } = view;
    if (kind === "file") {
      if (!Object.hasOwn(source.files, value)) return <p className="muted">This file is no longer linked.</p>;
      return <FileEditor key={documentVersion} file={value} source={source} block={blockFor(view)} running={running} onRun={onRun}
        inspect={viewer.inspect} change={code => {
          if (value === source.entry) setEntryVersion(v => v + 1);
          write(changeFile(source, value, code));
        }} />;
    }
    if (!doc) return <p className="muted">{error}</p>;
    if (kind === "graph") return <ExecutionGraph steps={executionOrder(doc).map(block => ({
      id: block.id, language: block.language, inputs: Object.values(block.inputs),
      outputs: isArtifact(block) ? [] : resultNames(block),
      details: renderOutput({ source, block, display: "graph" }),
    }))} />;
    if (renderInput && Object.hasOwn(doc.inputs, value)) return renderInput(value);
    const block = find(value);
    return block ? renderOutput({ source, block, display: "panel", selection: value,
      onPreview: result => recordPreview(block.id, result), toolbar })
      : <p className="muted">This block is no longer in the notebook.</p>;
  }

  return <NotebookPanels viewer={viewer} header={header} content={content}
    notice={(error || issue) && <div className="nd-warning" role="alert">
      {error || issue} {viewer.active?.value !== source.entry && <button type="button" onClick={openEntry}>Edit source</button>}
    </div>}>
      <div className="nd">
        {heading}
        {doc && <Suspense fallback={doc.blocks.map((block, i) => block.language === "markdown"
          ? <Prose key={i} content={block.content} /> : <p key={block.id}>{block.id}</p>)}>
          <RichDocument key={documentVersion + ":" + entryVersion} doc={doc} source={source} write={write} report={setIssue}
            files={openEntry} follow={follow} quick={quick} renderClear={renderClear}
            renderCell={(block, replace, actions) => {
              const file = blockFile(source, block);
              const selected = current?.id === block.id;
              const compute = !isArtifact(block);
              const preview = previews.get(block.id);
              return <section className="nd-cell" aria-label={block.id}
                aria-current={selected || undefined} ref={selected && viewer.active?.kind === "file" ? reveal : undefined}
                onFocus={event => {
                  if (event.target.closest(".nd-code")) activate(block.id, event.currentTarget);
                }}
                onClick={event => {
                  const result = (event.target as Element).closest<HTMLElement>(".nd-result");
                  if (result) activate(block.id, result);
                }}>
                <Suspense fallback={null}>
                  <CellCode name={block.id} language={block.language} running={running}
                    active={activeCode === block.id} deactivate={() => setActiveCode(undefined)}
                    run={compute && onRun ? () => onRun(block.id) : undefined}
                    file={file} openFile={path => viewer.openFile(path, block.id)} inspect={viewer.inspect} actions={actions}
                    renderOutput={(menu, playSlot, inspect) => renderOutput({
                      source, block, display: "inline", menu, playSlot, inspect, preview,
                      shown: !!preview || viewer.result?.value === block.id,
                    })}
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
