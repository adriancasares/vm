import type { ReactNode } from "react";
import { ChevronDown, Ellipsis } from "lucide";
import { Link } from "react-router";
import { StarButton } from "./Activity";
import { AccountControls, ViewerLogo } from "./LibraryHeader";
import { notebookItemPath, viewerPath } from "./lib/urls";
import { Icon } from "./notebook/Icon";
import { NotebookAvatar } from "./notebook/NotebookAvatar";
import { CopyLink, releaseIcons } from "./notebook/ReleaseLinks";
import type { Route } from "./routes/+types/viewer";
import "./viewer-bar.css";

type Page = Route.ComponentProps["loaderData"];

function OtherPages({ page, current }: { page: Page; current: string }) {
  if (!page.version) return null;
  const base = viewerPath(page);
  const historical = page.page === "release" && page.version !== page.latest;
  const pages = [{
    kind: "notebook" as const,
    name: page.kind === "notebook" ? page.title : page.resultsOnly ? "Source" : "Notebook",
    path: base + (page.kind === "notebook" ? "" : "?view=notebook"),
  }];
  const results = page.items.map(item => ({ ...item, path: notebookItemPath(page, item) }));
  if (page.kind !== "notebook" && !(historical && page.kind === "artifact")) {
    results.unshift({ kind: page.kind, name: page.title, path: base });
  }
  const others = [...pages, ...results].filter(p => p.path !== current);
  if (!others.length) return null;
  return <>
    <button className="other-pages" popoverTarget="viewer-pages">
      {others.length} other {others.length === 1 ? "page" : "pages"} <Icon shape={ChevronDown} />
    </button>
    <nav id="viewer-pages" popover="auto" className="viewer-popover" aria-label="Other pages">
      {others.map(({ kind, name, path }) => {
        const suffix = historical ? (path.includes("?") ? "&" : "?") + "version=" + page.version : "";
        return <Link key={path} to={path + suffix} data-kind={kind}>
          <Icon shape={releaseIcons[kind]} /><span>{name}</span>
          {name.toLowerCase() !== kind && <small>{kind}</small>}
        </Link>;
      })}
    </nav>
  </>;
}

// Keep identity and sharing in the trusted host, above the sandbox.
export function ViewerBar({ page, tools, onTitle, children }: {
  page: Page; tools?: ReactNode; onTitle?: () => void; children?: ReactNode;
}) {
  const { account, version, visibility, id } = page;
  const release = page.page === "release" ? page : undefined;
  const item = release?.item;
  const title = item?.name ?? page.title;
  const kind = item?.kind ?? page.kind;
  const historical = release && version !== release.latest;
  const draft = page.page === "artifact" && page.isDraft;
  const source = !!onTitle && page.kind !== "notebook";
  const current = item ? notebookItemPath(page, item) : viewerPath(page) + (source ? "?view=notebook" : "");
  const canShare = page.page === "artifact" ? !draft && !!page.hash : !historical;
  const status = draft ? "Private draft" : historical ? "Viewing v" + version : "";
  return <header className="chrome viewer-bar">
    <ViewerLogo />
    {page.page === "artifact" && page.icon && <NotebookAvatar icon={page.icon} size={34} />}
    <div className="viewer-title">
      <div>
        {onTitle ? <button onClick={onTitle} title={title}>{title}</button> : <h1 title={title}>{title}</h1>}
        {status && <small>{status}</small>}
      </div>
      <OtherPages page={page} current={current} />
    </div>
    {!item && account.user && (page.ownerId || visibility === "public") &&
      <StarButton id={id} title={title} saved={page.starred} />}
    <div className="viewer-actions">
      {tools}
      {canShare && <CopyLink path={current} label={item ? kind + " " + title : source ? "source" : kind} />}
      <button className="viewer-more" popoverTarget="viewer-options" title="More" aria-label="More">
        <Icon shape={Ellipsis} />
      </button>
      <div id="viewer-options" popover="auto" className="viewer-popover">
        <div className="viewer-meta">
          <strong>{title}</strong>
          <span>{kind}{!!version && " · v" + version} · {visibility}</span>
          {!!version && !item && <span>{page.resultsOnly || release?.sharing === "final" ? "Results only" : "Full notebook"}</span>}
        </div>
        {children}
        <nav aria-label="Models"><Link to="/library">My Library</Link><Link to="/docs">Docs</Link></nav>
        <AccountControls {...account} />
      </div>
    </div>
  </header>;
}
