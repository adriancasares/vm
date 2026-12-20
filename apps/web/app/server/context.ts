import { createContext, type MiddlewareFunction, type RouterContextProvider } from "react-router";
import type { Kysely } from "kysely";
import { isLocalBaseURL } from "./auth";
import { createServices, type Services } from "./services";
import { createD1Db, type Database } from "./store";

// One Kysely instance per D1 binding. Workers reuse `env` (and its bindings)
// across requests in an isolate, so this also lets `authFor` reuse the Better
// Auth instance instead of rebuilding it per request. Neither holds
// per-request state.
const dbCache = new WeakMap<D1Database, Kysely<Database>>();

export function servicesFromEnv(env: Env): Services {
  let db = dbCache.get(env.DB);
  if (!db) {
    db = createD1Db(env.DB);
    dbCache.set(env.DB, db);
  }
  return createServices(env, db, env.ARTIFACTS);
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
