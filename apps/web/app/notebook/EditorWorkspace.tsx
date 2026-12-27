import { useEffect, useRef, type ReactNode } from "react";
import { useBlocker } from "react-router";
import { Document, type DocumentProps } from "./Document";
import type { useDraft } from "./draft";
import { NotebookTools } from "./Files";

type Props = Omit<DocumentProps, "header" | "heading" | "quick"> & {
  draft: ReturnType<typeof useDraft>;
  title: string;
  setTitle: (value: string) => void;
  avatar: ReactNode;
  children: ReactNode;
  notices: ReactNode;
  renderHeader: (tools: ReactNode, onTitle: () => void) => ReactNode;
};

export function EditorWorkspace({ draft, title, setTitle, avatar, children,
  notices, renderHeader, ...document }: Props) {
  const { source, viewer } = document;
  const { saved, save, conflict } = draft;
  const quick = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const blocker = useBlocker(draft.dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    const leave = blocker;
    function ask() {
      if (confirm("Discard unsaved notebook changes and leave?")) leave.proceed();
      else leave.reset();
    }
    if (conflict) ask();
    else save().then(() => leave.proceed(), ask);
  }, [blocker]);
  const editTitle = () => requestAnimationFrame(() => titleField.current?.focus());
  const extra = <>
    <div className="notebook-editor nb-edit">
      <div className="quick" ref={quick} onClick={e => {
        if ((e.target as Element).closest("button")) e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
      }} />
    </div>
    {children}
  </>;
  const header = <>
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
    {renderHeader(<>
      <div className="nb-head nb-tools"><NotebookTools source={source} viewer={viewer} parentPopover="viewer-options" /></div>
      {extra}
    </>, editTitle)}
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
