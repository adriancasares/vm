import { useMemo, useState, type ReactNode } from "react";
import type { Block, ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { executionOrder, resolveFile } from "@models/notebook";
import { blockFile, changeFile, editBlocks, newBlock, readDocument, uniqueName } from "./document-edit";
import { Prose } from "./Prose";
import "./document.css";

interface DocumentProps {
  source: NotebookFiles;
  onChange: (next: NotebookFiles) => void;
  onRun: (id: string) => void;
  running: boolean;
  renderOutput: (block: ExecutableBlock) => ReactNode;
}

function Files({ source, onChange }: Pick<DocumentProps, "source" | "onChange">) {
  const [selected, select] = useState(source.entry);
  const [error, setError] = useState("");
  const path = Object.hasOwn(source.files, selected) ? selected : source.entry;

  function add(path: string) {
    try {
      const file = resolveFile(source.entry, path);
      if (file === "__proto__" || !/^[\w./@+-]{1,200}$/.test(file)) throw Error("Check the filename and remove spaces.");
      if (Object.hasOwn(source.files, file)) throw Error("This file already exists.");
      onChange(changeFile(source, file, ""));
      select(file);
      setError("");
    } catch (e) { setError((e as Error).message); }
  }

  return <>
    <div className="nd-bar">
      <select aria-label="Source file" value={path} onChange={e => select(e.target.value)}>
        {Object.keys(source.files).map(file => <option key={file}>{file}</option>)}
      </select>
      {path !== source.entry && <button type="button" onClick={() => {
        if (!confirm("Delete " + path + " from this notebook?")) return;
        const files = { ...source.files };
        delete files[path];
        onChange({ ...source, files });
        select(source.entry);
        setError("");
      }}>Delete file</button>}
      <form onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        add(String(new FormData(form).get("file")).trim());
        form.reset();
      }}>
        <input name="file" placeholder="./analysis.py" aria-label="New file path relative to notebook" required />
        <button>Add file</button>
      </form>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <textarea key={path} aria-label={path} value={source.files[path] ?? ""} rows={26}
      onChange={e => onChange(changeFile(source, path, e.target.value))} spellCheck={false} />
  </>;
}

function Graph({ doc }: { doc: Notebook }) {
  const ordered = executionOrder(doc);
  return <>
    <h2>Execution order</h2>
    {!ordered.length && <p>Add a code block in Document to start a graph.</p>}
    <ol className="nd-graph">
      {ordered.map(block => <li key={block.id}>
        <div>{Object.entries(block.inputs).map(([local, input]) => <code key={local}>{input}</code>)}
          {!Object.keys(block.inputs).length && <span className="muted">No inputs</span>}</div>
        <span aria-hidden="true">→</span>
        <div><strong>{block.id}</strong> <small>{block.language.toUpperCase()}</small></div>
        <span aria-hidden="true">→</span>
        <div>{block.outputs.length ? block.outputs.map(out => <code key={out}>{block.id}.{out}</code>)
          : <code>{block.language === "tsx" || block.language === "artifact" ? "Preview" : block.id}</code>}</div>
      </li>)}
    </ol>
  </>;
}

function Connections({ doc, block, onChange }: {
  doc: Notebook; block: ExecutableBlock; onChange: (block: ExecutableBlock) => void;
}) {
  const options = [...Object.keys(doc.inputs), ...doc.blocks.flatMap(b =>
    b.language === "markdown" || b.id === block.id || b.language === "tsx" || b.language === "artifact"
      ? [] : b.outputs.length ? b.outputs.map(o => b.id + "." + o) : [b.id])];

  return <details className="nd-inputs">
    <summary>Inputs · {Object.keys(block.inputs).length}</summary>
    <div className="nd-bar">
      {!options.length && <span>Add datasets in Files or create a SQL or Python block.</span>}
      {options.map(ref => {
        const name = ref.split(".").at(-1)!;
        const bound = Object.values(block.inputs).includes(ref);
        return <label key={ref}><input type="checkbox" checked={bound}
          disabled={!bound && Object.hasOwn(block.inputs, name)}
          onChange={() => {
            const inputs = bound
              ? Object.fromEntries(Object.entries(block.inputs).filter(([, value]) => value !== ref))
              : { ...block.inputs, [name]: ref };
            onChange({ ...block, inputs });
          }} />{ref}</label>;
      })}
    </div>
  </details>;
}

function Markdown({ content, update }: { content: string; update: (text: string) => void }) {
  const [editing, edit] = useState(false);
  if (!editing) return <>
    <Prose content={content} />
    <button type="button" onClick={() => edit(true)}>Edit text</button>
  </>;
  return <textarea autoFocus aria-label="Edit Markdown" defaultValue={content}
    rows={Math.min(25, content.split("\n").length + 3)}
    onFocus={event => event.target.select()}
    onBlur={() => edit(false)}
    onChange={e => { if (e.target.value.trim()) update(e.target.value); }} />;
}

