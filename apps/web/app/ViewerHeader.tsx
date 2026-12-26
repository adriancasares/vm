import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Ellipsis, Laptop } from "lucide";
import { Link } from "react-router";
import { ViewerLogo } from "./LibraryHeader";
import { ContentPreview } from "./library/ContentPreview";
import { Icon } from "./notebook/Icon";
import type { CliDestination } from "@models/protocol";
import "./viewer-bar.css";

export interface PageLink {
  id: string;
  kind: CliDestination["kind"];
  name: string;
  path: string;
  label?: string;
  local?: boolean;
  icon?: CliDestination["icon"];
  source?: { id: string; thumbnail?: string };
}

function Pages({ pages, current }: { pages: PageLink[]; current: string }) {
  const [open, setOpen] = useState(false);
  const count = pages.length - 1;
  if (count < 1) return null;
  return <>
    <button type="button" className="viewer-pages-toggle" popoverTarget="viewer-pages">
      {count} other {count === 1 ? "page" : "pages"} <Icon shape={ChevronDown} />
    </button>
    <nav id="viewer-pages" popover="auto" className="viewer-popover" aria-label="Pages"
      onBeforeToggle={e => setOpen(e.newState === "open")}
      onToggle={e => {
        if (e.newState === "open") e.currentTarget.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
      }}>
      {pages.map(({ id, kind, name, path, label, source, icon, local }) => {
        const selected = path === current;
        return <Link key={path} to={path} data-kind={kind} aria-label={name} aria-description={label}
          aria-current={selected ? "page" : undefined}
          onClick={selected ? e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            e.currentTarget.closest("nav")?.hidePopover();
          } : undefined}>
          <div className="page-cover" aria-hidden="true">
            {local ? <span className="page-local"><Icon shape={Laptop} /></span> : open &&
              <div className="cover"><ContentPreview source={source} item={{ kind, id, icon }} /></div>}
          </div>
          <span>{name}{label && <small>{label}</small>}</span>
          {selected && <Icon shape={Check} />}
        </Link>;
      })}
    </nav>
  </>;
}

export function ViewerHeader({ title, onTitle, status, avatar, pages, current, besideTitle, actions, options, children }: {
  title: string; onTitle?: () => void; status?: ReactNode; avatar?: ReactNode;
  pages: PageLink[]; current: string; besideTitle?: ReactNode;
  actions: ReactNode; options: ReactNode; children: ReactNode;
}) {
  return <header className="chrome viewer-bar">
    <ViewerLogo />
    {avatar}
    <div className="viewer-title">
      <div>
        {onTitle ? <button onClick={onTitle} title={title}>{title}</button> : <h1 title={title}>{title}</h1>}
        {status && <small>{status}</small>}
      </div>
      <Pages pages={pages} current={current} />
    </div>
    {besideTitle}
    <div className="viewer-actions">
      {actions}
      <button className="viewer-more" popoverTarget="viewer-options" title="More" aria-label="More">
        <Icon shape={Ellipsis} />
      </button>
      <div id="viewer-options" popover="auto" className="viewer-popover">
        {options}
        <nav aria-label="Models"><Link to="/library">My Library</Link><Link to="/docs">Docs</Link></nav>
        {children}
      </div>
    </div>
  </header>;
}
