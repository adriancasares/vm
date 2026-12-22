import { lazy, Suspense, useEffect, useState, type RefObject } from "react";
import type { ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, type readDocument } from "./document-edit";
import { Files, FileEditor } from "./Files";
import { Connections } from "./Inputs";
import { Output, type Results } from "./Output";
import { Prose } from "./Prose";
import { Panels } from "../editor/Panels";
import { FileCode, Maximize2, Minimize2, Network, NotebookPen, ChartNoAxesCombined, Table2, Link2 } from "lucide";
import { Icon } from "./Icon";
import { Tabs, useTabs } from "./Tabs";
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
  previews: ReturnType<typeof useTabs>;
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

export function Document({ source, onChange, runningBlock, results, quick, resultsVersion, previews: right,
  parsed: { doc, error } }: DocumentProps) {
  const { onRun, running } = results;
  const [issue, setIssue] = useState("");
  const left = useTabs("");
  const [expanded, setExpanded] = useState(false);
  // Keep the rich editor and its undo history alive across tab changes.
  // Rebuild it from Markdown only after a raw edit, once the user returns.
  const [editingEntry, setEditingEntry] = useState(false);
  useEffect(() => {
    if (!left.active) setEditingEntry(false);
  }, [left.active]);
  const blocks = doc?.blocks.filter((b): b is ExecutableBlock => b.language !== "markdown") ?? [];
  const find = (key: string) => blocks.find(b => b.id === key.split(".")[0]);
  function write(next: NotebookFiles) { setIssue(""); onChange(next); }
  function openEntry() { setIssue(""); left.open(source.entry); }
  function follow(href: string) {
    if (/^https?:\/\//i.test(href)) {
      try { right.open(new URL(href).href); } catch { setIssue("Check the link address."); }
      return;
    }
    try {
      const file = resolveFile(source.entry, href);
      if (Object.hasOwn(source.files, file)) { left.open(file); return; }
    } catch { /* Only repository files and web links can be opened. */ }
    setIssue("Could not find this file in the notebook.");
  }
  useEffect(() => {
    if (!right.active) setExpanded(false);
    if (!expanded) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [expanded, right.active]);

  return <Panels expanded={expanded && !!right.active} source={
    <section className="nb-source" aria-label="Notebook and source files">
      <Tabs tabs={left} label="Source tabs" describe={key => key ? [key, FileCode] : ["Notebook", NotebookPen]}>
        <Files source={source} onChange={write} tabs={left} />
        <button type="button" onClick={() => right.open("#graph")} title="Execution graph" aria-label="Execution graph">
          <Icon shape={Network} />
        </button>
      </Tabs>
      {(error || issue) && <div className="nd-warning" role="alert">
        {error || issue} {left.active !== source.entry && <button type="button" onClick={openEntry}>Edit source</button>}
      </div>}
      <div className="nb-page" data-notebook-scroll="" hidden={!!left.active}>
        <div className="nd" role="tabpanel" id={left.panelId("")} aria-label="Notebook">
          {doc && !editingEntry && <Suspense fallback={doc.blocks.map((block, i) => block.language === "markdown"
            ? <Prose key={i} content={block.content} /> : <p key={block.id}>{block.id}</p>)}>
            <RichDocument doc={doc} source={source} write={write} report={setIssue}
              files={openEntry} follow={follow} quick={quick}
              renderCell={(block, replace, actions) => {
                const file = blockFile(source, block);
                const busy = block.id === runningBlock;
                const compute = block.language === "sql" || block.language === "python";
                return <section className="nd-cell" aria-label={block.id}
                  data-running={busy || undefined} aria-busy={busy || undefined}>
                  <Suspense fallback={null}>
                    <CellCode name={block.id} language={block.language} busy={busy} running={running}
                      run={compute ? () => onRun(block.id) : undefined}
                      file={file} openFile={left.open} inspect={right.open} actions={actions}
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
      {left.keys.filter(Boolean).map(file => <div role="tabpanel" aria-label={file} id={left.panelId(file)}
        className="nb-file" key={file} hidden={left.active !== file}>
        <FileEditor file={file} source={source} block={blocks.find(b => blockFile(source, b) === file)}
          running={running} onRun={onRun} inspect={right.open} change={code => {
            if (file === source.entry) setEditingEntry(true);
            write(changeFile(source, file, code));
          }} />
      </div>)}
    </section>
  } preview={right.active && <section className="nb-preview" aria-label="Results and previews">
    <Tabs tabs={right} label="Preview tabs" describe={key => {
      if (key === "#graph") return ["Graph", Network];
      if (key.includes("://")) return [new URL(key).host, Link2];
      const lang = find(key)?.language;
      return [key, lang === "tsx" || lang === "artifact" ? ChartNoAxesCombined : Table2];
    }}>
      <button type="button" aria-label={expanded ? "Restore panels" : "Full screen"} title={expanded ? "Restore panels (Esc)" : "Full screen"}
        onClick={() => setExpanded(!expanded)}><Icon shape={expanded ? Minimize2 : Maximize2} /></button>
    </Tabs>
    {right.keys.map(key => {
      const block = find(key);
      return <div className="nb-output" role="tabpanel" id={right.panelId(key)} aria-label={key} key={key} hidden={right.active !== key}>
        {key.includes("://") ? <>
          <a href={key} target="_blank" rel="noopener noreferrer">Open {new URL(key).host} in browser ↗</a>
          <iframe src={key} sandbox="" referrerPolicy="no-referrer" title={key} />
        </> : key === "#graph" && doc ? <div className="nd"><Graph doc={doc} source={source} results={results} /></div>
          : block ? <Output {...results} source={source} block={block} display="panel" selection={key} />
          : <p className="muted">{error || "This block is no longer in the notebook."}</p>}
      </div>;
    })}
  </section>} />;
}
