import { Panels } from "./Panels";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { sourceView } from "./sourceView";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { playground, type Status } from "./preview.ts";
import { Controls } from "./Controls";

interface EditorProps {
  initialSource: string;
  entry?: string;
  frameSrc?: string;
  onChange: (source: string) => void;
  heading: ReactNode;
  sourceStatus: ReactNode;
  previewLink?: ReactNode;
  resetSource?: string;
}

export function Editor({ initialSource, entry = "model.tsx", frameSrc, onChange, heading,
                         sourceStatus, previewLink, resetSource }: EditorProps) {
  const code = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof sourceView>>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const initial = useRef(initialSource);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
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
      session.edit(source, true);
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

  return <div className="model-editor">
    <header>
      <span className="brand"><img src="/favicon.svg" width="22" height="22" alt="" /></span>
      {heading}
      <span className="saved">{sourceStatus}</span>
      <div className="actions">
        {previewLink}
        {resetSource !== undefined && <button onClick={reset}>Reset</button>}
      </div>
    </header>
    <Panels initial={45} source={
      <section className="source" aria-label="Source editor">
        <div className="tabs">
          <span className="tab" title={entry}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M5.5 4 1.5 8l4 4M10.5 4l4 4-4 4"/>
            </svg>
            {entry}
          </span>
          <span role="status" className={"state " + status} title="⌘/Ctrl + Enter runs now">{status}</span>
        </div>
        <div className="code" ref={code} />
      </section>
    } preview={
      <section className="result" aria-label="Preview">
        {error && <div className="error" role="alert">{error}</div>}
        <div className="stage" ref={stage} style={{ opacity: params ? 1 : 0 }} />
        <Controls params={params ?? []} values={values} onChange={(name, value) => player.current?.set(name, value)} />
      </section>
    } />
  </div>;
}
