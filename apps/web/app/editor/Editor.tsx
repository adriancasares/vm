import { DatasetPicker } from "./DatasetPicker";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { playground, type Status } from "./preview.ts";
import { Controls } from "./Controls";

interface EditorProps {
  initialSource: string;
  allowInput?: boolean;
  entry?: string;
  frameSrc?: string;
  onChange: (source: string) => void;
  heading: ReactNode;
  actions?: (capture: () => Promise<Blob>) => ReactNode;
  renderSource?: (pane: {
    replace: (source: string) => void;
    attached: boolean;
    autoRun: ReactNode;
    children: ReactNode;
  }) => ReactNode;
  sourceStatus: ReactNode;
  previewLink?: ReactNode;
  previewInfo: ReactNode;
  resetSource?: string;
}

export function Editor({ allowInput, initialSource, entry = "model.tsx", frameSrc, onChange, heading, actions,
                         renderSource, sourceStatus, previewLink, previewInfo, resetSource }: EditorProps) {
  const code = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const initial = useRef(initialSource);
  const automatic = useRef(true);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [attached, setAttached] = useState(false);
  const [full, expand] = useState(false);
  // The first schema (even an empty one) commits the controls and preview together.
  const [params, setParams] = useState<ParamSchema[]>();
  const [values, setValues] = useState<Record<string, ParamValue>>({});

  function run() {
    if (editor.current) void player.current?.run(editor.current.state.doc.toString());
  }

  useEffect(() => {
    if (status === "Live") return player.current?.shown();
  }, [status]);

  useEffect(() => {
    const session = playground(stage.current!, (state, message) => {
      setStatus(state);
      setError(message);
    }, (schema, next) => {
      setParams(schema);
      setValues(next);
    }, frameSrc, entry);
    player.current = session;
    const view = new EditorView({
      parent: code.current!, doc: initial.current,
      extensions: [
        basicSetup, javascript({ jsx: true, typescript: true }), EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Model source", spellcheck: "false" }),
        EditorView.updateListener.of(event => {
          if (!event.docChanged) return;
          const source = event.state.doc.toString();
          onChange(source);
          session.edit(source, automatic.current);
        }),
      ],
    });
    editor.current = view;
    if (initial.current.trim()) void session.run(initial.current);
    else setStatus("Editing");
    function key(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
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
  }, [frameSrc, entry, onChange]);

  function reset() {
    if (resetSource === undefined) return;
    const view = editor.current!;
    if (view.state.doc.toString() !== resetSource && !confirm("Reset this example and discard your edits?")) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: resetSource } });
    player.current?.reset(resetSource);
  }

  const autoRun = <label><input type="checkbox" defaultChecked onChange={event => {
    automatic.current = event.target.checked;
    if (automatic.current) run();
    else player.current?.edit(editor.current!.state.doc.toString(), false);
  }} /> Auto-run</label>;
  const file = <>
    {(allowInput || attached) && <DatasetPicker onSelect={id => {
      setAttached(!!id);
      player.current?.selectInput(id, editor.current!.state.doc.toString());
    }} />}
    <div className="code" ref={code} />
  </>;

  return <div className={full ? "model-editor expanded" : "model-editor"}>
    <header>
      <div className="brand">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="#275949" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z"/>
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z"/>
        </svg>
        Models
      </div>
      {heading}
      <div className="actions">
        {resetSource !== undefined && <button onClick={reset}>Reset</button>}
        {actions?.(() => player.current!.capture())}
        <button className="run" onClick={run} title="Run (⌘/Ctrl + Enter)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M2 1v10l9-5Z"/></svg>
          Run
        </button>
      </div>
    </header>
    <div className="workspace">
      <section className="source" aria-label="Source editor">
        {renderSource ? renderSource({
          attached, autoRun, children: file,
          replace(source) {
            const view = editor.current!;
            view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } });
          },
        }) : <>
          <div className="toolbar">
            <span className="file"><b>&lt;/&gt;</b> {entry}</span>
            {autoRun}
          </div>
          {file}
        </>}
        <div className="foot"><span>React</span><span>{sourceStatus}</span></div>
      </section>
      <section className="result" aria-label="Result">
        <div className="toolbar">
          <div className="title">Preview <span role="status" className={status}>{status}</span></div>
          <div className="actions">
            {previewLink}
            <button className="expand" onClick={() => expand(!full)}>{full ? "Show code" : "Expand"}</button>
          </div>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="stage" ref={stage} style={{ opacity: params ? 1 : 0 }} />
        <Controls params={params ?? []} values={values} onChange={(name, value) => player.current?.set(name, value)} />
        <div className="foot"><strong>Model, not results</strong><span>{previewInfo}</span></div>
      </section>
    </div>
  </div>;
}
