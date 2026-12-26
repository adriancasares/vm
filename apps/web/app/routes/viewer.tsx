import { useRecordView } from "../Activity";
import { bundled } from "../server/catalog";
import { activity } from "../server/library";
import { visibleRelease, publicView } from "../server/api/publications";
import { ApiError } from "../server/http";
import { parseNotebook } from "@models/notebook";
import { notebookItems, targets } from "../notebook/targets";
import { ViewerBar } from "../ViewerBar";
import { LocalOrigin } from "../notebook/NotebookLocation";
import PublishedNotebook, { fetchRows, releaseDownload, tableUrl } from "../notebook/PublishedNotebook";
import { artifactRelease, localSource, type Publication, type Snapshot } from "../server/publications";
import Preview from "../editor/LocalPreview";
import { data, Link, redirect } from "react-router";
import { avatarPath } from "../publish/options";
import { editorPath, notebookItem, notebookItemPath, previewFrameUrl, thumbnailPath, viewerId, viewerPath } from "../lib/urls";
import { editingLinks } from "../lib/agent";
import { discoveryHeaders, markdownViewer, viewerHeaders, wantsMarkdown } from "../server/agent-viewer";
import { canRead } from "../server/api/artifacts";
import { compileRevision, publishedModule } from "../server/compiled";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/viewer";

export const headers = ({ loaderHeaders }: Route.HeadersArgs) =>
  loaderHeaders.has("Link") ? loaderHeaders : viewerHeaders;

export const middleware: Route.MiddlewareFunction[] = [
  ({ request, params, context }) => {
    if (request.method !== "GET" && request.method !== "HEAD") return;
    const url = new URL(request.url);
    if (!url.pathname.endsWith(".data") &&
        (params.id.endsWith(".md") || url.searchParams.get("format") === "markdown" ||
         wantsMarkdown(request.headers.get("Accept")))) {
      return markdownViewer(request, getServices(context), params.id);
    }
  },
];

// Full releases can open on a result. List its siblings from the same frozen
// snapshot, excluding the result already served at the main URL.
function otherResults(p: Publication, snapshot: Snapshot) {
  if (snapshot.sharing !== "full") return [];
  const { source, tables } = snapshot;
  const doc = parseNotebook(source.files[source.entry]);
  const primary = p.kind === "dataset" ? snapshot.primary
    : p.kind === "artifact" ? targets(doc).find(t => t.kind === "artifact" && t.uid === p.uid)?.name : undefined;
  return notebookItems(doc, Object.keys(tables)).filter(item => item.kind !== p.kind || item.name !== primary);
}

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const id = viewerId(params.id);
  const artifact = await s.store.getArtifact(id);
  const mark = caller && await activity(s, caller.user.id, id);
  const starred = !!Number(mark?.starred);
  const view = url.searchParams.get("view");
  const resultView = view === "dataset" || view === "artifact";
  if (!artifact || view === "notebook" || resultView || url.searchParams.has("version")) {
    try {
      const query = url.searchParams;
      const { p, snapshot, version } = await visibleRelease(s, id, caller?.user.id,
        query.has("version") ? Number(query.get("version")) : undefined);
      const items = otherResults(p, snapshot);
      const item = p.kind === "notebook" || resultView ? notebookItem(p, items, params.id, view) : undefined;
      if (!item && resultView && p.kind !== "notebook") throw redirect(viewerPath(p), { headers: viewerHeaders });
      const path = item ? notebookItemPath(p, item) : viewerPath(p);
      if (!item && url.pathname !== path) throw redirect(path + url.search, { headers: viewerHeaders });
      const presentation = p.kind === "artifact" && version === p.version ? artifact?.presentation : undefined;
      return data({ page: "release" as const, item, items, favicon: undefined, starred, pageUrl: url.origin + path,
        resultsOnly: snapshot.sharing === "final" || snapshot.manifest?.mode === "presentation",
        ownerId: caller?.user.id === p.owner_id ? p.owner_id : undefined,
        datasets: bundled.get(p.id)?.datasets,
        icon: presentation?.icon, thumbnail: presentation?.thumbnail,
        ...publicView(p, snapshot, caller?.user.id), version, latest: p.version, sharing: snapshot.sharing,
        frame: sandboxFrameUrl(s), account: libraryAccount(s.env, caller) }, { headers: viewerHeaders });
    } catch (e) {
      if (e instanceof ApiError) throw new Response(e.message, { status: e.status });
      throw e;
    }
  }
  // Same rule as the API: private artifacts 404 for everyone but the owner.
  if (!artifact || !canRead(artifact, caller?.user.id)) throw data("Not found", { status: 404 });

  const binding = artifact.publishedHash ? await artifactRelease(s, artifact.id) : undefined;
  const release = binding?.p;
  const snapshot = binding?.snapshot;
  const local = release && localSource(release.notebook_id);
  const editing = !local && artifact.visibility === "public" && artifact.publishedHash
    ? editingLinks(new URL(s.env.BETTER_AUTH_URL).origin, artifact.id) : null;
  const responseHeaders = editing ? discoveryHeaders(editing) : viewerHeaders;
  const path = viewerPath(artifact);
  if (url.pathname !== path) {
    // Preserve the original query encoding for bookmarks, but omit router internals on data requests.
    const requested = new URL(request.url);
    const search = requested.pathname === url.pathname ? requested.search : url.search;
    // A later rename can reuse this path. Don't let browsers cache a redirect loop.
    throw redirect(path + search, { status: 301, headers: responseHeaders });
  }

  const isOwner = artifact.ownerId === caller?.user.id;
  const hash = artifact.publishedHash ?? (isOwner ? artifact.draftHash : null);
  const lite = url.searchParams.has("lite");
  const frame = sandboxFrameUrl(s);
  const frameSrc = hash && frame ? previewFrameUrl(frame, lite) : null;
  // The sandbox gets only the selected module over its private MessagePort.
  let preview = null;
  if (hash && frameSrc) {
    // Keep public documents small regardless of the size of the model.
    if (artifact.visibility === "public" && artifact.publishedHash) {
      preview = `/api/v1/artifacts/${encodeURIComponent(artifact.id)}/preview/${hash}`;
    } else {
      preview = artifact.publishedHash
        ? await publishedModule(s, artifact, hash)
        : await compileRevision(s, artifact, hash);
    }
  }

  const origin = url.origin;
  const icon = artifact.presentation?.icon;
  return data({
    page: "artifact" as const, kind: "artifact" as const, starred, id: artifact.id,
    version: release ? release.version : 0,
    resultsOnly: release && release.sharing === "final",
    items: release && snapshot && snapshot.hash === artifact.publishedHash &&
      (release.visibility !== "private" || isOwner) ? otherResults(release, snapshot) : [],
    runInput: release && snapshot?.primary ? { publication: artifact.id, version: release.version } : undefined,
    title: artifact.title,
    visibility: artifact.visibility,
    hash,
    lite,
    account: libraryAccount(s.env, caller),
    ownerId: isOwner ? artifact.ownerId : undefined,
    local,
    canEdit: isOwner && !!frame && !local,
    isDraft: hash !== null && hash !== artifact.publishedHash,
    preview,
    frameSrc,
    pageUrl: origin + path,
    editing,
    icon,
    thumbnail: artifact.presentation?.thumbnail,
    favicon: icon && avatarPath(icon, "tab"),
    description: artifact.presentation?.description,
    ogImage: artifact.visibility !== "private" && artifact.presentation?.thumbnail
      ? origin + thumbnailPath(artifact.id, artifact.presentation.thumbnail) : null,
  }, { headers: responseHeaders });
}

