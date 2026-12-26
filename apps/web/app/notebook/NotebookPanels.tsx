import { useEffect, useState, type ReactNode } from "react";
import { Panels } from "../editor/Panels";
import { ArrowLeft, FileCode, Link2, Network, X } from "lucide";
import { Icon } from "./Icon";
import type { View, Viewer } from "./useViewer";

export type ViewerToolbar = { target: HTMLElement; hidden: boolean };

export function NotebookPanels({ viewer, header, children, notice, footer, content }: {
  viewer: Viewer;
  header: ReactNode;
  children: ReactNode;
  notice?: ReactNode;
  footer?: ReactNode;
  content: (view: View, toolbar?: ViewerToolbar) => ReactNode;
}) {
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const { active, result, detail, dismiss } = viewer;
  useEffect(() => {
    if (!active) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        document.querySelector(":popover-open, dialog[open], .notebook-editor.dragging")) return;
      dismiss();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [active, dismiss]);

  const name = active?.kind === "link" ? new URL(active.value).host : active?.value;
  const close = <button type="button" aria-label={"Close " + name} title="Close viewer (Esc)" onClick={dismiss}>
    <Icon shape={X} />
  </button>;
  return <Panels initial={67} max={80} source={
    <section className="nb-source" aria-label="Notebook">
      {header}
      {notice}
      <div className="nb-page" data-notebook-scroll="">{children}</div>
      {footer}
    </section>
  } preview={active && <section className="nb-preview" aria-label="Content viewer">
    {detail && <div className="nb-strip nb-context">
      {result && <button type="button" aria-label="Back to results" title="Back to results"
        onClick={viewer.back}><Icon shape={ArrowLeft} /></button>}
      <div className="nb-context-name" title={name}>
        <Icon shape={detail.kind === "file" ? FileCode : detail.kind === "link" ? Link2 : Network} /><span>{name}</span>
      </div>
      {close}
    </div>}
    {result && <div className="nb-strip nb-result-tools" hidden={!!detail}>
      <div className="nb-viewer-tools" ref={setTools} />
      {close}
    </div>}
    <div className="nb-viewer-frame">
      {result && <div className="nb-output" role="group" aria-label={result.value} key={result.value} hidden={!!detail}>
        {content(result, tools ? { target: tools, hidden: !!detail } : undefined)}
      </div>}
      {detail && <div className={detail.kind === "file" ? "nb-file" : "nb-output"}
        role="group" aria-label={detail.value} key={detail.kind + ":" + detail.value}>
        {detail.kind === "link" ? <>
          <a href={detail.value} target="_blank" rel="noopener noreferrer">Open {name} in browser ↗</a>
          <iframe src={detail.value} sandbox="" referrerPolicy="no-referrer" title={detail.value} />
        </> : content(detail)}
      </div>}
    </div>
  </section>} />;
}

export interface GraphStep {
  id: string;
  language: string;
  inputs: string[];
  outputs: string[];
  details?: ReactNode;
}

export function ExecutionGraph({ steps, title = "Execution order" }: { steps: GraphStep[]; title?: string }) {
  return <div className="nd">
    <h2>{title}</h2>
    {!steps.length && <p>No executable blocks.</p>}
    <ol className="nd-graph">
      {steps.map(step => <li key={step.id}>
        <div>{step.inputs.map((input, i) => <code key={i}>{input}</code>)}
          {!step.inputs.length && <span className="muted">No inputs</span>}</div>
        <span aria-hidden="true">→</span>
        <div><strong>{step.id}</strong> <small>{step.language.toUpperCase()}</small>{step.details}</div>
        <span aria-hidden="true">→</span>
        <div>{step.outputs.length ? step.outputs.map(out => <code key={out}>{out}</code>) : <code>Preview</code>}</div>
      </li>)}
    </ol>
  </div>;
}
