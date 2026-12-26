import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { LayoutGridPlus, Pencil } from "lucide";
import { Link, useNavigate } from "react-router";
import { StarButton } from "./Activity";
import { AccountControls } from "./LibraryHeader";
import { editorPath, localNotebookPath, notebookItemPath, notebookPath, viewerPath } from "./lib/urls";
import { ViewerHeader, type PageLink } from "./ViewerHeader";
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

function releasePages(page: Page, project?: string): PageLink[] {
  if (!page.version) return [];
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
  const pages: PageLink[] = [notebook, ...results].map(({ kind, name, path }) => ({
    kind, name, path: versioned(path, historical && page.version), id: page.id, icon: path === base ? page.icon : undefined,
    label: kind !== "notebook" ? kind
      : page.kind === "notebook" ? (page.resultsOnly ? "Notebook" : "Full Notebook") : undefined,
    source: !historical && (path === base || kind === "notebook") ? page : { id: versioned(path, historical && page.version) },
  }));
  if (project) pages.unshift({
    kind: "notebook", id: project.slice(-12), name: "Local notebook", path: localNotebookPath(project),
  });
  return pages;
}

function versioned(path: string, version?: number | false) {
  return version ? path + (path.includes("?") ? "&" : "?") + "version=" + version : path;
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
  return <ViewerHeader title={title} onTitle={onTitle} status={status} pages={releasePages(page, project)}
    current={versioned(current, historical && version)}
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
      {compact && star && <div className="row">{star}</div>}
      {children}
    </>}>
    {account.user ? <AccountControls {...account} /> : <button popoverTarget="viewer-sign-in">Sign in</button>}
  </ViewerHeader>;
}
