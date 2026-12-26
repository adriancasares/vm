import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Link, useBlocker } from "react-router";
import { ArrowLeft, Ellipsis, Play } from "lucide";
import { Document, type DocumentProps } from "./Document";
import type { useDraft } from "./draft";
import { NotebookTools } from "./Files";
import { Icon } from "./Icon";

type Props = Omit<DocumentProps, "header" | "heading" | "quick"> & {
  draft: ReturnType<typeof useDraft>;
  title: string;
  setTitle: (value: string) => void;
  avatar: ReactNode;
  identity?: ReactNode;
  publishing?: ReactNode;
  tools?: ReactNode;
  runLabel?: "Run all" | "Show artifact" | "Connect compute" | "How to run locally" | null;
  options?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  notices: ReactNode;
  localHeader?: (tools: ReactNode, onTitle: () => void, saved: ReactNode) => ReactNode;
};

/** The storage backend supplies permissions, results and its own options. */
export function EditorWorkspace({ draft, title, setTitle, avatar, identity, publishing, tools, options, children,
  notices, localHeader, runLabel = "Run all", ...document }: Props) {
  const { source, onChange, viewer, running, onRun } = document;
  const { saved, save, dirty, conflict } = draft;
  const quick = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const leave = blocker;
    function ask() {
      if (confirm("Discard unsaved notebook changes and leave?")) leave.proceed();
      else leave.reset();
    }
    if (conflict) ask();
    else save(true).then(() => leave.proceed(), ask);
  }, [blocker]);
  const editTitle = () => requestAnimationFrame(() => titleField.current?.focus());
  const saveStatus = dirty && draft.error && !conflict
    ? <button className="nb-save" type="button" disabled={draft.saving} title="Try saving again (⌘/Ctrl + S)"
      onClick={() => { save().catch(() => {}); }}>Save</button>
    : <span className="muted nb-saved" data-unsaved={(dirty && conflict) || undefined}>
      {!dirty ? localHeader ? "Saved locally" : "Saved" : conflict ? "Not saved" : "Saving…"}</span>;
  const extra = <>
    <div className="notebook-editor nb-edit">
      <div className="quick" ref={quick} onClick={e => {
        if ((e.target as Element).closest("button")) e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
      }} />
    </div>
    {children}
  </>;
  const header = <>
    {!localHeader && <>
      <header className="nb-head nb-tools">
        <Link className="nb-back" to="/library" aria-label="My Library" title="Back to My Library">
          <Icon shape={ArrowLeft} /><img src="/favicon.svg" alt="" width="24" height="24" />
        </Link>
        <button type="button" className="nb-caption" title="Edit title" onClick={editTitle}><span>{title.trim() || saved.title}</span></button>
        {identity}
        {saveStatus}
        {publishing}
        <NotebookTools source={source} onChange={onChange} viewer={viewer} />
        {tools}
        {onRun && runLabel && <button type="button" className={runLabel === "Run all" || runLabel === "Show artifact" ? "primary" : undefined}
          disabled={running} onClick={() => onRun()}>
          {runLabel === "Run all" && <Icon shape={Play} />}{runLabel}
        </button>}
        <button type="button" className="nb-more" aria-label="Notebook options" title="Notebook options"
          popoverTarget="notebook-options"><Icon shape={Ellipsis} /></button>
      </header>
      <div className="nb-options" ref={options} id="notebook-options" popover="auto">
        {extra}
      </div>
    </>}
    {notices}
    {draft.error && !conflict && <p role="alert">{draft.error}</p>}
  </>;

  return <article className="nb-work" onKeyDown={event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save().catch(() => {});
    }
  }}>
    <title>{(title.trim() || saved.title) + " · Models"}</title>
    {localHeader?.(<>
      <div className="nb-head nb-tools"><NotebookTools source={source} viewer={viewer} parentPopover="viewer-options" /></div>
      {extra}
    </>, editTitle, saveStatus)}
    <Document {...document} quick={quick} header={header}
      heading={<header className="nb-heading">
        {avatar}
        <h1 aria-label={title || saved.title} data-title={title || "Untitled notebook"}>
          <textarea ref={titleField} rows={1} className="nb-title" value={title} aria-label="Notebook title" maxLength={200}
            placeholder="Untitled notebook" onChange={e => setTitle(e.target.value.replace(/[\r\n]+/g, " "))}
            onBlur={() => { if (!title.trim()) setTitle(saved.title); }}
            onKeyDown={e => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.currentTarget.closest(".nb-page")?.querySelector<HTMLElement>(".tiptap")?.focus();
            }} />
        </h1>
      </header>} />
  </article>;
}
