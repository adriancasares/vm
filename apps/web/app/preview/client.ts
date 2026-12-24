import type { CliReceipt, CliReview, LocalPreviewTable } from "@models/protocol";

export interface Output {
  name: string;
  status: "uncomputed" | "running" | "current" | "stale" | "failed" | "blocked" | "cleared";
  cached?: boolean;
  error?: string;
  rows?: number;
  columns?: string[];
  sample?: LocalPreviewTable["rows"];
  durationMs?: number;
  bytes?: number;
  finishedAt?: string;
}

export interface Resource {
  id: string;
  kind: string;
  mode: "table" | "preview" | "declaration";
  label: string;
  inputs: string[];
  outputs: Output[];
  source?: string;
}

export interface Summary {
  title: string;
  resources: Resource[];
  blocks: ({ markdown: string } | { id: string })[];
  run: { status: string; finishedAt?: string; error?: string };
  canRun: boolean;
  canPublish: boolean;
}

export interface Preview {
  id: string;
  name: string;
  item?: Resource;
  summary?: Summary;
  table?: LocalPreviewTable;
  source?: string;
  stale?: boolean;
  error?: string;
}

const daemon = "http://127.0.0.1:47834";
const disconnected = "Start models dev in the project directory and allow local network access.";
type Options = Pick<CliReview, "mode" | "visibility">;

async function checked(response: Response) {
  if (response.ok) return response;
  const body = await response.json().catch(() => null) as { error?: string | { message: string } } | null;
  const message = typeof body?.error === "string" ? body.error : body?.error?.message;
  throw Error(message || (response.status === 503 ? disconnected : "Request failed (HTTP " + response.status + ")."));
}

/** The pairing token lives only in this page and is never used with the host API. */
let pairing: Promise<string> | undefined;
async function local(route: string, body?: unknown, signal?: AbortSignal) {
  const options = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" } as const;
  pairing ??= fetch(daemon + "/pair", { ...options, method: "POST", signal: AbortSignal.timeout(20_000) })
    .then(checked).then(res => res.text()).catch(() => { pairing = undefined; throw Error(disconnected); });
  const session = pairing;
  const token = await session;
  const response = await fetch(daemon + route, {
    ...options, signal, method: body ? "POST" : "GET", body: JSON.stringify(body),
    headers: { Authorization: "Bearer " + token, ...(!!body && { "Content-Type": "application/json" }) },
  });
  if (response.status === 403 && session === pairing) pairing = undefined;
  return checked(response);
}

export async function preview(path: string, since: string, signal: AbortSignal): Promise<Preview | null> {
  const res = await local("/artifact?" + new URLSearchParams({ path, since }), undefined, signal);
  return res.status === 204 ? null : res.json();
}

export async function run(path: string, verify = false) {
  await local("/run", { path, verify });
}

export async function review(path: string, options: Options, signal?: AbortSignal): Promise<CliReview> {
  const value = await (await local("/plan", { path, ...options }, signal)).json() as CliReview;
  if (value.mode !== options.mode || value.visibility !== options.visibility) throw Error("Unexpected publication settings.");
  return value;
}

function binding(account: string, path: string, mode: string) {
  return "models:publication:" + JSON.stringify([account, path, mode]);
}

export function prior(account: string, path: string, mode: string): CliReceipt | undefined {
  try {
    const text = localStorage.getItem(binding(account, path, mode));
    if (text) return JSON.parse(text);
  } catch { /* Storage may be disabled. */ }
}

async function host(route: string, json: unknown, bytes?: ArrayBuffer) {
  return checked(await fetch("/api/v1/cli/" + route, {
    mode: "same-origin", credentials: "same-origin", redirect: "error",
    method: bytes ? "PUT" : "POST",
    headers: { "Content-Type": bytes ? "application/octet-stream" : "application/json" },
    body: bytes ?? JSON.stringify(json),
  }));
}

interface Plan { plan: string; parts: { name: string; offset: number; length: number }[] }

/** Exactly the projection shown in the dialog crosses to the signed-in host.
 * Stream one requested range at a time and recheck the local digest before commit. */
export async function publish(account: string, path: string, approved: CliReview, base: CliReceipt | undefined,
  progress: (label: string) => void) {
  const { mode, visibility, id, title, kind, source, target, tables } = approved;
  // Excluded names, warnings and local digests stay on this computer.
  const projection = { mode, visibility, title, kind, source, target, tables };
  const previous = base && { notebookId: base.notebookId, revision: base.revision, id: base.id, version: base.version };
  progress("Checking release…");
  const { plan, parts } = await (await host("plan", { account, review: projection, base: previous })).json() as Plan;
  for (const [index, { name, offset, length }] of parts.entries()) {
    const table = approved.tables.find(t => t.name === name);
    if (!table || offset < 0 || length <= 0 || offset + length > table.bytes) throw Error("Unexpected table range.");
    progress("Uploading " + name + " · " + (index + 1) + " of " + parts.length);
    const bytes = await (await local("/part", { path, mode, visibility, id, name, offset, length })).arrayBuffer();
    if (bytes.byteLength !== length) throw Error("Incomplete table. Review the release again.");
    await host("part?" + new URLSearchParams({ plan, name, offset: String(offset) }), undefined, bytes);
  }
  progress("Verifying local files…");
  if ((await review(path, { mode, visibility })).id !== id) throw Error("Files changed. Review the new results before publishing.");
  progress("Saving release…");
  const receipt = await (await host("finalize", { plan })).json() as CliReceipt;
  let saved = true;
  try { localStorage.setItem(binding(account, path, mode), JSON.stringify(receipt)); }
  catch { saved = false; }
  return { receipt, saved };
}
