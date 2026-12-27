import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, Download, LayoutGridPlus, Pencil, Terminal } from "lucide";
import { Link, useNavigate } from "react-router";
import { StarButton } from "./Activity";
import { AccountControls } from "./LibraryHeader";
import { archivePath, editorPath, localNotebookPath, notebookItemPath, notebookPath, viewerPath } from "./lib/urls";
import { localPage, releasePages, usePublishedPages, versioned } from "./pageLinks";
import { ViewerHeader } from "./ViewerHeader";
import { copies } from "./preview/receipts";
import { api } from "./notebook/client";
import { Icon } from "./notebook/Icon";
import { NotebookAvatar } from "./notebook/NotebookAvatar";
import { CopyLink } from "./notebook/ReleaseLinks";
import type { Route } from "./routes/+types/viewer";

type Page = Route.ComponentProps["loaderData"];

function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}

function Edit({ page, project }: { page: Page; project?: string }) {
  const path = project ? localNotebookPath(project)
    : page.page === "release" ? page.notebookId && notebookPath(page.notebookId)
    : page.canEdit ? editorPath(page.id, page.lite) : undefined;
  const label = <><Icon shape={Pencil} /><span>Edit</span></>;
  if (path) return <Link className="viewer-secondary" to={path} title={project ? "Edit local notebook" : "Edit notebook"}>{label}</Link>;
  return <>
    <button className="viewer-secondary" popoverTarget="viewer-edit" title="Edit local notebook">{label}</button>
    <div id="viewer-edit" className="viewer-popover" popover="auto">
      <strong>Edit the local notebook</strong>
      <p>Run <code>votermodels open</code> in the original project and open the link in this browser.</p>
    </div>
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
    <button type="button" className="viewer-secondary" disabled={busy} title="Remix in a private notebook"
      popoverTarget={page.account.user ? undefined : "viewer-sign-in"} onClick={page.account.user ? remix : undefined}>
      <Icon shape={LayoutGridPlus} /><span>{busy ? "Remixing…" : "Remix"}</span>
    </button>
    {error && <div className="viewer-popover remix-error" role="alert">
      {error} <button onClick={() => setError("")}>Dismiss</button>
    </div>}
  </>;
}

function CopyCommand({ label, text }: { label: string; text: () => string }) {
  const [copied, setCopied] = useState(false);
  const [command, setCommand] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text());
      setCopied(true);
      setCommand("");
    } catch { setCommand(text()); }
  }
  return <>
    <button type="button" onClick={copy} onBlur={() => setCopied(false)}>
      <Icon shape={copied ? Check : Terminal} /><span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
    {command && <input readOnly aria-label={label} value={command} onFocus={e => e.target.select()} />}
  </>;
}

function DownloadFolder({ page, revision }: { page: Page; revision?: number }) {
  const path = versioned(archivePath(page), revision);
  return <>
    <a href={path} download><Icon shape={Download} />
      {page.resultsOnly || page.page === "release" && page.sharing === "final" ? "Download result and data" : "Download notebook and data"}</a>
    {/* A terminal has no session, so it can only fetch what the link alone opens. */}
    {page.visibility !== "private" && !revision && <>
      <CopyCommand label="Copy git clone command" text={() => "git clone '" + location.origin + viewerPath(page) + ".git'"} />
      <CopyCommand label="Copy curl command" text={() => "curl -fL '" + location.origin + path + "' | tar xz"} />
    </>}
  </>;
}

// Keep identity and sharing in the trusted host, above the sandbox.
export function ViewerBar({ page, tools, onTitle, children }: {
  page: Page; tools?: ReactNode; onTitle?: () => void; children?: ReactNode;
}) {
  const { account, version, visibility, id } = page;
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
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
  const project = useSyncExternalStore(subscribe, () => page.ownerId
    ? copies(page.ownerId, { releaseId: id })[0]?.project : undefined, () => undefined);
  const linked = usePublishedPages(project, page.ownerId);
  const revision = historical ? version : undefined;
  const pages = !historical && linked.some(link => link.path === current) ? [...linked] : releasePages(page, revision);
  if (project) pages.unshift(localPage(project, page.title));
  return <ViewerHeader title={title} onTitle={onTitle} status={status} pages={pages}
    current={versioned(current, revision)}
    avatar={page.page === "artifact" && page.icon && <NotebookAvatar icon={page.icon} size={34} />}
    besideTitle={!compact && star}
    actions={<>
      {page.ownerId && !draft && (version || page.page === "artifact" && page.canEdit)
        ? <Edit page={page} project={project} /> : !!version && canShare && <Remix page={page} />}
      {canShare && <CopyLink path={current} label={item ? kind + " " + title : source ? "source" : kind} />}
      {!account.user && <div id="viewer-sign-in" className="viewer-popover" popover="auto">
        <strong>Sign in to remix</strong>
        <p>Remix creates a private notebook with a copy of the shared files and data.</p>
        <AccountControls {...account} viewer={current} />
      </div>}
    </>}
    options={<>
      <div className="viewer-meta">
        <strong>{title}</strong>
        <span>{kind}{!!version && " · v" + version} · {visibility}</span>
        {!!version && !item && <span>{page.resultsOnly || release?.sharing === "final" ? "Results only" : "Full notebook"}</span>}
      </div>
      {tools}
      {!!version && !draft && <DownloadFolder page={page} revision={revision} />}
      {compact && star && <div className="row">{star}</div>}
      {children}
    </>}>
    {account.user ? <AccountControls {...account} /> : <button popoverTarget="viewer-sign-in">Sign in</button>}
  </ViewerHeader>;
}
