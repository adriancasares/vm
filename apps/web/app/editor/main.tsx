import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";
import type { ParamSchema, ParamValue } from "@models/protocol";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";
import { playground, type Status } from "./preview.ts";
import "./editor.css";

const starters = [swing, atlas];

function Console() {
  const code = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const drafts = useRef([...starters]);
  const automatic = useRef(true);
  const [index, select] = useState(0);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [full, expand] = useState(false);
  const [params, setParams] = useState<ParamSchema[]>([]);
  const [values, setValues] = useState<Record<string, ParamValue>>({});

  function run() {
    if (editor.current) void player.current?.run(editor.current.state.doc.toString());
  }

  useEffect(() => {
    const session = playground(stage.current!, (state, message) => {
      setStatus(state);
      setError(message);
    }, (schema, next) => {
      setParams(schema);
      setValues(next);
    });
    player.current = session;
    const view = new EditorView({
      parent: code.current!, doc: drafts.current[index],
      extensions: [
        basicSetup, javascript({ jsx: true, typescript: true }), EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Model source", spellcheck: "false" }),
        EditorView.updateListener.of(event => {
          if (!event.docChanged) return;
          drafts.current[index] = event.state.doc.toString();
          session.edit(drafts.current[index], automatic.current);
        }),
      ],
    });
    editor.current = view;
    void session.run(drafts.current[index]);
    function key(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        run();
      }
      if (event.key === "Escape") expand(false);
    }
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      view.destroy();
      session.destroy();
    };
  }, [index]);

  function reset() {
    const view = editor.current!;
    if (view.state.doc.toString() !== starters[index] && !confirm("Reset this example and discard your edits?")) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: starters[index] } });
    player.current?.reset(starters[index]);
  }

  return <div className={full ? "app expanded" : "app"}>
    <header>
      <div className="brand">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="#275949" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z"/>
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z"/>
        </svg>
        Models
      </div>
      <span className="page">Playground</span>
      <select aria-label="Example" value={index} onChange={event => {
        setParams([]); setValues({}); select(Number(event.target.value));
      }}>
        <option value={0}>State swing</option>
        <option value={1}>Boundary atlas</option>
      </select>
      <div className="actions">
        <button onClick={reset}>Reset</button>
        <button className="run" onClick={run} title="Run (⌘/Ctrl + Enter)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M2 1v10l9-5Z"/></svg>
          Run
        </button>
      </div>
    </header>
    <div className="workspace">
      <section className="source" aria-label="Source editor">
        <div className="toolbar">
          <span className="file"><b>&lt;/&gt;</b> model.tsx</span>
          <label><input type="checkbox" defaultChecked onChange={event => {
            automatic.current = event.target.checked;
            if (automatic.current) run();
            else player.current?.edit(drafts.current[index], false);
          }} /> Auto-run</label>
        </div>
        <div className="code" ref={code} />
        <div className="foot"><span>TSX · React</span><span>Edits last until refresh</span></div>
      </section>
      <section className="result" aria-label="Result">
        <div className="toolbar">
          <div className="title">Preview <span role="status" className={status}>{status}</span></div>
          <div className="actions">
            {index === 0 && <a href="/swingometer" target="_blank" rel="noopener">Standalone sample ↗</a>}
            <button className="expand" onClick={() => expand(!full)}>{full ? "Show code" : "Expand"}</button>
          </div>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="stage" ref={stage} />
        {params.length > 0 && <div className="controls">
          {params.map(item => {
            const value = values[item.name] ?? item.default;
            const update = (value: ParamValue) => player.current?.set(item.name, value);
            return <label key={item.name} className={item.kind}>
              <span>{item.label || item.name}</span>
              {item.kind === "number" ? <>
                <output>{String(value)}</output>
                <input type="range" min={item.min} max={item.max} step={item.step} value={Number(value)}
                  onChange={e => update(e.target.valueAsNumber)} />
              </> : item.kind === "boolean" ?
                <input type="checkbox" checked={Boolean(value)} onChange={e => update(e.target.checked)} /> :
                <select value={String(value)} onChange={e => update(e.target.value)}>
                  {item.options.map(option => <option key={option}>{option}</option>)}
                </select>}
            </label>;
          })}
        </div>}
        <div className="foot"><strong>Model, not results</strong><span>{index === 0 ? "Synthetic data" : "Census boundaries"} · US</span></div>
      </section>
    </div>
  </div>;
}

createRoot(document.getElementById("root")!).render(<Console />);
