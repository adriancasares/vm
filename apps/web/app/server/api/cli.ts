import { createHash } from "node:crypto";
import { ensureBlockIds, parseNotebook, resolveFile, serializeNotebook } from "@models/notebook";
import type { CliDestination, CliManifest, CliReceipt, CliReview, NotebookRevision } from "@models/protocol";
import { z } from "zod";
import { viewerPath } from "../../lib/urls";
import { blockCode, computation, isArtifact } from "../../notebook/plan";
import { exposedTables, targets, type Target } from "../../notebook/targets";
import { ApiError, badRequest, handle, methodNotAllowed, notFound, readBytes } from "../http";
import { localSource, otherResults, publicationById, project, readSnapshot, type Publication, type Snapshot } from "../publications";
import type { Services } from "../services";
import { requireUser } from "../session";
import { newId } from "../store/id";
import { notebooks } from "../store/notebooks";
import { storageUpdate, sweep, workingSet } from "../store/retained";
import { card, DraftConflict } from "../store/store";
import { planParts, putPart, validateTables, verifyTable } from "./cli-storage";
import { publishNotebook } from "./publications";
import { LIMITS, validateFiles, validatePath } from "./validate";

const reviewSchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.maxTitleLength),
  mode: z.enum(["presentation", "full", "reproducible"]),
  verified: z.boolean().optional(),
  kind: z.enum(["notebook", "dataset", "artifact"]),
  visibility: z.enum(["private", "unlisted", "public"]),
  source: z.object({ entry: z.string(), files: z.record(z.string(), z.string()) }),
  target: z.string().optional(),
  tables: z.array(z.object({ name: z.string(), bytes: z.number(), sha256: z.string() })),
});
const id = z.string().regex(/^[a-zA-Z0-9]{12}$/);
const envelope = z.object({
  account: z.string(),
  review: reviewSchema,
  base: z.object({ notebookId: id, id, revision: z.string().regex(/^[1-9]\d{0,8}$/), version: z.number().int().positive() }).optional(),
});
type Review = Pick<CliReview, keyof z.infer<typeof reviewSchema>>;
interface Plan {
  expires: number;
  notebookId: string;
  review: Review;
  manifest: CliManifest;
  base?: z.infer<typeof envelope>["base"];
}
type Stored = Plan | { expires: number; receipt: CliReceipt };
const json = (body: unknown) => Response.json(body, { headers: { "Cache-Control": "private, no-store" } });
const conflict = () => new DraftConflict("The notebook or release changed. Review the latest version before updating.");

async function body(request: Request, limit: number) {
  const bytes = await readBytes(request, limit, () => new ApiError(413, "too_large", "Review is too large."));
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }
  catch { throw badRequest("Expected a JSON object."); }
}

async function previous(s: Services, owner: string, plan: Plan) {
  if (!plan.base) return {};
  const { id, version, notebookId, revision } = plan.base;
  const p = await publicationById(s, id);
  if (!p || p.owner_id !== owner || (p.notebook_id !== notebookId && p.notebook_id !== "local:" + notebookId)) throw notFound();
  if (p.version !== version || p.kind !== plan.review.kind) throw conflict();
  if (localSource(p.notebook_id)) {
    if (revision !== String(version)) throw conflict();
    return { current: (await readSnapshot(s, p))?.source, p };
  }
  // Legacy CLI receipts also guard the former hosted draft against web edits.
  const current = await notebooks(s.db, owner).read(notebookId);
  if (current.revision !== revision) throw conflict();
  return { current, p };
}

// A results-only notebook is already projected by the CLI. For a result
// landing page, retain the rest of the document only with full access.
function sharingFor(review: Review) {
  return review.kind === "notebook" || review.mode !== "presentation" ? "full" : "final";
}

function bindingFor(p: Publication | undefined, target: Target, review: Review) {
  if (!p) return;
  // A dataset changes representation across scopes. Its standalone source
  // is a frozen input, while the full source may be a named SQL/Python output.
  if (localSource(p.notebook_id) && p.kind === "dataset" && p.sharing !== sharingFor(review))
    return { ...p, uid: target.uid ?? null, output: target.output ?? null };
  if (p.uid !== (target.uid ?? null) || p.output !== (target.output ?? null)) throw conflict();
  return p;
}

