import { data } from "react-router";
import { artifactFrameUrl, ogImageUrl } from "../lib/urls";
import { canRead } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { getCaller } from "../server/session";
import type { Route } from "./+types/viewer";

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const artifact = await s.store.getArtifact(params.id);
  // Same rule as the API: private artifacts 404 for everyone but the owner.
  if (!artifact || !canRead(artifact, caller?.user.id)) throw data("Not found", { status: 404 });

  const isOwner = artifact.ownerId === caller?.user.id;
  const hash = artifact.publishedHash ?? (isOwner ? artifact.draftHash : null);
  const origin = url.origin;
  return {
    id: artifact.id,
    title: artifact.title,
    visibility: artifact.visibility,
    hash,
    isDraft: hash !== null && hash !== artifact.publishedHash,
    frameSrc: hash ? artifactFrameUrl(s.env.USERCONTENT_ORIGIN, artifact.id, hash, url.searchParams) : null,
    pageUrl: `${origin}${url.pathname}${url.search}`,
    // `/og/:id/:hash.png` doesn't exist yet (OG rendering is out of v0 scope).
    ogImage: hash ? ogImageUrl(origin, artifact.id, hash, url.searchParams) : null,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found · models" }];
  const { title, pageUrl, ogImage, visibility } = loaderData;
  const description = `${title} — an interactive model on models. Model, not results.`;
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
  const { title, frameSrc, isDraft } = loaderData;
  return (
    <div className="viewer">
      {/* Host chrome: drawn by the trusted host, outside the sandbox, so user code can't remove or fake it. */}
      <header className="chrome">
        <div className="row">
          <a href="/">models</a>
          <h1>{title}</h1>
          {isDraft && <span className="badge">draft (only you can see this)</span>}
        </div>
        <span className="label-model">Model, not results</span>
      </header>
      {frameSrc ? (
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
