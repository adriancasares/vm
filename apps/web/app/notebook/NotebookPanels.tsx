import { useEffect, useState, type ReactNode } from "react";
import { Panels } from "../editor/Panels";
import { FileCode, NotebookText, Network, ChartNoAxesCombined, Table2, Link2 } from "lucide";
import { DropZone, Tabs, type Side, type Tab, type Viewer } from "./Tabs";

export type ViewerToolbar = { target: HTMLElement; hidden: boolean };

export function NotebookPanels({ viewer, header, children, notice, footer, artifact, content }: {
  viewer: Viewer;
  header: ReactNode;
  children: ReactNode;
  notice?: ReactNode;
  footer?: ReactNode;
  artifact: (name: string) => boolean;
  content: (tab: Tab, toolbar?: ViewerToolbar) => ReactNode;
}) {
  const [leftTools, setLeftTools] = useState<HTMLDivElement | null>(null);
  const [rightTools, setRightTools] = useState<HTMLDivElement | null>(null);
  const { left, right, dragging, dismiss } = viewer;
  const tabbed = left.tabs.length > 1;
  const showingNotebook = left.active?.kind === "notebook";
  useEffect(() => {
    if (!right.active || dragging) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        document.querySelector(":popover-open, dialog[open], .notebook-editor.dragging")) return;
      dismiss();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [right.active, dragging, dismiss]);

  function body(tab: Tab, side: Side) {
    const tools = side === "left" ? leftTools : rightTools;
    const { kind, value } = tab;
    if (kind === "link") return <>
      <a href={value} target="_blank" rel="noopener noreferrer">Open {new URL(value).host} in browser ↗</a>
      <iframe src={value} sandbox="" referrerPolicy="no-referrer" title={value} />
    </>;
    return content(tab, tools ? { target: tools, hidden: viewer[side].active !== tab } : undefined);
  }

  function strip(side: Side) {
    return <Tabs viewer={viewer} side={side} describe={({ kind, value }) => {
      if (kind === "notebook") return [value, NotebookText];
      if (kind === "file") return [value, FileCode];
      if (kind === "graph") return [value, Network];
      if (kind === "link") return [new URL(value).host, Link2];
      return [value, artifact(value) ? ChartNoAxesCombined : Table2];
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
        {body(tab, side)}
      </div>)}
    </div>;
  }

  return <Panels initial={67} max={80} source={
    <section className="nb-source" aria-label="Notebook">
      {header}
      {tabbed && strip("left")}
      {tabbed && panels("left")}
      {dragging?.from === "right" && <DropZone viewer={viewer} />}
      {dragging?.from === "left" && !right.active && <DropZone viewer={viewer} edge />}
      {showingNotebook && notice}
      <div className="nb-page" data-notebook-scroll="" hidden={!showingNotebook}
        role={tabbed ? "tabpanel" : undefined} id={viewer.panelId(left.tabs[0])} aria-label={tabbed ? "Notebook" : undefined}>
        {children}
      </div>
      {footer}
    </section>
  } preview={right.active && <section className="nb-preview" aria-label="Content viewer">
    {strip("right")}
    {panels("right")}
    {dragging?.from === "left" && <DropZone viewer={viewer} />}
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
