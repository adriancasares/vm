import type { Kysely } from "kysely";
import { type Auth, type AuthEnv, createAuth } from "./auth";
import type { RunEvents } from "./events";
import type { Database } from "./store/schema";
import { createStore, type Store } from "./store/store";

/** The slice of the Worker env the server code reads (Workers' `Env` satisfies it). */
export interface ServiceEnv extends AuthEnv {
  USERCONTENT_ORIGIN: string;
  MARKET_DATA_PROVIDERS?: string;
  CHATGPT_CLIENT_SECRET?: string;
  MODEL_MARKET_PROVIDER?: string;
  POLYMARKET_OWNER_EMAIL?: string;
}

/**
 * The slice of R2 we use. `R2Bucket` satisfies it; tests pass an in-memory Map.
 */
export interface BlobBucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
  head(key: string): Promise<unknown | null>;
  put(
    key: string,
    value: string | ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

/**
 * Everything a request handler needs. Framework- and runtime-agnostic (no
 * Workers types) so handlers are testable in Node; `context.ts` builds it from
 * the Worker env.
 */
export interface Services {
  env: ServiceEnv;
  db: Kysely<Database>;
  store: Store;
  readonly auth: Auth;
  sessionCookies?: string[];
  artifacts: BlobBucket;
  /** Absent outside Workers (tests, Node): clients poll instead. */
  events?: RunEvents;
}

export function createServices(
  env: ServiceEnv,
  db: Kysely<Database>,
  artifacts: BlobBucket,
  events?: RunEvents,
): Services {
  let auth: Auth | undefined;
  return {
    env, db, store: createStore(db), artifacts, events,
    get auth() { return auth ??= createAuth(env, db); },
  };
}