// Normalize the projected local document before requesting any bytes. A client
// cannot bind a table by guessing an existing frozen input ID or storage key.
async function prepare(s: Services, owner: string, plan: Plan) {
  const { review } = plan;
  const { current, p } = await previous(s, owner, plan);
  const entry = validatePath(review.source.entry);
  if (!entry.endsWith(".notebook.md") || !Object.hasOwn(review.source.files, entry)) throw badRequest("Expected a notebook.");
  const files = validateFiles(review.source.files, entry);
  validateTables(review.tables);
  try {
    const doc = parseNotebook(files[entry]);
    const declared = new Set([entry]);
    if (doc.run === "local" && review.mode !== "presentation") declared.add("requirements.txt");
    for (const alias of Object.keys(doc.inputs)) doc.inputs[alias] = "frozen/" + newId() + "@1";
    const { compile } = await import("@models/compile");
    for (const block of doc.blocks) {
      if (!("source" in block)) continue;
      if (block.source.type === "published") throw Error("Use a local implementation for " + block.id);
      if (block.source.type === "file") declared.add(resolveFile(entry, block.source.path));
      if (!isArtifact(block)) continue;
      const result = await compile({ "model.tsx": blockCode({ entry, files }, block) }, { entry: "model.tsx" });
      if (!result.ok) throw Error(block.id + ": " + result.diagnostics[0].message);
    }
    if (Object.keys(files).some(path => !declared.has(path))) throw Error("Unexpected file outside the notebook.");
    // Standalone dataset snapshots rename their sole input to "result".
    if (p?.kind === "dataset" && p.sharing === "final" && p.uid && localSource(p.notebook_id)) {
      const input = doc.blocks.find(b => b.language === "input" && b.id === review.target);
      if (input?.language === "input") input.uid ??= p.uid;
    }
    files[entry] = serializeNotebook(doc);
    review.source = ensureBlockIds({ entry, files }, current);
    validateFiles(review.source.files, entry);
    computation(review.source);
    const normalized = parseNotebook(review.source.files[entry]);
    const target = targets(normalized).find(t => t.kind === review.kind &&
      (t.kind === "notebook" ? !review.target : t.name === review.target));
    if (!target) throw Error("Invalid release target.");
    bindingFor(p, target, review);
    const sharing = sharingFor(review);
    const names = exposedTables(normalized, target, sharing);
    const submitted = new Set(review.tables.map(t => t.name));
    if (submitted.size !== names.length || names.some(n => !submitted.has(n)) ||
        Object.keys(doc.inputs).some(n => !submitted.has(n))) throw Error("Review all required tables and only those tables.");
    const publication = project(review.source, sharing === "full", target.kind === "artifact" ? target.block : undefined, target.table);
    validateFiles(publication.files, publication.entry);
  } catch (error) {
    if (error instanceof DraftConflict) throw error;
    throw badRequest(error instanceof Error ? error.message : "Invalid projected notebook.");
  }
}

// The retained inventory uses the same owner-scoped immutable bytes as the
// release. Working-set cleanup only deletes private runs/ keys.
async function importRun(s: Services, owner: string, source: NotebookRevision,
                         review: Review, keys: Map<string, string>) {
  const { id: notebook, revision } = source;
  const id = newId();
  const inputs = parseNotebook(source.files[source.entry]).inputs;
  const previous = await workingSet(s.db, s.artifacts, owner, notebook, true);
  const tables = review.tables.map(({ name, bytes }) => ({ run: id, name, bytes, key: keys.get(name)! }));
  const now = Date.now();
  const row = await s.db.insertInto("notebook_run").values({
    id, notebook_id: notebook, revision, owner_id: owner, worker_id: "local-cli",
    status: "completed", created_at: now, finished_at: now,
    input_versions: JSON.stringify(inputs), outputs: JSON.stringify([...keys.keys()]),
    ...storageUpdate(previous, tables),
  }).onConflict(c => c.doNothing()).returning("id").executeTakeFirst();
  if (!row) throw conflict();
  await sweep(s.db, s.artifacts, owner, notebook).catch(() => console.warn("Deferred cleanup of previous notebook results."));
  s.events?.publish(owner, { notebook });
  return id;
}

async function finalize(s: Services, owner: string, plan: Plan): Promise<CliReceipt> {
  const { review, base, notebookId } = plan;
  const { entry, files } = review.source;
  const doc = parseNotebook(files[entry]);
  const keys = new Map<string, string>();
  for (const table of review.tables) keys.set(table.name, await verifyTable(s.artifacts, owner, table));
  const { p } = await previous(s, owner, plan);
  const local = !p || localSource(p.notebook_id);
  let source: NotebookRevision;
  let runId: string | undefined;
  if (local) {
    source = { id: "local:" + notebookId, revision: String((p?.version ?? 0) + 1), title: review.title, entry, files };
  } else {
    const inputs = Object.entries(doc.inputs).map(([name, ref]) =>
      ({ id: ref.split("/")[1].split("@")[0], owner_id: owner, object_key: keys.get(name)! }));
    for (let i = 0; i < inputs.length; i += 25) {
      await s.db.insertInto("frozen_input").values(inputs.slice(i, i + 25))
        .onConflict(c => c.column("id").doNothing()).execute();
    }
    source = await notebooks(s.db, owner).save({ title: review.title, entry, files },
      base && { id: notebookId, revision: base.revision }, notebookId);
    runId = await importRun(s, owner, source, review, keys);
  }
  const target = targets(doc).find(t => t.kind === review.kind && (t.kind === "notebook" || t.name === review.target))!;
  const sharing = sharingFor(review);
  const publication = await publishNotebook(s, owner, {
    notebookId: source.id, revision: source.revision, version: base?.version, runId,
    title: review.title, description: p?.description, visibility: review.visibility,
    name: target.name, kind: target.kind, sharing, confirmed: true, tables: exposedTables(doc, target, sharing),
  }, bindingFor(p, target, review), {
    includeRequirements: doc.run === "local" && review.mode !== "presentation",
    manifest: plan.manifest,
    local: local ? { source, keys, sizes: new Map(review.tables.map(t => [t.name, t.bytes])) } : undefined,
  });
  return { notebookId, revision: source.revision, id: publication.id, version: publication.version, url: viewerPath(publication) };
}