// Keep the previous view in place while switching to a table in the same release.
// Initial visits and large downloads still render the viewer shell immediately.
export async function clientLoader({ serverLoader, request }: Route.ClientLoaderArgs) {
  const page = await serverLoader();
  if (page.page !== "release" || !location.pathname.endsWith("-" + page.id)) return page;
  const view = new URL(request.url).searchParams.get("view");
  const name = page.item ? (page.item.kind === "dataset" ? page.item.name : undefined)
    : page.kind === "dataset" && view !== "notebook" ? page.primary : undefined;
  if (!name || (page.tableBytes?.[name] ?? 0) > 1024 * 1024) return page;
  const url = tableUrl(releaseDownload(page.id, page.version), name);
  try {
    const rows = await fetchRows(url, true, request.signal);
    return { ...page, initialTable: { name, rows } };
  } catch {
    // The table component handles retry and error display.
    return page;
  }
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found · models" }];
  if (loaderData.page === "release") return [
    { title: (loaderData.item ? loaderData.item.name + " · " : "") + loaderData.title + " · Models" },
    { name: "description", content: loaderData.description },
    { tagName: "link", rel: "canonical", href: loaderData.pageUrl },
  ];
  const { title, pageUrl, ogImage, visibility } = loaderData;
  const description = loaderData.description || `${title} — an interactive model on Models.`;
  return [
    { title: `${title} · models` },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: pageUrl },
    ...(loaderData.editing ? [
      { tagName: "link", rel: "alternate", type: "text/markdown", href: pageUrl + ".md" },
      { tagName: "link", rel: "related", title: "Models MCP server (Streamable HTTP)", href: loaderData.editing.mcp },
      { tagName: "link", rel: "help", href: loaderData.editing.guide },
    ] : []),
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: pageUrl },
    { property: "og:type", content: "website" },
    ...(ogImage ? [{ property: "og:image", content: ogImage }] : []),
    { name: "twitter:card", content: ogImage ? "summary_large_image" : "summary" },
    ...(visibility === "public" ? [] : [{ name: "robots", content: "noindex" }]),
  ];
}

export default function Viewer({ loaderData }: Route.ComponentProps) {
  useRecordView(loaderData.ownerId ? loaderData.id : undefined);
  if (loaderData.page === "release") return <PublishedNotebook key={loaderData.pageUrl + loaderData.version} loaderData={loaderData} />;
  const { frameSrc, preview, editing } = loaderData;
  return (
    <div className="viewer">
      <ViewerBar key={loaderData.id} page={loaderData}>
        {loaderData.description && <p>{loaderData.description}</p>}
        {loaderData.canEdit && <Link to={editorPath(loaderData.id, loaderData.lite)}>Edit notebook</Link>}
        {loaderData.local && loaderData.ownerId && <LocalOrigin account={loaderData.ownerId} releaseId={loaderData.id} />}
        {editing && <>
          <Link to={editing.guide} aria-describedby="agent-instructions">Edit with an agent via MCP</Link>
          <span hidden id="agent-instructions">
            Connect to the Models MCP server at <code>{editing.mcp}</code> using Streamable HTTP.
            Call <code>start_edit</code> with <code>{JSON.stringify({ modelId: loaderData.id })}</code>.
            If you can only fetch pages, ask the user to connect Models with write access using this guide.
            For direct HTTP access, send an empty <code>{`POST ${editing.edit}`}</code>.
            Keep tokens private and share only the preview URL.
          </span>
        </>}
      </ViewerBar>
      {preview && frameSrc ? (
        <Preview key={loaderData.id + loaderData.hash + frameSrc + loaderData.version} runInput={loaderData.runInput} signedIn={!!loaderData.account.user} result={preview} src={frameSrc} />
      ) : (
        <div className="empty">{loaderData.hash ? "Preview unavailable" : "Not published yet"}</div>
      )}
    </div>
  );
}
