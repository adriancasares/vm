import { createContext, type MiddlewareFunction, type RouterContextProvider } from "react-router";
import type { RunEvents } from "./events";
import { createServices, type Services } from "./services";
import { createD1Db } from "./store";

// A cancelled Worker request can leave Kysely's connection lock pending.
// Keep its promises local to the request, sharing only the D1 binding.
export function servicesFromEnv(env: Env, events?: RunEvents): Services {
  return createServices(env, createD1Db(env.DB), env.ARTIFACTS, events);
}

/**
 * Raw Cloudflare bindings, set by `workers/app.ts` on the RouterContextProvider
 * it passes to React Router (RR8 replaces `AppLoadContext` with typed contexts).
 */
export const cloudflareContext = createContext<{ env: Env; ctx: ExecutionContext; events?: RunEvents }>();

/** Request-scoped `{ env, db, store, auth, artifacts }`, set by `servicesMiddleware`. */
export const servicesContext = createContext<Services & { ctx: ExecutionContext }>();

/**
 * Root server middleware: derives services from the Cloudflare env once per
 * request. Runs for every matched route, resource routes included.
 */
export const servicesMiddleware: MiddlewareFunction<Response> = async ({ context }, next) => {
  const { env, ctx, events } = context.get(cloudflareContext);
  // Preserve the lazy auth getter for requests without credentials.
  const services = Object.assign(servicesFromEnv(env, events), { ctx });
  context.set(servicesContext, services);
  const response = await next();
  if (services.sessionCookies?.length && !response.headers.has("Set-Cookie")) {
    for (const cookie of services.sessionCookies) response.headers.append("Set-Cookie", cookie);
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
};

export function getServices(context: Readonly<RouterContextProvider>) {
  return context.get(servicesContext);
}
