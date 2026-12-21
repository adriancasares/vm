import { useEffect, useRef } from "react";
import { sourceView } from "../editor/sourceView";
import type { Status } from "../editor/preview";

export default function SourcePane({ draft, original, onChange, status, error }: {
  draft: string;
  original: string;
  onChange: (source: string) => void;
  status: Status;
  error?: string;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof sourceView>>(null);
  const initial = useRef(draft);

  useEffect(() => {
    const view = sourceView(parent.current!, initial.current, onChange);
    editor.current = view;
    view.focus();
    return () => view.destroy();
  }, [onChange]);

  function reset() {
    const view = editor.current!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: original } });
    view.focus();
  }

  return <>
    <div className="component-code" ref={parent} />
    {error && <div className="error" role="alert">{error}</div>}
    <div className="component-status">
      <span role="status">{status}</span>
      <span>Edits last until refresh</span>
      <button onClick={reset} disabled={draft === original}>Reset</button>
    </div>
  </>;
}
