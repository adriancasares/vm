import { createContext, type MiddlewareFunction, type RouterContextProvider } from "react-router";
import { isLocalBaseURL } from "./auth";
import { createServices, type Services } from "./services";
import { createD1Db } from "./store";

// A cancelled Worker request can leave Kysely's connection lock pending.
// Keep its promises local to the request, sharing only the D1 binding.
export function servicesFromEnv(env: Env): Services {
  return createServices(env, createD1Db(env.DB), env.ARTIFACTS);
}

/**
 * Raw Cloudflare bindings, set by `workers/app.ts` on the RouterContextProvider
 * it passes to React Router (RR8 replaces `AppLoadContext` with typed contexts).
 */
export const cloudflareContext = createContext<{ env: Env; ctx: ExecutionContext }>();

/** Request-scoped `{ env, db, store, auth, artifacts }`, set by `servicesMiddleware`. */
export const servicesContext = createContext<Services & { ctx: ExecutionContext }>();

/**
 * Root server middleware: derives services from the Cloudflare env once per
 * request. Runs for every matched route, resource routes included.
 */
export const servicesMiddleware: MiddlewareFunction<Response> = ({ context }) => {
  const { env, ctx } = context.get(cloudflareContext);
  context.set(servicesContext, { ...servicesFromEnv(env), ctx });
};

export function getServices(context: Readonly<RouterContextProvider>) {
  return context.get(servicesContext);
}

/** Only the local dev server currently ships a preview shell for drafts. */
export function localFrameUrl({ env }: Services) {
  return import.meta.env.DEV && isLocalBaseURL(env.BETTER_AUTH_URL)
    ? new URL("/frame", env.USERCONTENT_ORIGIN).href
    : null;
}
