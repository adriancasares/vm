import type { ReactNode } from "react";
import { BadgeCheck, Laptop, Play, Upload } from "lucide";
import { ViewerHeader, type PageLink } from "../ViewerHeader";
import { localNotebookPath, viewerPath } from "../lib/urls";
import { Icon } from "../notebook/Icon";
import { localPage } from "../pageLinks";

export interface LocalBarProps {
  project: string;
  pages: PageLink[];
  account: ReactNode;
  title: string;
  entry?: string;
  block?: string;
  kind?: "artifact" | "dataset";
  disabled: boolean;
  onTitle?: () => void;
  run?: () => void;
  verify?: () => void;
  publish?: () => void;
  tools?: ReactNode;
  saved?: ReactNode;
}

export function LocalBar({ project, pages, account, title, entry, block, kind, disabled, onTitle, run, verify, publish, tools, saved }: LocalBarProps) {
  const base = localNotebookPath(project);
  const current = block ? base + "/" + block : base;
  const notebook = localPage(project, title);
  if (!entry) notebook.label = "Preview on your computer";
  const links = [notebook];
  if (block) links.push({ kind: kind ?? "dataset", name: block, path: current, id: project.slice(-12), local: true });
  const runLabel = block ? "Run" : "Run all";
  return <ViewerHeader title={block ?? title} onTitle={onTitle} pages={[...links, ...pages]} current={current}
    besideTitle={<span className="local-indicator" title="Local notebook on this computer"><Icon shape={Laptop} />Local</span>}
    actions={<>
      {saved}
      {run && <button className="viewer-secondary" disabled={disabled} onClick={() => run()} title={runLabel}>
        <Icon shape={Play} /><span>{runLabel}</span>
      </button>}
      {publish && <button className="primary viewer-publish" disabled={disabled} onClick={publish} title="Publish">
        <Icon shape={Upload} /><span>Publish</span>
      </button>}
    </>}
    options={<>
      <div className="viewer-meta"><strong>{title}</strong><span className="local-entry">{entry ?? "Local notebook"}</span></div>
      {tools}
      {verify && <button disabled={disabled} onClick={verify} popoverTarget="viewer-options" popoverTargetAction="hide"
        title="Run all and repeat in a clean directory to verify results"><Icon shape={BadgeCheck} />Verify</button>}
    </>}>
    {account}
  </ViewerHeader>;
}
