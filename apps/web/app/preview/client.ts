import type { CliReceipt, CliReview, LocalPreviewTable, NotebookFiles, NotebookRevision } from "@models/protocol";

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
  editable?: NotebookRevision;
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

const options = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" } as const;
const pairing = new Map<string, Promise<string>>();
export class PairingRequired extends Error {
  constructor() { super("Pair this browser to view the notebook."); }
}

/** Finds previews running on this computer, including unpaired ones. Call only
 * from a click because the browser may ask for local network access. */
export async function findPreviews(): Promise<string[]> {
  const response = await fetch(daemon + "/projects", { ...options, signal: AbortSignal.timeout(20_000) })
    .catch(() => { throw Error("No previews found. Start or restart models dev and allow local network access."); });
  const paths: unknown = await (await checked(response)).json();
  if (!Array.isArray(paths)) throw Error("Unexpected response from the preview service.");
  // Another process may own this port, so only accept preview routes.
  return paths.filter(path => typeof path === "string" && /^\/preview\/[a-z0-9-]+-[a-f0-9]{12}$/.test(path));
}

export async function requestPairingCode(project: string) {
  const response = await fetch(daemon + "/pair-code?" + new URLSearchParams({ path: project }), {
    ...options, method: "POST", signal: AbortSignal.timeout(20_000),
  }).catch(() => { throw Error("Check that models dev is running for this site and allow local network access. Older CLIs need a restart after updating."); });
  if (response.status === 429) throw Error("A code was just printed. Use that code or wait 30 seconds before requesting another.");
  if (response.status !== 204) throw Error("Start models dev for this notebook on this computer, then request a code.");
}

export async function enterPairingCode(project: string, code: string) {
  if (!/^\d{8}$/.test(code)) throw Error("Enter the eight digits from the terminal.");
  const token = await pair(project, code);
  pairing.set(project, Promise.resolve(token));
}

async function pair(project: string, code?: string) {
  const key = "models:preview:" + project;
  let grant: string | null = null;
  try { grant = localStorage.getItem(key); } catch { /* Pairing can still work for this page. */ }
  if (!grant && !code) throw new PairingRequired();
  const request = (invite?: string) => fetch(daemon + "/pair?" + new URLSearchParams({ path: project }), {
    ...options, method: "POST", signal: AbortSignal.timeout(20_000),
    headers: invite ? { Authorization: "Bearer " + invite } : {},
  }).catch(() => { throw Error(disconnected); });
  let response = await request(code);
  if (response.status === 403 && code?.length === 8) throw Error("Incorrect or expired code. Check your terminal or request another code.");
  // Terminal links for different blocks share a single-use invitation.
  if (response.status === 403 && code && grant) response = await request();
  if (response.status === 403) throw new PairingRequired();
  const reply = await (await checked(response)).json() as { nonce: string; grant?: string };
  if (code && reply.grant) {
    grant = reply.grant;
    try { localStorage.setItem(key, grant); } catch { /* Session only. */ }
  }
  if (!grant || !/^[a-f0-9-]{36}$/.test(reply.nonce)) throw new PairingRequired();
  const bytes = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", bytes.encode(grant), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const proof = await crypto.subtle.sign("HMAC", secret, bytes.encode(reply.nonce));
  return Array.from(new Uint8Array(proof), b => b.toString(16).padStart(2, "0")).join("");
}

async function local(path: string, route: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const project = path.split("/").slice(0, 3).join("/");
  const code = location.hash.match(/^#pair=([a-f0-9-]{36})$/)?.[1];
  if (code) history.replaceState(history.state, "", location.pathname + location.search);
  let session = pairing.get(project);
  const reused = !!session && !code;
  if (!session || code) {
    session = pair(project, code);
    pairing.set(project, session);
  }
  let token: string;
  try { token = await session; }
  catch (error) {
    if (session === pairing.get(project)) pairing.delete(project);
    throw error;
  }
  const response = await fetch(daemon + route, {
    ...options, signal, method: body ? "POST" : "GET", body: JSON.stringify(body),
    headers: { Authorization: "Bearer " + token, ...(!!body && { "Content-Type": "application/json" }) },
  });
  if (response.status === 403 && session === pairing.get(project)) {
    pairing.delete(project);
    // After a daemon restart, refresh the session once. Never replay a mutation.
    if (!body && reused) return local(path, route, body, signal);
    if (!body) throw new PairingRequired();
  }
  return checked(response);
}

export async function preview(path: string, since: string, signal: AbortSignal): Promise<Preview | null> {
  const res = await local(path, "/artifact?" + new URLSearchParams({ path, since }), undefined, signal);
  return res.status === 204 ? null : res.json();
}

export async function saveLocal(path: string, base: NotebookRevision, next: NotebookFiles) {
  const changes = Object.fromEntries(Object.entries(next.files).filter(([key, text]) => base.files[key] !== text));
  const response = await local(path, "/edit", { path, revision: base.revision, changes }, AbortSignal.timeout(15_000));
  return await response.json() as { revision: string };
}

export async function run(path: string, verify = false) {
  await local(path, "/run", { path, verify });
}

export async function review(path: string, options: Options, signal?: AbortSignal): Promise<CliReview> {
  const value = await (await local(path, "/plan", { path, ...options }, signal)).json() as CliReview;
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
    const bytes = await (await local(path, "/part", { path, mode, visibility, id, name, offset, length })).arrayBuffer();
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
