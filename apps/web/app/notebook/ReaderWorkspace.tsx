import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, Network } from "lucide";
import { resolveFile } from "@models/notebook";
import type { NotebookFiles } from "@models/protocol";
import { Files, ReadFile } from "./Files";
import { Icon } from "./Icon";
import { NotebookAvatar, notebookIcon } from "./NotebookAvatar";
import { ExecutionGraph, NotebookPanels, type GraphStep } from "./NotebookPanels";
import { ArtifactView, type PreviewResult } from "./Output";
import { Prose } from "./Prose";
import { useViewer, type Viewer } from "./Tabs";
import "./workspace.css";
import "./document.css";

export interface ReadStep extends GraphStep {
  file?: string;
  preview?: (report: (result: PreviewResult) => void) => ReactNode;
}

export const ReaderContext = createContext<{
  viewer: Viewer; steps: ReadStep[]; source: NotebookFiles; states: Record<string, PreviewResult["state"]>;
} | null>(null);

export function ReaderWorkspace({ id, title, source, steps, table, tools, renderHeader, heading, children, local }: {
  id: string; title: string; source: NotebookFiles; steps: ReadStep[]; table: (key: string) => ReactNode;
  renderHeader?: (controls: ReactNode, onTitle: () => void) => ReactNode;
  tools?: ReactNode; heading?: ReactNode; children: ReactNode; local?: boolean;
}) {
  const viewer = useViewer(steps.find(step => step.preview)?.id);
  const [states, setStates] = useState<Record<string, PreviewResult["state"]>>({});
  const find = (name: string) => steps.find(step => step.id === name.split(".")[0]);
  const workspace = useRef<HTMLDivElement>(null);
  function showNotebook() {
    viewer.open("notebook", "Notebook");
    workspace.current?.querySelector(".nb-page")?.scrollTo(0, 0);
  }
  const menu = renderHeader ? "viewer-options" : undefined;
  const controls = <>
    {Object.keys(source.files).length > 0 && <Files source={source} viewer={viewer} parentPopover={menu} />}
    <button type="button" onClick={() => viewer.open("graph", "Graph")} title="Execution graph" aria-label="Execution graph"
      popoverTarget={menu} popoverTargetAction={menu && "hide"}>
      <Icon shape={Network} />{menu && "Execution graph"}
    </button>
  </>;
  const header = !renderHeader && <header className="nb-head nb-tools">
    <Link className="nb-back" to="/library" aria-label="My Library" title="Back to My Library">
      <Icon shape={ArrowLeft} /><img src="/favicon.svg" alt="" width="24" height="24" />
    </Link>
    <button type="button" className="nb-caption" onClick={showNotebook}><span>{title}</span></button>
    {controls}
    {tools}
  </header>;
  return <div className="nb-work nb-reader" ref={workspace}>
    {renderHeader?.(<div className="nb-head nb-tools">{controls}</div>, showNotebook)}
    <NotebookPanels header={header} viewer={viewer} artifact={name => !!find(name)?.preview}
      content={({ kind, value }, toolbar) => {
        if (kind === "file") return <ReadFile file={value} source={source} />;
        if (kind === "graph") return <ExecutionGraph title={local ? "Notebook dependencies" : undefined}
          steps={steps.map(step => ({ ...step, details: <button type="button" className="nd-link"
            onClick={() => viewer.inspect(step.id)}>Open results</button> }))} />;
        const step = find(value);
        if (step?.preview) return <ArtifactView toolbar={toolbar} data={step.inputs[0] && table(step.inputs[0])}>
          {step.preview(result => setStates(prev => prev[value] === result.state ? prev : { ...prev, [value]: result.state }))}
        </ArtifactView>;
        if (step && value === step.id && step.outputs.length) return step.outputs.map(table);
        return table(value);
      }}>
      <ReaderContext.Provider value={{ viewer, steps, source, states }}>
        <div className="nd notebook-reader">
          <header className="nb-heading">
            <div className="nb-avatar"><NotebookAvatar icon={notebookIcon(id)} size={64} /></div>
            <h1>{title}</h1>
            {heading}
          </header>
          <div className="notebook-editor"><div className="tiptap">{children}</div></div>
        </div>
      </ReaderContext.Provider>
    </NotebookPanels>
  </div>;
}

export function ReaderProse({ content, pageTitle }: { content: string; pageTitle?: string }) {
  const { viewer, source } = useContext(ReaderContext)!;
  return <Prose content={content} pageTitle={pageTitle} flat follow={href => {
    if (/^https?:\/\//i.test(href)) {
      try { viewer.open("link", new URL(href).href); } catch { /* Ignore invalid URLs. */ }
      return;
    }
    try {
      const file = resolveFile(source.entry, href);
      if (Object.hasOwn(source.files, file)) viewer.openFile(file);
    } catch { /* Only files already in this notebook may be opened. */ }
  }} />;
}
