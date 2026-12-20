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
export const viewerPath = (id: string, lite = false) => `/m/${encodeURIComponent(id)}${lite ? "?lite" : ""}`;
export const editorPath = (id: string, lite = false) => `/edit/${encodeURIComponent(id)}${lite ? "?lite" : ""}`;
