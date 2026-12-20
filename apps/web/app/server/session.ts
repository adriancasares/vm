import { type AuthEnv, type AuthUser, bearerToken, getUser, hasGoogle, isDevSignInEnabled } from "./auth";
import { forbidden, unauthorized } from "./http";
import type { Services } from "./services";

export interface Caller {
  user: AuthUser;
  /** How the request authenticated. Bearer requests carry no ambient credentials. */
  via: "bearer" | "cookie";
}

/** Only send the display name and available sign-in options to the library header. */
export function libraryAccount(env: AuthEnv, caller: Caller | null) {
  const local = isDevSignInEnabled(env);
  return {
    user: caller ? { name: local ? caller.user.email.split("@")[0] : caller.user.name } : null,
    google: !caller && hasGoogle(env),
    devSignIn: !caller && local,
  };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF guard for cookie-authenticated, state-changing requests: reject when an
 * `Origin` header is present and isn't `BETTER_AUTH_URL`'s origin (`Origin:
 * null` is rejected too). Bearer requests are exempt — `getUser` never falls
 * back to the cookie when an Authorization header is present, so a forged
 * cross-site request can't ride the session that way. Better Auth applies its
 * own origin check to `/api/auth/*`; this covers our routes.
 */
export function checkCsrf(request: Request, env: AuthEnv): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  if (bearerToken(request.headers)) return;
  const origin = request.headers.get("origin");
  if (origin === null) return;
  if (origin !== new URL(env.BETTER_AUTH_URL).origin) {
    throw forbidden("Cross-origin request rejected", "csrf");
  }
}

/** The caller, or null if anonymous (or a bad bearer key). */
export async function getCaller(request: Request, s: Services): Promise<Caller | null> {
  const user = await getUser(request, s.env, s.db, s.auth);
  if (!user) return null;
  return { user, via: bearerToken(request.headers) ? "bearer" : "cookie" };
}

/**
 * The caller, or throws a 401 `ApiError` (403 on a CSRF failure, or for a
 * bearer request when `sessionOnly`).
 */
export async function requireUser(
  request: Request,
  s: Services,
  opts: { sessionOnly?: boolean } = {},
): Promise<Caller> {
  checkCsrf(request, s.env);
  const caller = await getCaller(request, s);
  if (!caller) throw unauthorized();
  if (opts.sessionOnly && caller.via !== "cookie") {
    throw forbidden("This endpoint needs a browser session, not an API key", "session_required");
  }
  return caller;
}
