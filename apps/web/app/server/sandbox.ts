import { isLocalBaseURL } from "./auth";
import type { Services } from "./services";

/** Keep auth cookies off the frame host, including in local development. */
export function sandboxFrameUrl({ env }: Pick<Services, "env">) {
  const { BETTER_AUTH_URL: host, USERCONTENT_ORIGIN: frame } = env;
  if (!URL.canParse(host) || !URL.canParse(frame)) return null;
  const parent = new URL(host);
  const child = new URL(frame);
  if (child.origin !== frame || parent.hostname === child.hostname) return null;
  const local = isLocalBaseURL(host) && isLocalBaseURL(frame);
  if (!local && (isLocalBaseURL(host) || isLocalBaseURL(frame) ||
      parent.protocol !== "https:" || child.protocol !== "https:")) return null;
  return new URL("/frame", child).href;
}