const views = ["Document", "Graph", "Files"] as const;
const kinds = ["markdown", "sql", "python", "tsx"] as const;
const labels = { markdown: "Text", sql: "SQL", python: "Python", tsx: "Artifact" };

export function Document({ source, onChange, onRun, running, renderOutput }: DocumentProps) {
  const [view, setView] = useState<typeof views[number]>("Document");
  const [issue, setIssue] = useState("");
  const { doc, error } = useMemo(() => readDocument(source), [source]);
  function write(next: NotebookFiles) { setIssue(""); onChange(next); }
  function edit(blocks: Block[]) {
    if (!doc) return;
    try { write(editBlocks(source, doc, blocks)); }
    catch (e) { setIssue((e as Error).message); }
  }
  function move(i: number, by: number) {
    const blocks = doc!.blocks.slice();
    blocks.splice(i + by, 0, ...blocks.splice(i, 1));
    edit(blocks);
  }
  function duplicate(block: Block, i: number) {
    const blocks = doc!.blocks.slice();
    blocks.splice(i + 1, 0, block.language === "markdown" ? block : { ...block, id: uniqueName(doc!, block.id) });
    edit(blocks);
  }
  return <section className="nd" aria-label="Notebook">
    <nav className="nd-nav" aria-label="Notebook views">
      {views.map(name => <button key={name} type="button" aria-pressed={view === name}
        onClick={() => { setView(name); setIssue(""); }}>{name}</button>)}
      <span>{source.entry}</span>
    </nav>
    {(error || issue) && <div className="nd-warning" role="alert">
      {error || issue} {view !== "Files" && <button type="button" onClick={() => { setIssue(""); setView("Files"); }}>
        Edit source</button>}
    </div>}
    {view === "Files" && <Files source={source} onChange={write} />}
    {doc && view !== "Files" && <>
      {Object.keys(doc.inputs).length > 0 && <details className="nd-sources">
        <summary>Datasets · {Object.keys(doc.inputs).length}</summary>
        {Object.entries(doc.inputs).map(([name, ref]) => <div key={name}><code>{name}</code> {ref}</div>)}
      </details>}
      {view === "Graph" ? <Graph doc={doc} /> : <>
        {doc.blocks.map((block, i) => {
          const prose = block.language === "markdown";
          const name = prose ? "text " + (i + 1) : block.id;
          const file = prose ? undefined : blockFile(source, block);
          const replace = (next: Block) => edit(doc.blocks.map((b, j) => i === j ? next : b));
          const compute = block.language === "sql" || block.language === "python";
          const controls = <div className="nd-actions">
            <button type="button" aria-label={`Move ${name} up`} disabled={!i} onClick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Move ${name} down`} disabled={i === doc.blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" aria-label={`Duplicate ${name}`} onClick={() => duplicate(block, i)}>Duplicate</button>
            <button type="button" aria-label={`Delete ${name}`} onClick={() => {
              if (confirm("Remove this block from the document?")) edit(doc.blocks.filter((_, j) => i !== j));
            }}>Delete</button>
          </div>;
          return <section className={prose ? "nd-text" : "nd-cell"} key={prose ? i : block.id} aria-label={name}>
            {prose ? <>
              <Markdown content={block.content} update={content => replace({ ...block, content })} />
              {controls}
            </> : <>
              <div className="nd-bar">
                <small>{block.language.toUpperCase()}</small>
                <strong>{name}</strong>
                {compute && <button className="nd-run" type="button" disabled={running}
                  aria-label={`Run ${name}`} onClick={() => onRun(name)}>▶ Run</button>}
                {controls}
              </div>
              <Connections block={block} doc={doc} onChange={replace} />
              {block.source.type === "published" ? <p>{block.source.reference}</p> :
                <details className="nd-code">
                  <summary>Code · {file ?? "Inline"}</summary>
                  <textarea spellCheck={false} rows={10} aria-label={name + " code"}
                    value={file ? source.files[file] : block.source.type === "inline" ? block.source.code : ""}
                    onChange={e => file ? write(changeFile(source, file, e.target.value))
                      : replace({ ...block, source: { type: "inline", code: e.target.value } })} />
                </details>}
              {renderOutput(block)}
            </>}
          </section>;
        })}
        <div className="nd-bar nd-add"><strong>Add block</strong>
          {kinds.map(kind => <button key={kind} type="button"
            onClick={() => edit([...doc.blocks, newBlock(doc, kind)])}>+ {labels[kind]}</button>)}
        </div>
      </>}
    </>}
  </section>;
}
