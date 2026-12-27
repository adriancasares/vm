import type { ArtifactMeta } from "@models/protocol";

/**
 * The ONE place that builds usercontent (sandbox) URLs. Today every artifact
 * shares `USERCONTENT_ORIGIN` under `/a/:id/@:hash/`; moving to per-artifact
 * subdomains (`https://{id}.usercontent…`) should only need a change here.
 *
 * Host query params travel in the `#fragment` so they never hit the sandbox
 * server (and its caches) and the frame can read them without a reload.
 */
export function artifactFrameUrl(
  usercontentOrigin: string,
  id: string,
  hash: string,
  params: URLSearchParams | string = "",
): string {
  const origin = usercontentOrigin.replace(/\/+$/, "");
  const query = new URLSearchParams(params).toString();
  const base = `${origin}/a/${encodeURIComponent(id)}/@${encodeURIComponent(hash)}/`;
  return query ? `${base}#${query}` : base;
}

/** Link-preview image. The `/og/:id/:hash.png` route doesn't exist yet (v0 out of scope). */
export function ogImageUrl(hostOrigin: string, id: string, hash: string, params: URLSearchParams | string = ""): string {
  const query = new URLSearchParams(params).toString();
  return `${hostOrigin}/og/${encodeURIComponent(id)}/${encodeURIComponent(hash)}.png${query ? `?${query}` : ""}`;
}

export const thumbnailPath = (id: string, image: string) =>
  `/api/v1/artifacts/${encodeURIComponent(id)}/thumbnail/${encodeURIComponent(image)}`;
// The local frame receives only the renderer flag, never the rest of the host URL.
export const previewFrameUrl = (src: string, lite: boolean) => lite ? src + "#lite" : src;

// Base62 artifact IDs never contain a hyphen. The prefix is optional and can go stale.
export function viewerId(segment: string) {
  return segment.slice(segment.lastIndexOf("-") + 1).replace(/\.(?:md|tar\.gz|git)$/, "");
}

export function viewerPath(artifact: Pick<ArtifactMeta, "id" | "title"> | string, lite = false) {
  const { id, title } = typeof artifact === "string" ? { id: artifact, title: "" } : artifact;
  const slug = title.normalize().toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)?.join("-");
  const segment = slug ? `${slug}-${id}` : id;
  return `/m/${encodeURIComponent(segment)}${lite ? "?lite" : ""}`;
}

export const archivePath = (release: Pick<ArtifactMeta, "id" | "title">) => viewerPath(release) + ".tar.gz";

export const notebookPath = (id: string) => `/notebook/${encodeURIComponent(id)}`;

export const editorPath = (id: string, lite = false) => `/edit/${encodeURIComponent(id)}${lite ? "?lite" : ""}`;

// Pairing grants and CLI receipts are keyed by the original loopback path.
export const localNotebookPath = (path: string) => path.replace("/preview/", "/notebook/local/");

/** Reconstruct only supported local destinations after sign-in. */
export function afterSignIn(review?: FormDataEntryValue | null, preview?: FormDataEntryValue | null, viewer?: FormDataEntryValue | null) {
  if (typeof review === "string" && /^[a-zA-Z0-9]{24}$/.test(review)) return "/review/" + review;
  if (typeof viewer === "string" && /^\/m\/(?:[a-zA-Z0-9._%-]+-)?[a-zA-Z0-9]{12}(?:\?view=(?:notebook|dataset|artifact))?$/.test(viewer)) {
    return viewer;
  }
  if (typeof preview === "string") {
    const [path, query, extra] = preview.split("?");
    if (extra !== undefined || !/^\/(?:preview|notebook\/local)\/[a-z0-9-]+-[a-f0-9]{12}(?:\/[\w-]+(?:\.[\w-]+)?)?$/.test(path)) return "/";
    if (!query || /^review=(presentation|full|reproducible)(&visibility=(private|public|unlisted))?$/.test(query)) return preview;
  }
  return "/";
}

export interface NotebookItem {
  kind: "artifact" | "dataset";
  name: string;
}

type Release = Pick<ArtifactMeta, "id" | "title">;

// Block IDs are case-sensitive. Slugifying them would merge e.g. total_us and total-us.
export function notebookItemPath(release: Release & { kind?: string }, item: NotebookItem) {
  const path = `/m/${encodeURIComponent(item.name)}-${release.id}`;
  // Standalone releases need an explicit view so stale title links still open the main result.
  return (release.kind && release.kind !== "notebook") || path === viewerPath(release)
    ? path + "?view=" + item.kind : path;
}

export function notebookItem(release: Release, items: NotebookItem[], segment: string, view: string | null) {
  if (view === "notebook") return;
  const item = items.find(i => segment === i.name + "-" + release.id);
  // Preserve the notebook's existing title URL even when a block has the same name.
  if (item && (view === item.kind || "/m/" + encodeURIComponent(segment) !== viewerPath(release))) return item;
}
