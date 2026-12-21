import { DatasetPicker } from "./DatasetPicker";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { sourceView } from "./sourceView";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { playground, type Status } from "./preview.ts";
import { Controls } from "./Controls";

export interface EditorPane {
  /** Captures the preview as an image, for publication cards. */
  capture: () => Promise<Blob>;
  /** Replaces the whole document as one undoable edit. */
  replace: (source: string) => void;
  /** Whether a private input file is connected to the preview. */
  attached: boolean;
}

interface EditorProps {
  initialSource: string;
  allowInput?: boolean;
  entry?: string;
  frameSrc?: string;
  onChange: (source: string) => void;
  heading: ReactNode;
  /** Top bar actions, right-aligned. */
  actions?: (pane: EditorPane) => ReactNode;
  sourceStatus: ReactNode;
  previewLink?: ReactNode;
  previewInfo: ReactNode;
  resetSource?: string;
}

export function Editor({ allowInput, initialSource, entry = "model.tsx", frameSrc, onChange, heading, actions,
                         sourceStatus, previewLink, previewInfo, resetSource }: EditorProps) {
  const code = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof sourceView>>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const initial = useRef(initialSource);
  const automatic = useRef(true);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [attached, setAttached] = useState(false);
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
    const view = sourceView(code.current!, initial.current, source => {
      onChange(source);
      session.edit(source, automatic.current);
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

  const pane: EditorPane = {
    attached,
    capture: () => player.current!.capture(),
    replace(source) {
      const view = editor.current!;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } });
    },
  };

  return <div className="model-editor">
    <header>
      <div className="brand">
        <svg width="20" height="20" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="#4f9a7a" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z"/>
          <path fill="#a6d3b4" d="m10 3 8 5v17l-8-5z"/>
        </svg>
        <span>Models</span>
      </div>
      {heading}
      <div className="actions">
        {previewLink}
        {resetSource !== undefined && <button onClick={reset}>Reset</button>}
        {actions?.(pane)}
      </div>
    </header>
    <div className="workspace">
      <section className="source" aria-label="Source editor">
        <div className="tabs">
          <span className="tab" title={entry}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M5.5 4 1.5 8l4 4M10.5 4l4 4-4 4"/>
            </svg>
            {entry}
          </span>
        </div>
        {(allowInput || attached) && <DatasetPicker onSelect={id => {
          setAttached(!!id);
          player.current?.selectInput(id, editor.current!.state.doc.toString());
        }} />}
        <div className="code" ref={code} />
      </section>
      <section className="result" aria-label="Preview">
        {error && <div className="error" role="alert">{error}</div>}
        <div className="stage" ref={stage} style={{ opacity: params ? 1 : 0 }} />
        <Controls params={params ?? []} values={values} onChange={(name, value) => player.current?.set(name, value)} />
      </section>
    </div>
    <footer className="statusbar">
      <span role="status" className={"state " + status}>{status}</span>
      <span>{sourceStatus}</span>
      <span className="spacer" />
      <label title="Run the preview as you type">
        <input type="checkbox" defaultChecked onChange={event => {
          automatic.current = event.target.checked;
          if (automatic.current) run();
          else player.current?.edit(editor.current!.state.doc.toString(), false);
        }} /> Auto-run
      </label>
      <span className="hint"><kbd>⌘↵</kbd> Run</span>
      <span className="info">{previewInfo}</span>
    </footer>
  </div>;
}
