import { apiKey } from "@better-auth/api-key";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getSessionCookie } from "better-auth/cookies";
import type { Kysely } from "kysely";
import { localId } from "../lib/local-user";
import type { Services } from "./services";
import { sqlFamily } from "./store/dialect";
import type { Database } from "./store/schema";

/**
 * The slice of the Worker env auth needs. Secrets come from `.dev.vars` /
 * `wrangler secret put` and are optional here because `wrangler types` only
 * sees them when a `.dev.vars` exists.
 */
export interface AuthEnv {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified?: boolean;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Preserve the original local account and its saved artifacts. */
export const DEV_USER = {
  email: "dev@localhost.test",
  password: "dev-password-local-only",
  name: "Dev User",
} as const;

const DEV_SECRET = "dev-only-insecure-secret-do-not-use-in-production";

export function isLocalBaseURL(baseURL: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(baseURL).hostname);
  } catch {
    return false;
  }
}

export function hasGoogle(env: AuthEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/**
 * Dev sign-in = Better Auth's email+password, enabled only when Google isn't
 * configured AND `BETTER_AUTH_URL`'s hostname is localhost/127.0.0.1/[::1].
 * Better Auth derives cookie/CSRF origins from baseURL, so a deployment whose
 * baseURL is a real domain can't turn this on; a deployment that *does* point
 * baseURL at localhost couldn't serve real users anyway. Chosen over the
 * `anonymous` plugin because it needs no extra columns and gives a stable,
 * re-usable test account per local ID.
 */
export function isDevSignInEnabled(env: AuthEnv): boolean {
  return !hasGoogle(env) && isLocalBaseURL(env.BETTER_AUTH_URL);
}

/** Pulls `<key>` out of `Authorization: Bearer <key>`. */
export function bearerToken(headers: Headers): string | null {
  const m = headers.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i);
  return m ? m[1]! : null;
}

export function createAuth(env: AuthEnv, db: Kysely<Database>) {
  const local = isLocalBaseURL(env.BETTER_AUTH_URL);
  const secret = env.BETTER_AUTH_SECRET || (local ? DEV_SECRET : undefined);
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required when BETTER_AUTH_URL is not localhost");

  const google = hasGoogle(env)
    ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET! } }
    : undefined;

  return betterAuth({
    appName: "models",
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret,
    // Same Kysely instance as the Store. `transaction: false`: D1 has none.
    database: { db, type: sqlFamily(db), transaction: false },
    // Each Worker request gets its own adapter. Check migrations in auth.test.ts
    // instead of introspecting D1 on the first auth call of every request.
    advanced: {
      // Cookies are shared across localhost ports, but the prototype has its own database.
      cookiePrefix: env.BETTER_AUTH_URL === "http://localhost:2730" ? "models-library" : "better-auth",
      database: { validateSchema: false },
    },
    socialProviders: google,
    emailAndPassword: { enabled: isDevSignInEnabled(env) },
    session: {
      // Encrypted session snapshot in a cookie: most requests verify without
      // touching D1. Revocation lag ≤ maxAge.
      cookieCache: { enabled: true, maxAge: 300, strategy: "jwe" },
    },
    // Only our session-only issuer can assign a scope and expiry.
    disabledPaths: ["/api-key/create", "/api-key/update"],
    plugins: [
      apiKey({
        defaultPrefix: "mdl_",
        // Agents send `Authorization: Bearer <key>`. `getUser` verifies it
        // explicitly; this getter makes Better Auth's own hooks read the same
        // header instead of the default `x-api-key`.
        customAPIKeyGetter: (ctx) => (ctx.headers ? bearerToken(ctx.headers) : null),
        // Default is 10 requests/day per key, which would break agents.
        rateLimit: { enabled: false },
      }),
    ],
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions);
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * The signed-in user, from `Authorization: Bearer <api key>` if that header is
 * present (and nothing else — a bad key is `null`, never a cookie fallback),
 * otherwise from the session cookie (cookie cache first, then DB).
 */
export async function getUser(
  request: Request,
  services: Pick<Services, "db" | "auth" | "sessionCookies">,
): Promise<AuthUser | null> {
  const key = bearerToken(request.headers);
  if (key) {
    // Scoped credentials never become a general user, even alongside cookies.
    if (key.startsWith("mdl_agent_") || key.startsWith("mdl_edit_")) return null;
    const result = await services.auth.api.verifyApiKey({ body: { key } }).catch(() => null);
    if (!result?.valid || !result.key || result.key.permissions != null) return null;
    const user = await services.db
      .selectFrom("user")
      .select(["id", "email", "name"])
      .where("id", "=", result.key.referenceId)
      .executeTakeFirst();
    return user ?? null;
  }
  if (request.headers.has("authorization") || !(getSessionCookie(request) || getSessionCookie(request, { cookiePrefix: "models-library" }))) return null;

  // Better Auth verifies the signed token and its matching encrypted cache.
  // On a cache miss it reads the session and issues a fresh cookie.
  const result = await services.auth.api.getSession({ headers: request.headers, returnHeaders: true }).catch(() => null);
  if (!result?.response) return null;
  services.sessionCookies = result.headers.getSetCookie();
  const { id, email, name, emailVerified } = result.response.user;
  return { id, email, name, emailVerified: emailVerified === true };
}

/** Resolve only synthetic local identities. Better Auth owns the real user
 * IDs, sessions and ownership checks exactly as for Google sign-in. */
export async function devSignIn(env: AuthEnv, auth: Auth, userId = "dev"): Promise<Response> {
  if (!isDevSignInEnabled(env)) throw new Error("dev sign-in is disabled");
  const id = localId(userId);
  if (!id) throw new Error("Invalid local user ID");
  const { password } = DEV_USER;
  const email = `${id}@localhost.test`;
  const name = id === "dev" ? DEV_USER.name : id;
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  if (res.ok || res.status !== 401) return res;
  return auth.api.signUpEmail({ body: { email, password, name }, asResponse: true });
}
