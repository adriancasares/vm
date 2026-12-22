import { isLocalBaseURL } from "./auth";
import type { Services } from "./services";

/** Only `dev:same-origin` serves the frame here. Its CSP sandbox keeps the origin opaque. */
export const LOCAL_PREVIEW_PATH = "/__preview";

/** Keep auth cookies off the frame host, including in local development. */
export function sandboxFrameUrl({ env }: Pick<Services, "env">) {
  const { BETTER_AUTH_URL: host, USERCONTENT_ORIGIN: frame } = env;
  if (!URL.canParse(host) || !URL.canParse(frame)) return null;
  if (isLocalBaseURL(host) && frame === new URL(host).origin + LOCAL_PREVIEW_PATH) return frame + "/frame";
  const parent = new URL(host);
  const child = new URL(frame);
  if (child.origin !== frame || parent.hostname === child.hostname) return null;
  const local = isLocalBaseURL(host) && isLocalBaseURL(frame);
  if (!local && (isLocalBaseURL(host) || isLocalBaseURL(frame) ||
      parent.protocol !== "https:" || child.protocol !== "https:")) return null;
  return new URL("/frame", child).href;
}
