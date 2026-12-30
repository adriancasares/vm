import { redirect } from "react-router";
import { devSignIn, hasGoogle, isDevSignInEnabled } from "./auth";
import type { Services } from "./services";
import { getCaller } from "./session";
import { redirectWithCookies, signInWithGoogle } from "./sign-in";

// Only the port varies. Never accept an origin, callback path or arbitrary return URL.
export function desktopRequest(url: URL) {
  const port = url.searchParams.get("port") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const challenge = url.searchParams.get("code_challenge") ?? "";
  const valid = /^[A-Za-z0-9_-]{43}$/;
  if (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535 ||
      !valid.test(state) || !valid.test(challenge)) {
    throw new Response("Restart sign-in from Models Desktop.", { status: 400 });
  }
  return { port, state, code_challenge: challenge };
}

export async function desktopSignIn(request: Request, s: Services) {
  if (request.method !== "POST" || request.headers.get("origin") !== new URL(s.env.BETTER_AUTH_URL).origin) {
    throw new Response("Invalid sign-in origin", { status: 403 });
  }
  const { port, ...query } = desktopRequest(new URL(request.url));
  const destination = "/desktop/sign-in?" + new URLSearchParams({ port, ...query });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "google" && hasGoogle(s.env)) return signInWithGoogle(s, request, destination);
  if (intent === "dev" && isDevSignInEnabled(s.env)) {
    const res = await devSignIn(s.env, s.auth);
    if (!res.ok) throw new Response("Local sign-in failed", { status: 502 });
    return redirectWithCookies(destination, res);
  }

  const caller = await getCaller(request, s);
  if (intent !== "approve" || !caller || caller.user.id !== form.get("user")) {
    throw new Response("Reload to confirm your account.", { status: 403 });
  }
  const transfer = await s.auth.api.electronTransferUser({
    headers: request.headers, query: { client_id: "electron", ...query }, body: {},
  });
  const callback = new URL("http://127.0.0.1:" + port + "/desktop/callback");
  callback.searchParams.set("state", query.state);
  callback.searchParams.set("code", transfer.electron_authorization_code);
  return redirect(callback.href, {
    status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
