import { lazy, Suspense, useCallback, useEffect, useState, type RefObject } from "react";
import type { ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, type readDocument } from "./document-edit";
import { FileEditor } from "./Files";
import { Connections } from "./Inputs";
import { Output, type Results } from "./Output";
import { Prose } from "./Prose";
import { Panels } from "../editor/Panels";
import { FileCode, Maximize2, Minimize2, Network, ChartNoAxesCombined, Table2, Link2 } from "lucide";
import { Icon } from "./Icon";
import { Tabs, type Tab, type Viewer } from "./Tabs";
import "./document.css";

const CellCode = lazy(() => import("./CellCode"));
const RichDocument = lazy(() => import("./RichDocument"));

interface DocumentProps {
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

export function Document({ source, onChange, runningBlock, results, quick, resultsVersion, viewer,
  parsed: { doc, error } }: DocumentProps) {
  const { onRun, running } = results;
  const [issue, setIssue] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  // Rebuild rich content only when the raw Markdown changes in the viewer.
  const [entryVersion, setEntryVersion] = useState(0);
  const blocks = doc?.blocks.filter((b): b is ExecutableBlock => b.language !== "markdown") ?? [];
  const find = (key: string) => blocks.find(b => b.id === key.split(".")[0]);
  function blockFor(tab?: Tab) {
    if (tab?.kind === "result") return find(tab.value);
    if (tab?.kind !== "file") return;
    const origin = tab.sourceBlock && blocks.find(b => b.id === tab.sourceBlock);
    if (origin && blockFile(source, origin) === tab.value) return origin;
    return blocks.find(b => blockFile(source, b) === tab.value);
  }
  const current = blockFor(viewer.active);
  // Reveal the corresponding cell without taking the caret out of the viewer.
  const reveal = useCallback((cell: HTMLElement | null) => {
    if (cell && !expanded && !cell.contains(document.activeElement)) cell.scrollIntoView({ block: "nearest" });
  }, [expanded]);
  function focusCell(block: ExecutableBlock, file: string | undefined, output: boolean) {
    if (!viewer.active || current?.id === block.id) return;
    const hasFile = file && viewer.tabs.some(t => t.kind === "file" && t.value === file);
    const result = viewer.tabs.find(t => t.kind === "result" && find(t.value)?.id === block.id);
    if (result && (output || !hasFile)) viewer.inspect(result.value);
    else if (hasFile) viewer.openFile(file, block.id);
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
  useEffect(() => {
    if (!viewer.active) setExpanded(false);
    if (!expanded) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [expanded, viewer.active]);

  function content(tab: Tab) {
    const { kind, value } = tab;
    if (kind === "file") {
      return <FileEditor file={value} source={source} block={blockFor(tab)} running={running} onRun={onRun}
        inspect={viewer.inspect} change={code => {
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
      toolbar={tools ? { target: tools, hidden: viewer.active !== tab } : undefined} />
      : <p className="muted">This block is no longer in the notebook.</p>;
  }

  return <Panels expanded={expanded && !!viewer.active} source={
    <section className="nb-source" aria-label="Notebook">
      {(error || issue) && <div className="nd-warning" role="alert">
        {error || issue} {viewer.active?.value !== source.entry && <button type="button" onClick={openEntry}>Edit source</button>}
      </div>}
      <div className="nb-page" data-notebook-scroll="">
        <div className="nd">
          {doc && <Suspense fallback={doc.blocks.map((block, i) => block.language === "markdown"
            ? <Prose key={i} content={block.content} /> : <p key={block.id}>{block.id}</p>)}>
            <RichDocument key={entryVersion} doc={doc} source={source} write={write} report={setIssue}
              files={openEntry} follow={follow} quick={quick}
              renderCell={(block, replace, actions) => {
                const file = blockFile(source, block);
                const busy = block.id === runningBlock;
                const selected = current?.id === block.id;
                const compute = block.language === "sql" || block.language === "python";
                return <section className="nd-cell" aria-label={block.id}
                  aria-current={selected || undefined} ref={selected ? reveal : undefined}
                  onFocus={event => focusCell(block, file, !!event.target.closest(".nd-result"))}
                  data-running={busy || undefined} aria-busy={busy || undefined}>
                  <Suspense fallback={null}>
                    <CellCode name={block.id} language={block.language} busy={busy} running={running}
                      run={compute ? () => onRun(block.id) : undefined}
                      file={file} openFile={path => viewer.openFile(path, block.id)} inspect={viewer.inspect} actions={actions}
                      renderOutput={(menu, status, open) => <Output key={resultsVersion} {...results} source={source} block={block}
                        display="inline" menu={menu} slot={status} inspect={open} />}
                      published={block.source.type === "published" ? block.source.reference : undefined}
                      code={file ? source.files[file] : block.source.type === "inline" ? block.source.code : undefined}
                      change={code => replace({ ...block, source: { type: "inline", code } })}>
                      <Connections block={block} doc={doc} onChange={replace} />
                    </CellCode>
                  </Suspense>
                </section>;
              }} />
          </Suspense>}
        </div>
      </div>
    </section>
  } preview={viewer.active && <section className="nb-preview" aria-label="Content viewer">
    <Tabs viewer={viewer} describe={({ kind, value }) => {
      if (kind === "file") return [value, FileCode];
      if (kind === "graph") return [value, Network];
      if (kind === "link") return [new URL(value).host, Link2];
      const lang = find(value)?.language;
      return [value, lang === "tsx" || lang === "artifact" ? ChartNoAxesCombined : Table2];
    }}>
      <div className="nb-viewer-tools" ref={setTools} />
      <button type="button" aria-label={expanded ? "Restore panels" : "Full screen"} title={expanded ? "Restore panels (Esc)" : "Full screen"}
        onClick={() => setExpanded(!expanded)}><Icon shape={expanded ? Minimize2 : Maximize2} /></button>
    </Tabs>
    <div className="nb-viewer-frame">
      {viewer.tabs.map(tab => <div className={tab.kind === "file" ? "nb-file" : "nb-output"}
        role="tabpanel" id={viewer.panelId(tab)} aria-label={tab.value}
        key={tab.kind + ":" + tab.value} hidden={viewer.active !== tab}>
        {content(tab)}
      </div>)}
    </div>
  </section>} />;
}
