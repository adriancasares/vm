import { lazy, Suspense } from "react";
import { data } from "react-router";
import { StateAvatar } from "../publish/StateAvatar";
import { artifactFrameUrl, editorPath, previewFrameUrl, thumbnailPath } from "../lib/urls";
import { canRead } from "../server/api/artifacts";
import { getServices, localFrameUrl } from "../server/context";
import { getCaller } from "../server/session";
import type { Route } from "./+types/viewer";

const LocalPreview = import.meta.env.DEV ? lazy(() => import("../editor/LocalPreview")) : null;

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const artifact = await s.store.getArtifact(params.id);
  // Same rule as the API: private artifacts 404 for everyone but the owner.
  if (!artifact || !canRead(artifact, caller?.user.id)) throw data("Not found", { status: 404 });

  const isOwner = artifact.ownerId === caller?.user.id;
  const hash = artifact.publishedHash ?? (isOwner ? artifact.draftHash : null);
  // Read only the revision the caller can view. The local static sandbox has
  // no D1, R2 or session access. Only compiled code crosses the frame port.
  const lite = url.searchParams.has("lite");
  const localFrame = localFrameUrl(s);
  let preview = null;
  let frameSrc = null;
  if (hash) {
    if (import.meta.env.DEV && localFrame) {
      const { compile } = await import("@models/compile");
      const files = await s.store.getRevisionFiles(artifact.id, hash);
      preview = await compile(files, { entry: artifact.entry });
      frameSrc = previewFrameUrl(localFrame, lite);
    } else {
      frameSrc = artifactFrameUrl(s.env.USERCONTENT_ORIGIN, artifact.id, hash, url.searchParams);
    }
  }
  const origin = url.origin;
  return {
    id: artifact.id,
    title: artifact.title,
    visibility: artifact.visibility,
    hash,
    lite,
    signedIn: !!caller,
    canEdit: isOwner && !!localFrame,
    isDraft: hash !== null && hash !== artifact.publishedHash,
    preview,
    frameSrc,
    pageUrl: `${origin}${url.pathname}${url.search}`,
    icon: artifact.presentation?.icon,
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
          {isDraft && <span className="badge">draft (only you can see this)</span>}
        </div>
        <span className="label-model">Model, not results</span>
      </header>
      {LocalPreview && preview && frameSrc ? (
        <Suspense fallback={<div className="empty">Loading preview…</div>}>
          <LocalPreview key={loaderData.id + loaderData.hash} signedIn={loaderData.signedIn} result={preview} src={frameSrc} />
        </Suspense>
      ) : frameSrc ? (
        <iframe
          className="frame"
          title={title}
          src={frameSrc}
          sandbox="allow-scripts allow-same-origin allow-popups"
        />
      ) : (
        <div className="empty">Not published yet</div>
      )}
    </div>
  );
}
