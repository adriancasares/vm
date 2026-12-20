import type { Kysely } from "kysely";
import { type Auth, type AuthEnv, authFor } from "./auth";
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
  auth: Auth;
  artifacts: BlobBucket;
}

export function createServices(
  env: ServiceEnv,
  db: Kysely<Database>,
  artifacts: BlobBucket,
): Services {
  return { env, db, store: createStore(db), auth: authFor(env, db), artifacts };
}