export function cliApi(request: Request, s: Services, operation: string) {
  return handle(async () => {
    const { user: { id: owner } } = await requireUser(request, s, { sessionOnly: true });
    if (operation === "destinations" && request.method === "GET") {
      const ids = z.array(id).min(1).max(25).safeParse(new URL(request.url).searchParams.getAll("id"));
      if (!ids.success) throw badRequest("Choose valid publication IDs.");
      const rows = await s.db.selectFrom("publication as p").innerJoin("publication_release as r",
        j => j.onRef("p.id", "=", "r.publication_id").onRef("p.version", "=", "r.version"))
        .leftJoin("artifact as a", j => j.onRef("p.id", "=", "a.id").onRef("p.owner_id", "=", "a.owner_id"))
        .selectAll("p").select(["r.snapshot", "r.revision", "a.presentation"]).where("p.id", "in", ids.data)
        .where("p.owner_id", "=", owner).orderBy("p.updated_at", "desc").execute();
      return json(rows.map(p => {
        const snapshot = JSON.parse(p.snapshot) as Snapshot;
        return {
          id: p.id, notebookId: p.notebook_id.replace(/^local:/, ""), version: p.version,
          revision: localSource(p.notebook_id) ? String(p.version) : p.revision,
          title: p.title, visibility: p.visibility, kind: p.kind, url: viewerPath(p),
          icon: card(p.presentation).presentation?.icon,
          manifest: snapshot.manifest,
          items: otherResults(p, snapshot),
          resultsOnly: snapshot.sharing === "final" || snapshot.manifest?.mode === "presentation",
        } satisfies CliDestination;
      }));
    }
    const method = operation === "part" ? "PUT" : "POST";
    if (request.method !== method) return methodNotAllowed(method);
    const prefix = "staging/cli/plans/" + createHash("sha256").update(owner).digest("hex") + "/";
    if (operation === "plan") {
      const result = envelope.safeParse(await body(request, 2 * LIMITS.maxTotalBytes));
      if (!result.success) throw badRequest("Invalid publication review.");
      const { account, review, base } = result.data;
      if (account !== owner) throw conflict();
      const token = newId(32);
      const manifest: CliManifest = {
        mode: review.mode,
        ...(review.mode !== "presentation" && review.verified && { verified: true }),
        files: Object.fromEntries(Object.entries(review.source.files).map(([name, text]) =>
          [name, createHash("sha256").update(text).digest("hex")])),
        tables: Object.fromEntries(review.tables.map(t => [t.name, t.sha256])),
      };
      const plan: Plan = { review, base, manifest, notebookId: base?.notebookId ?? newId(), expires: Date.now() + 60 * 60 * 1000 };
      await prepare(s, owner, plan);
      const parts = await planParts(s.artifacts, owner, review.tables);
      await s.artifacts.put(prefix + token, JSON.stringify(plan));
      return json({ plan: token, parts });
    }
    if (operation !== "part" && operation !== "finalize") throw notFound();
    const query = new URL(request.url).searchParams;
    const token = operation === "part" ? query.get("plan")
      : z.object({ plan: z.string() }).safeParse(await body(request, 1024)).data?.plan;
    if (!token || !/^[A-Za-z0-9]{32}$/.test(token)) throw notFound();
    const key = prefix + token;
    const object = await s.artifacts.get(key);
    if (!object) throw notFound();
    const plan: Stored = JSON.parse(new TextDecoder().decode(await object.arrayBuffer()));
    if (plan.expires < Date.now()) throw new ApiError(410, "expired", "Review the files again to resume.");
    if ("receipt" in plan) {
      if (operation === "finalize") return json(plan.receipt);
      throw notFound();
    }
    if (operation === "part") {
      const table = plan.review.tables.find(t => t.name === query.get("name"));
      if (!table || !query.has("offset")) throw badRequest("Expected a planned table and offset.");
      await putPart(s.artifacts, owner, table, Number(query.get("offset")), request);
      return new Response(null, { status: 204 });
    }
    const receipt = await finalize(s, owner, plan);
    await s.artifacts.put(key, JSON.stringify({ expires: plan.expires, receipt }));
    return json(receipt);
  });
}
