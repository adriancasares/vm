import { createHash } from "node:crypto";
import type { CliReceipt, CliReview } from "@models/protocol";
import { expect } from "vitest";
import { cliApi } from "../app/server/api/cli";
import { devSignIn } from "../app/server/api/dev";
import { type BlobBucket, createServices, type Services } from "../app/server/services";
import type { dialects } from "./dialects";

export const origin = "http://localhost:2700";

export function testServices(db: ReturnType<(typeof dialects)[keyof typeof dialects]>) {
  const files = new Map<string, ArrayBuffer>();
  const bucket: BlobBucket = {
    async get(key) { const data = files.get(key); return data ? { arrayBuffer: async () => data } : null; },
    async put(key, value) { files.set(key, typeof value === "string" ? new TextEncoder().encode(value).buffer : value); },
    async head(key) { return files.has(key) || null; },
    async delete(key) { files.delete(key); },
  };
  return { files, s: createServices({ BETTER_AUTH_URL: origin, USERCONTENT_ORIGIN: "http://localhost:8788" }, db, bucket) };
}

export async function login(s: Services, userId: string) {
  const response = await devSignIn(new Request(origin, { method: "POST", body: JSON.stringify({ userId }) }), s);
  const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  return { cookie, id: (await response.json() as { user: { id: string } }).user.id };
}

/** Publish through the same plan, upload and finalize calls as `votermodels publish`. */
export async function publish(s: Services, user: { cookie: string; id: string }, tables: Record<string, Uint8Array>,
                              options: Pick<CliReview, "kind" | "visibility" | "source" | "title"> & Partial<CliReview>, base?: CliReceipt) {
  const headers = { cookie: user.cookie, origin };
  const post = async (operation: string, body: object) => {
    const response = await cliApi(new Request(origin, { method: "POST", headers, body: JSON.stringify(body) }), s, operation);
    const value = await response.json();
    expect(response.status, JSON.stringify(value)).toBe(200);
    return value;
  };
  const inventory = Object.entries(tables).map(([name, data]) =>
    ({ name, bytes: data.byteLength, sha256: createHash("sha256").update(data).digest("hex") }));
  const review = { mode: options.kind === "notebook" ? "full" : "presentation", ...options, tables: inventory };
  const { plan, parts } = await post("plan", { account: user.id, review, base }) as { plan: string; parts: { name: string }[] };
  for (const { name } of parts) {
    const url = origin + "/?" + new URLSearchParams({ plan, name, offset: "0" });
    const response = await cliApi(new Request(url, { method: "PUT", headers, body: tables[name].slice().buffer }), s, "part");
    expect(response.status).toBe(204);
  }
  return await post("finalize", { plan }) as CliReceipt;
}
