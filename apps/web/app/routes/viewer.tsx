import Preview from "../editor/LocalPreview";
import { renderToStaticMarkup } from "react-dom/server";
import { data, redirect } from "react-router";
import { StateAvatar } from "../publish/StateAvatar";
import { editorPath, previewFrameUrl, thumbnailPath, viewerId, viewerPath } from "../lib/urls";
import { canRead } from "../server/api/artifacts";
import { compileRevision, publishedModule } from "../server/compiled";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller } from "../server/session";
import type { Route } from "./+types/viewer";

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const artifact = await s.store.getArtifact(viewerId(params.id));
  // Same rule as the API: private artifacts 404 for everyone but the owner.
  if (!artifact || !canRead(artifact, caller?.user.id)) throw data("Not found", { status: 404 });

  const path = viewerPath(artifact);
  if (url.pathname !== path) {
    // Preserve the original query encoding for bookmarks, but omit router internals on data requests.
    const requested = new URL(request.url);
    const search = requested.pathname === url.pathname ? requested.search : url.search;
    // A later rename can reuse this path. Don't let browsers cache a redirect loop.
    throw redirect(path + search, { status: 301, headers: headers() });
  }

  const isOwner = artifact.ownerId === caller?.user.id;
  const hash = artifact.publishedHash ?? (isOwner ? artifact.draftHash : null);
  const lite = url.searchParams.has("lite");
  const frame = sandboxFrameUrl(s);
  const frameSrc = hash && frame ? previewFrameUrl(frame, lite) : null;
  // The sandbox gets only the selected module over its private MessagePort.
  let preview = null;
  if (hash && frameSrc) {
    preview = artifact.publishedHash
      ? await publishedModule(s, artifact, hash)
      : await compileRevision(s, artifact, hash);
  }
  const origin = url.origin;
  const icon = artifact.presentation?.icon;
  const svg = icon && renderToStaticMarkup(<StateAvatar icon={icon} size={32} favicon />);
  return {
    id: artifact.id,
    title: artifact.title,
    visibility: artifact.visibility,
    hash,
    lite,
    signedIn: !!caller,
    canEdit: isOwner && !!frame,
    isDraft: hash !== null && hash !== artifact.publishedHash,
    preview,
    frameSrc,
    pageUrl: origin + path,
    icon,
    favicon: svg ? `data:image/svg+xml,${encodeURIComponent(svg)}` : undefined,
    description: artifact.presentation?.description,
    ogImage: artifact.visibility !== "private" && artifact.presentation?.thumbnail
      ? origin + thumbnailPath(artifact.id, artifact.presentation.thumbnail) : null,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found · models" }];
  const { title, pageUrl, ogImage, visibility } = loaderData;
  const description = loaderData.description || `${title} — an interactive model on models. Model, not results.`;
  return [
    { title: `${title} · models` },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: pageUrl },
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
  const { title, frameSrc, isDraft, preview } = loaderData;
  return (
    <div className="viewer">
      {/* Host chrome: drawn by the trusted host, outside the sandbox, so user code can't remove or fake it. */}
      <header className="chrome">
        <div className="row">
          <a href="/">models</a>
          {loaderData.icon && <StateAvatar icon={loaderData.icon} size={38} />}
          <h1>{title}</h1>
          {loaderData.canEdit && <a href={editorPath(loaderData.id, loaderData.lite)}>Edit code</a>}
          {loaderData.visibility === "public" && !isDraft && loaderData.hash &&
            <a href={"/docs/agents?model=" + encodeURIComponent(loaderData.id)}>Edit with an agent</a>}
          {isDraft && <span className="badge">draft (only you can see this)</span>}
        </div>
        <span className="label-model">Model, not results</span>
      </header>
      {preview && frameSrc ? (
        <Preview key={loaderData.id + loaderData.hash + frameSrc} signedIn={loaderData.signedIn} result={preview} src={frameSrc} />
      ) : (
        <div className="empty">{loaderData.hash ? "Preview unavailable" : "Not published yet"}</div>
      )}
    </div>
  );
}
