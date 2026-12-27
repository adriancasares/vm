import { DurableObject } from "cloudflare:workers";

/**
 * Unused. This class held the live connections of the retired hosted notebooks.
 * Cloudflare rejects a deploy that drops a Durable Object class without a
 * `deleted_classes` migration, which also blocks rolling back. Keep the class
 * and its binding until that migration is approved.
 */
export class RunEvents extends DurableObject<Env> {}
