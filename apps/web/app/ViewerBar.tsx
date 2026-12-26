import type { ReactNode } from "react";
import { Ellipsis, Link2 } from "lucide";
import { Link } from "react-router";
import { StarButton } from "./Activity";
import { AccountControls, Wordmark } from "./LibraryHeader";
import { notebookItemPath, viewerPath } from "./lib/urls";
import { Icon } from "./notebook/Icon";
import { NotebookAvatar } from "./notebook/NotebookAvatar";
import { CopyLink, ReleaseLinks, releaseIcons } from "./notebook/ReleaseLinks";
import type { Route } from "./routes/+types/viewer";
import "./viewer-bar.css";

type Page = Route.ComponentProps["loaderData"];

function Share({ page, reading }: { page: Page; reading: boolean }) {
  const path = viewerPath(page);
  if (page.page === "artifact") {
    return !page.isDraft && page.hash && <CopyLink path={path} label="artifact" />;
  }
  if (page.version !== page.latest) return null;
  if (page.item) return <CopyLink path={notebookItemPath(page, page.item)} label={page.item.kind + " " + page.item.name} />;
  if (page.kind === "notebook" && page.items.length) return <>
    <button className="share-links" popoverTarget="viewer-links" aria-label="Share links">
      <Icon shape={Link2} /><span>Share links</span>
    </button>
    <div id="viewer-links" popover="auto" className="viewer-popover">
      <ReleaseLinks release={page} items={page.items} />
    </div>
  </>;
  const source = reading && page.kind !== "notebook";
  return <CopyLink path={path + (source ? "?view=notebook" : "")} label={source ? "source" : page.kind} />;
}

function RelatedView({ page, reading }: { page: Page; reading: boolean }) {
  if (!page.version) return null;
  if (page.page === "release") {
    if (page.item) {
      const back = viewerPath(page) + (page.version === page.latest ? "" : "?version=" + page.version);
      return <Link to={back} aria-label={"View notebook " + page.title} title={page.title}>
        <Icon shape={releaseIcons.notebook} /><span>View notebook</span>
      </Link>;
    }
    if (page.kind === "notebook" || page.version !== page.latest) return null;
    if (reading) return <Link to={viewerPath(page)} title={"Open " + page.kind}>
      <Icon shape={releaseIcons[page.kind]} /><span>Open {page.kind}</span>
    </Link>;
  }
  const label = page.resultsOnly ? "View source" : "View notebook";
  return <Link to="?view=notebook" title={label}><Icon shape={releaseIcons.notebook} /><span>{label}</span></Link>;
}

// Keep identity, sharing and the model disclaimer in the trusted host, above the sandbox.
export function ViewerBar({ page, tools, onTitle, children }: {
  page: Page; tools?: ReactNode; onTitle?: () => void; children?: ReactNode;
}) {
  const { account, version, visibility, id } = page;
  const release = page.page === "release" ? page : undefined;
  const item = release?.item;
  const title = item?.name ?? page.title;
  const kind = item?.kind ?? release?.kind ?? "artifact";
  const historical = release && version !== release.latest;
  const draft = page.page === "artifact" && page.isDraft;
  const reading = !!onTitle;
  const status = [
    draft ? "Private draft" : historical ? "Viewing v" + version : "",
    kind === "artifact" && !reading && "Model, not results",
  ].filter(Boolean).join(" · ");
  return <header className="chrome viewer-bar">
    <Wordmark />
    {page.page === "artifact" && page.icon && <NotebookAvatar icon={page.icon} size={34} />}
    <div className="viewer-title">
      {onTitle ? <button onClick={onTitle} title={title}>{title}</button> : <h1 title={title}>{title}</h1>}
      {status && <small>{status}</small>}
    </div>
    {!item && account.user && (page.ownerId || visibility === "public") &&
      <StarButton id={id} title={title} saved={page.starred} />}
    <div className="viewer-actions">
      {tools}
      <RelatedView page={page} reading={reading} />
      <Share page={page} reading={reading} />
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
