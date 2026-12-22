import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, type readDocument } from "./document-edit";
import { FileEditor } from "./Files";
import { Connections } from "./Inputs";
import { isArtifact, resultNames } from "./plan";
import { Output, type Results } from "./Output";
import { Prose } from "./Prose";
import { Panels } from "../editor/Panels";
import { FileCode, NotebookText, Network, ChartNoAxesCombined, Table2, Link2 } from "lucide";
import { DropZone, Tabs, type Side, type Tab, type Viewer } from "./Tabs";
import "./document.css";

const tableWidth = 33;
const artifactWidth = 60;

const CellCode = lazy(() => import("./CellCode"));
const RichDocument = lazy(() => import("./RichDocument"));

interface DocumentProps {
  header: ReactNode;
  heading: ReactNode;
  parsed: ReturnType<typeof readDocument>;
  quick: RefObject<HTMLDivElement | null>;
  source: NotebookFiles;
  onChange: (next: NotebookFiles) => void;
  /** The block the worker is executing now. */
  runningBlock?: string;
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

export function Document({ header, heading, source, onChange, runningBlock, results, quick, resultsVersion, viewer,
  parsed: { doc, error } }: DocumentProps) {
  const { onRun, running } = results;
  const [issue, setIssue] = useState("");
  const [leftTools, setLeftTools] = useState<HTMLDivElement | null>(null);
  const [rightTools, setRightTools] = useState<HTMLDivElement | null>(null);
  const { left, right, dragging, dismiss } = viewer;
  const tabbed = left.tabs.length > 1;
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
  const blocks = doc?.blocks.filter((b): b is ExecutableBlock => b.language !== "markdown") ?? [];
  const find = (key: string) => blocks.find(b => b.id === key.split(".")[0]);
  const [previews, setPreviews] = useState(new Map<string, number>());
  const shown = (block: ExecutableBlock) => previews.get(block.id) === resultsVersion;
  useEffect(() => {
    const request = viewer.pendingResult.current;
    if (!request) return;
    const run = results.runs.find(run => run.id === request.id);
    if (!run || run.status === "queued" || run.status === "running") return;
    viewer.pendingResult.current = undefined;
    if (!doc || run.status !== "completed") return;
    // A single-cell run should select its target even if a chart also uses that table.
    const block = executionOrder(doc).reverse().find(block => {
      if (request.target && request.target !== block.id) return false;
      if (isArtifact(block) && !shown(block)) return false;
      const names = resultNames(block);
      return names.length && names.every(name => run.outputs.includes(name));
    });
    if (!block || left.tabs.some(tab => tab.kind === "result" && tab.value === block.id)) return;
    viewer.inspect(block.id);
  }, [doc, results.runs, viewer]);

  function inspect(key: string) {
    const block = find(key);
    if (block && isArtifact(block)) {
      if (!shown(block)) setPreviews(prev => new Map(prev).set(block.id, resultsVersion));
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
  function focusCell(block: ExecutableBlock) {
    if (!right.active || current?.id === block.id) return;
    // Focusing a cell must never hide the notebook behind a pinned left tab.
    if ((!isArtifact(block) || shown(block)) && !left.tabs.some(t => t.kind === "result" && t.value === block.id)) {
      viewer.inspect(block.id);
    }
  }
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
  // Opening another item may widen the viewer. Only a resize or Escape should shrink it.
  const initial = right.active?.kind !== "result" ? 50 : current && isArtifact(current) ? artifactWidth : tableWidth;
  const [width, resize] = useState(tableWidth);
  useLayoutEffect(() => {
    resize(previous => right.active ? Math.max(previous, initial) : tableWidth);
  }, [right.active, initial]);

  useEffect(() => {
    if (!right.active || dragging) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        document.querySelector(":popover-open, dialog[open], .notebook-editor.dragging")) return;
      if (width === artifactWidth && window.matchMedia("(width > 800px)").matches) resize(tableWidth);
      else dismiss();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [right.active, dragging, dismiss, width]);

  function content(tab: Tab, side: Side) {
    const tools = side === "left" ? leftTools : rightTools;
    const { kind, value } = tab;
    if (kind === "file") {
      return <FileEditor file={value} source={source} block={blockFor(tab)} running={running} onRun={onRun}
        inspect={inspect} change={code => {
          if (value === source.entry) setEntryVersion(v => v + 1);
          write(changeFile(source, value, code));
        }} />;
    }
    if (kind === "link") return <>
      <a href={value} target="_blank" rel="noopener noreferrer">Open {new URL(value).host} in browser ↗</a>
      <iframe src={value} sandbox="" referrerPolicy="no-referrer" title={value} />
    </>;
    if (!doc) return <p className="muted">{error}</p>;
    if (kind === "graph") return <div className="nd"><Graph doc={doc} source={source} results={results} /></div>;
    const block = find(value);
    return block ? <Output {...results} source={source} block={block} display="panel" selection={value}
      toolbar={tools ? { target: tools, hidden: viewer[side].active !== tab } : undefined} />
      : <p className="muted">This block is no longer in the notebook.</p>;
  }

  function strip(side: Side) {
    return <Tabs viewer={viewer} side={side} describe={({ kind, value }) => {
      if (kind === "notebook") return [value, NotebookText];
      if (kind === "file") return [value, FileCode];
      if (kind === "graph") return [value, Network];
      if (kind === "link") return [new URL(value).host, Link2];
      const lang = find(value)?.language;
      return [value, lang === "tsx" || lang === "artifact" ? ChartNoAxesCombined : Table2];
    }}>
      <div className="nb-viewer-tools" ref={side === "left" ? setLeftTools : setRightTools} />
    </Tabs>;
  }

  function panels(side: Side) {
    const { tabs, active } = viewer[side];
    return <div className="nb-viewer-frame" hidden={active?.kind === "notebook"} onFocus={() => viewer.focus(side)}>
      {tabs.map(tab => tab.kind !== "notebook" && <div className={tab.kind === "file" ? "nb-file" : "nb-output"}
        role={side === "right" ? "group" : "tabpanel"} id={viewer.panelId(tab)} aria-label={tab.value}
        key={tab.kind + ":" + tab.value} hidden={active !== tab}>
        {content(tab, side)}
      </div>)}
    </div>;
  }

  // Panels measures the source column.
  const size = { width: 100 - width, resize: (value: number) => resize(100 - value) };
  return <Panels initial={100 - initial} size={size} max={80} source={
    <section className="nb-source" aria-label="Notebook">
      {header}
      {tabbed && strip("left")}
      {tabbed && panels("left")}
      {dragging?.from === "right" && <DropZone viewer={viewer} />}
      {dragging?.from === "left" && !right.active && <DropZone viewer={viewer} edge />}
      {showingNotebook && (error || issue) && <div className="nd-warning" role="alert">
        {error || issue} {right.active?.value !== source.entry && <button type="button" onClick={openEntry}>Edit source</button>}
      </div>}
      <div className="nb-page" data-notebook-scroll="" hidden={!showingNotebook}
        role={tabbed ? "tabpanel" : undefined} id={viewer.panelId(left.tabs[0])} aria-label={tabbed ? "Notebook" : undefined}>
        <div className="nd">
          {heading}
          {doc && <Suspense fallback={doc.blocks.map((block, i) => block.language === "markdown"
            ? <Prose key={i} content={block.content} /> : <p key={block.id}>{block.id}</p>)}>
            <RichDocument key={entryVersion} doc={doc} source={source} write={write} report={setIssue}
              files={openEntry} follow={follow} quick={quick}
              renderCell={(block, replace, actions) => {
                const file = blockFile(source, block);
                const busy = block.id === runningBlock;
                const selected = current?.id === block.id;
                const compute = !isArtifact(block);
                return <section className="nd-cell" aria-label={block.id}
                  aria-current={selected || undefined} ref={selected && right.active?.kind === "file" ? reveal : undefined}
                  onFocus={event => {
                    // Moving the split on pointer-down would move a menu or result button before click.
                    if (event.target.closest(".nd-code")) {
                      activate(block.id, event.currentTarget);
                      focusCell(block);
                    }
                  }}
                  onClick={event => {
                    const result = (event.target as Element).closest<HTMLElement>(".nd-result");
                    if (result) activate(block.id, result);
                  }}
                  data-running={busy || undefined} aria-busy={busy || undefined}>
                  <Suspense fallback={null}>
                    <CellCode name={block.id} language={block.language} busy={busy} running={running}
                      active={activeCode === block.id} deactivate={() => setActiveCode(undefined)}
                      run={compute ? () => onRun(block.id) : undefined}
                      file={file} openFile={path => viewer.openFile(path, block.id)} inspect={inspect} actions={actions}
                      renderOutput={(menu, status, open) => <Output key={resultsVersion} {...results} source={source} block={block}
                        display="inline" shown={shown(block)} menu={menu} slot={status} inspect={open} />}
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
      </div>
    </section>
  } preview={right.active && <section className="nb-preview" aria-label="Content viewer">
    {strip("right")}
    {panels("right")}
    {dragging?.from === "left" && <DropZone viewer={viewer} />}
  </section>} />;
}
