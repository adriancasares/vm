import { data, redirect } from "react-router";
import type { Services } from "./services";

/** Better Auth response → redirect carrying its Set-Cookie headers. */
export function redirectWithCookies(to: string, res: Response) {
  const headers = new Headers();
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return redirect(to, { headers });
}

// Callers construct a local destination from a validated review or consent request.
export async function signInWithGoogle(s: Services, request: Request, callbackURL: string) {
  const res = await s.auth.api.signInSocial({
    body: { provider: "google", callbackURL }, headers: request.headers, asResponse: true,
  });
  const { url } = (await res.json()) as { url?: string };
  if (!res.ok || !url) throw data("Google sign-in is unavailable", { status: 502 });
  return redirectWithCookies(url, res);
}
