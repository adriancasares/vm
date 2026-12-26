import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, Ellipsis, LayoutGridPlus } from "lucide";
import { Link, useNavigate } from "react-router";
import { StarButton } from "./Activity";
import { AccountControls, ViewerLogo } from "./LibraryHeader";
import { notebookItemPath, notebookPath, viewerPath } from "./lib/urls";
import { ContentPreview } from "./library/ContentPreview";
import { api } from "./notebook/client";
import { Icon } from "./notebook/Icon";
import { NotebookAvatar } from "./notebook/NotebookAvatar";
import { CopyLink } from "./notebook/ReleaseLinks";
import type { Route } from "./routes/+types/viewer";
import "./viewer-bar.css";

type Page = Route.ComponentProps["loaderData"];

function Pages({ page, current }: { page: Page; current: string }) {
  const [open, setOpen] = useState(false);
  if (!page.version) return null;
  const base = viewerPath(page);
  const historical = page.page === "release" && page.version !== page.latest;
  const notebook = {
    kind: "notebook" as const,
    name: page.kind === "notebook" ? page.title : page.resultsOnly ? "Source" : "Full Notebook",
    path: base + (page.kind === "notebook" ? "" : "?view=notebook"),
  };
  const results = page.items.map(item => ({ ...item, path: notebookItemPath(page, item) }));
  if (page.kind !== "notebook" && !(historical && page.kind === "artifact")) {
    results.unshift({ kind: page.kind, name: page.title, path: base });
  }
  if (!results.length) return null;
  return <>
    <button type="button" className="viewer-pages-toggle" popoverTarget="viewer-pages">
      {results.length} other {results.length === 1 ? "page" : "pages"} <Icon shape={ChevronDown} />
    </button>
    <nav id="viewer-pages" popover="auto" className="viewer-popover" aria-label="Pages"
      onToggle={e => {
        setOpen(e.newState === "open");
        if (e.newState === "open") e.currentTarget.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
      }}>
      {[notebook, ...results].map(({ kind, name, path }) => {
        const suffix = historical ? (path.includes("?") ? "&" : "?") + "version=" + page.version : "";
        const selected = path === current;
        const label = kind !== "notebook" ? kind
          : page.kind === "notebook" ? (page.resultsOnly ? "Notebook" : "Full Notebook") : undefined;
        // The source notebook borrows its release cover. Each result has its own capture.
        const source = !historical && (path === base || kind === "notebook") ? page : { id: path + suffix };
        return <Link key={path} to={path + suffix} data-kind={kind} aria-label={name}
          aria-current={selected ? "page" : undefined}
          onClick={e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            if (selected) e.preventDefault();
            e.currentTarget.closest("nav")?.hidePopover();
          }}>
          <div className="page-cover" aria-hidden="true">
            {open && <div className="cover"><ContentPreview source={source}
              item={{ kind, id: page.id, icon: path === base ? page.icon : undefined }} /></div>}
          </div>
          <span>{name}{label && <small>{label}</small>}</span>
          {selected && <Icon shape={Check} />}
        </Link>;
      })}
    </nav>
  </>;
}

function Remix({ page }: { page: Page }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remix() {
    setBusy(true);
    setError("");
    try {
      const copy = await api<{ id: string }>("publications/" + page.id + "/fork", "POST", { version: page.version });
      await navigate(notebookPath(copy.id));
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }
  return <>
    <button type="button" className="remix" disabled={busy} title="Remix in a private notebook"
      popoverTarget={page.account.user ? undefined : "viewer-sign-in"} onClick={page.account.user ? remix : undefined}>
      <Icon shape={LayoutGridPlus} /><span>{busy ? "Remixing…" : "Remix"}</span>
    </button>
    {error && <div className="viewer-popover remix-error" role="alert">
      {error} <button onClick={() => setError("")}>Dismiss</button>
    </div>}
  </>;
}

// Keep identity and sharing in the trusted host, above the sandbox.
export function ViewerBar({ page, tools, onTitle, children }: {
  page: Page; tools?: ReactNode; onTitle?: () => void; children?: ReactNode;
}) {
  const { account, version, visibility, id } = page;
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const screen = matchMedia("(max-width: 26rem)");
    const update = () => setCompact(screen.matches);
    update();
    screen.addEventListener("change", update);
    return () => screen.removeEventListener("change", update);
  }, []);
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
  const star = !item && account.user && (page.ownerId || visibility === "public") &&
    <StarButton id={id} title={title} saved={page.starred} />;
  return <header className="chrome viewer-bar">
    <ViewerLogo />
    {page.page === "artifact" && page.icon && <NotebookAvatar icon={page.icon} size={34} />}
    <div className="viewer-title">
      <div>
        {onTitle ? <button onClick={onTitle} title={title}>{title}</button> : <h1 title={title}>{title}</h1>}
        {status && <small>{status}</small>}
      </div>
      <Pages page={page} current={current} />
    </div>
    {!compact && star}
    <div className="viewer-actions">
      {!compact && tools}
      {!!version && canShare && <Remix page={page} />}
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
        {compact && (star || tools) && <div className="row">{star}{tools}</div>}
        {children}
        <nav aria-label="Models"><Link to="/library">My Library</Link><Link to="/docs">Docs</Link></nav>
        {account.user ? <AccountControls {...account} /> : <button popoverTarget="viewer-sign-in">Sign in</button>}
      </div>
      {!account.user && <div id="viewer-sign-in" className="viewer-popover" popover="auto">
        <strong>Sign in to remix</strong>
        <p>Remix creates a private notebook with a copy of the shared files and data.</p>
        <AccountControls {...account} viewer={current} />
      </div>}
    </div>
  </header>;
}
