import { bundled, readTableObject } from "../catalog";
import { parseNotebook, serializeNotebook } from "@models/notebook";
import type { NotebookRevision } from "@models/protocol";
import { computation, datasetReference, inputRefs, sameComputation } from "../../notebook/plan";
import { exposedTables, notebookItems, targets, type Listing, type OwnedPublication } from "../../notebook/targets";
import { materializeArtifact } from "../artifact-notebook";
import { publishedModule } from "../compiled";
import { badRequest, handle, methodNotAllowed, notFound, readJson } from "../http";
import { advance, frozenAlias, localSource, project, publicationById, readSnapshot, withdraw, type Publication, type Snapshot } from "../publications";
import type { Services } from "../services";
import { checkCsrf, getCaller, requireUser } from "../session";
import { executionStore } from "../store/execution";
import { newId } from "../store/id";
import { notebooks } from "../store/notebooks";
import { DraftConflict } from "../store/store";
import { cardDescription } from "./presentation";
import { checkInputs } from "./request-run";
import { optionalString, optionalVisibility, validateFiles } from "./validate";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (value: unknown, status = 200) => Response.json(value, { headers, status });

function summary({ id, kind, title, description, version, visibility, sharing }: Publication): Listing {
  return { id, kind, title, description, version, visibility, sharing };
}

export async function catalog(s: Services, owner?: string, query = "", mine = false, offset = 0) {
  const q = query.trim().toLowerCase();
  let rows = s.db.selectFrom("publication").selectAll().where("kind", "=", "dataset").where("version", ">", 0);
  if (mine && owner) rows = rows.where("owner_id", "=", owner);
  else rows = rows.where(eb => eb.or([
    eb("visibility", "=", "public"),
    eb.and([eb("id", "=", query), eb("visibility", "=", "unlisted")]),
    ...(owner ? [eb("owner_id", "=", owner)] : []),
  ]));
  if (q) rows = rows.where(eb => eb.or([eb("id", "=", query),
    eb(eb.fn<string>("lower", ["title"]), "like", "%" + q + "%")]));
  const official = mine ? [] : [...bundled.values()].map(r => r.publication)
    .filter(p => p.id === query || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  const page = official.slice(offset, offset + 21);
  if (page.length < 21) {
    page.push(...await rows.orderBy("updated_at", "desc").orderBy("id").limit(21 - page.length)
      .offset(Math.max(0, offset - official.length)).execute());
  }
  return page.map(p => ({ ...summary(p), ...(bundled.has(p.id) && { official: true }) }));
}

async function owned(s: Services, owner: string, notebook: string): Promise<OwnedPublication[]> {
  const rows = await s.db.selectFrom("publication as p")
    .leftJoin("publication_release as r", j => j.onRef("p.id", "=", "r.publication_id").onRef("p.version", "=", "r.version"))
    .selectAll("p").select(["r.revision", "r.snapshot"])
    .where("p.notebook_id", "=", notebook).where("p.owner_id", "=", owner).orderBy("p.updated_at", "desc").execute();
  return rows.map(p => {
    const snapshot: Snapshot | undefined = p.snapshot ? JSON.parse(p.snapshot) : undefined;
    const source = snapshot?.source;
    // The draft may have renamed or removed blocks since the last release.
    const items = p.kind === "notebook" && snapshot && source
      ? notebookItems(parseNotebook(source.files[source.entry]), Object.keys(snapshot.tables)) : undefined;
    return { ...summary(p), uid: p.uid, output: p.output, items,
      revision: p.revision ?? undefined, runId: snapshot?.runId };
  });
}

export async function visibleRelease(s: Services, id: string, viewer?: string, version?: number) {
  const p = await publicationById(s, id);
  if (!p || !p.version || (p.visibility === "private" && viewer !== p.owner_id)) throw notFound();
  const historical = version !== undefined && version !== p.version;
  if (historical && viewer !== p.owner_id) throw notFound();
  const snapshot = await readSnapshot(s, p, version);
  if (!snapshot) throw notFound();
  if (!historical && p.kind === "artifact") {
    const artifact = await s.store.getArtifact(id);
    if (!artifact || artifact.publishedHash !== snapshot.hash ||
        (artifact.visibility === "private" && artifact.ownerId !== viewer)) throw notFound();
  }
  return { p, snapshot, version: version ?? p.version };
}

export function publicView(p: Publication, snapshot: Snapshot, viewer?: string) {
  return { ...summary(p), source: snapshot.source, tables: Object.keys(snapshot.tables),
    primary: snapshot.primary, tableBytes: snapshot.tableBytes, notebookId: p.owner_id === viewer && !localSource(p.notebook_id) ? p.notebook_id : undefined };
}

// Validate the exact reviewed run, including the saved transitive computation
// and resolved input versions. Never accept a client-supplied object key.
async function freeze(s: Services, owner: string, source: NotebookRevision, runId: unknown,
  names: string[], target?: string, aliasName = "result") {
  const tables: Record<string, string> = {};
  const tableBytes: Record<string, number> = {};
  if (!names.length) return { tables };
  const queue = executionStore(s.db);
  const run = typeof runId === "string" && await queue.get(owner, runId);
  if (!run || run.notebookId !== source.id || run.status !== "completed" || !names.every(n => run.outputs.includes(n))) {
    throw badRequest("Run the selected blocks first. Use Run all for the entire notebook.");
  }
  const base = await notebooks(s.db, owner).read(source.id, run.revision);
  const plan = computation(source, target);
  let previous;
  try { previous = computation(base, target); }
  catch { throw badRequest("Run again to compute this new output."); }
  const status = await checkInputs(s, owner, inputRefs(plan.inputs));
  if (!sameComputation(plan, previous) ||
      Object.entries(plan.inputs).some(([alias, ref]) => !status[ref] || status[ref] !== datasetReference(run.inputs?.[alias] ?? ""))) {
    throw badRequest("The results are stale. Run again and review the new tables.");
  }
  // Each completed upload has its own immutable prefix. Keep one independent
  // release copy across edits, aliases and publications using the same output.
  for (const name of names) {
    const key = await queue.outputKey(owner, run.id, name);
    if (!key) throw badRequest("Missing result " + name + ". Run again.");
    const alias = target ? aliasName : name;
    if (run.sizes?.[name] != null) tableBytes[alias] = run.sizes[name];
    // Verified local imports already have owner-scoped immutable release keys.
    if (key.startsWith("releases/cli/")) {
      tables[alias] = key;
      continue;
    }
    const copy = "releases/" + key;
    if (!await s.artifacts.head(copy)) {
      const file = await s.artifacts.get(key);
      if (!file) throw badRequest("Missing result " + name + ". Run again.");
      await s.artifacts.put(copy, await file.arrayBuffer());
    }
    tables[alias] = copy;
  }
  return { tables, tableBytes, runId: run.id };
}

export async function publishNotebook(s: Services, owner: string, body: Record<string, unknown>, existing?: Publication,
                                      options?: { includeRequirements: boolean; manifest?: Snapshot["manifest"];
                                        local?: { source: NotebookRevision; keys: Map<string, string>; sizes: Map<string, number> } }) {
  if (typeof body.notebookId !== "string") throw badRequest("Choose a notebook.");
  const source = options?.local?.source ?? await notebooks(s.db, owner).read(body.notebookId);
  if (source.revision !== body.revision || (existing && (existing.notebook_id !== source.id || existing.version !== body.version))) {
    throw new DraftConflict("The notebook or publication changed. Review the latest version.");
  }
  const title = optionalString(body.title, "title", 200)?.trim();
  if (!title) throw badRequest("Enter a title.");
  const description = cardDescription(body.description) ?? "";
  const visibility = optionalVisibility(body.visibility) ?? "private";
  const sharing = body.sharing;
  if (sharing !== "full" && sharing !== "final") throw badRequest("Choose what to share.");
  let doc;
  try { doc = parseNotebook(source.files[source.entry]); }
  catch { throw badRequest("Fix notebook errors before publishing."); }
  const target = targets(doc).find(t => t.kind === body.kind && t.name === body.name);
  if (!target || (target.kind === "notebook" ? sharing !== "full" : !target.uid)) throw badRequest("Choose a valid target.");
  const { kind, uid, output, block, table } = target;
  if (existing && (existing.kind !== kind || existing.uid !== (uid ?? null) || existing.output !== (output ?? null))) {
    throw badRequest("The original block or output is missing.");
  }
  const names = exposedTables(doc, target, sharing);
  if (visibility !== "private" && (body.confirmed !== true || JSON.stringify(body.tables) !== JSON.stringify(names))) {
    throw badRequest("Review the source and every shared table before publishing.");
  }
  const full = sharing === "full";
  const visual = kind === "artifact" ? block : undefined;
  let projection;
  try {
    computation(source, full ? undefined : target.name.split(".")[0]);
    projection = project(source, full, visual, table);
    if (options?.includeRequirements && full && doc.run === "local" && Object.hasOwn(source.files, "requirements.txt"))
      projection.files["requirements.txt"] = source.files["requirements.txt"];
    validateFiles(projection.files, projection.entry);
  } catch (e) { throw badRequest((e as Error).message); }
  // The CLI upload has already verified each complete object against the
  // reviewed manifest. Use those immutable keys without creating a working run.
  const local = options?.local;
  const alias = (name: string) => full ? name : frozenAlias(visual);
  const frozen = local ? {
    tables: Object.fromEntries(names.map(name => [alias(name), local.keys.get(name)!])),
    tableBytes: Object.fromEntries(names.map(name => [alias(name), local.sizes.get(name)!])),
  } : await freeze(s, owner, source, body.runId, names,
    full ? undefined : table?.split(".")[0], frozenAlias(visual));
  const artifact = visual && await materializeArtifact(s, source, visual, existing?.id, title, owner);
  const hash = artifact?.draftHash ?? undefined;
  if (artifact && hash) {
    const module = await publishedModule(s, artifact, hash);
    if (!module.ok) throw badRequest(module.diagnostics[0].message);
  }
  const p = existing ?? await s.db.insertInto("publication").values({
    id: artifact?.id ?? newId(), owner_id: owner, notebook_id: source.id, kind,
    uid: uid ?? null, output: output ?? null, title, description, version: 0,
    sharing, visibility: "private", updated_at: Date.now(),
  }).returningAll().executeTakeFirstOrThrow();
  const updated = await advance(s, { ...p, title, description }, source.revision, {
    source: projection, manifest: options?.manifest, ...frozen, primary: full ? table : Object.keys(frozen.tables)[0], hash, sharing, visibility,
  });
  if (artifact && hash) await s.store.publish(p.id, hash, { title, visibility,
    presentation: { ...artifact.presentation, description: description || undefined } });
  return summary(updated);
}

export async function fork(s: Services, owner: string, p: Pick<Publication, "title">, snapshot: Snapshot) {
  const { entry, files } = snapshot.source;
  const doc = parseNotebook(files[entry]);
  for (const alias of Object.keys(doc.inputs)) {
    const id = newId();
    await s.db.insertInto("frozen_input").values({ id, owner_id: owner, object_key: snapshot.tables[alias] }).execute();
    doc.inputs[alias] = "frozen/" + id + "@1";
  }
  return notebooks(s.db, owner).save({ title: p.title, entry, files: { ...files, [entry]: serializeNotebook(doc) } });
}

// Restore bytes from the reviewed release, even if its original worker or files
// are gone. Keep today's title, audience and draft, and append a new version.
async function restore(s: Services, p: Publication, body: Record<string, unknown>) {
  if (body.version !== p.version || body.visibility !== p.visibility) throw new DraftConflict("Review the current audience.");
  if (typeof body.from !== "number" || body.from >= p.version || body.confirmed !== true) {
    throw badRequest("Review and confirm an earlier release.");
  }
  const snapshot = await readSnapshot(s, p, body.from);
  if (!snapshot) throw notFound();
  const { revision } = await s.db.selectFrom("publication_release").select("revision")
    .where("publication_id", "=", p.id).where("version", "=", body.from).executeTakeFirstOrThrow();
  const updated = await advance(s, p, revision, { ...snapshot, visibility: p.visibility });
  if (snapshot.hash) await s.store.publish(p.id, snapshot.hash, { visibility: p.visibility });
  return summary(updated);
}

export function publicationApi(request: Request, s: Services, id?: string, operation?: string) {
  return handle(async () => {
    const query = new URL(request.url).searchParams;
    if (request.method === "GET" || operation === "input" && request.method === "POST") {
      checkCsrf(request, s.env);
      const viewer = (await getCaller(request, s))?.user.id;
      if (!id) {
        if (query.has("notebook")) {
          const { user } = await requireUser(request, s, { sessionOnly: true });
          return json(await owned(s, user.id, query.get("notebook")!));
        }
        return json(await catalog(s, viewer, query.get("q") ?? ""));
      }
      const requested = query.has("version") ? Number(query.get("version")) : undefined;
      const { p, snapshot, version } = await visibleRelease(s, id, viewer, requested);
      if (!operation) return json({ ...publicView(p, snapshot, viewer), version, sharing: snapshot.sharing });
      const name = query.get("table") ?? snapshot.primary;
      if (!requested || !name || !Object.hasOwn(snapshot.tables, name)) throw notFound();
      const key = snapshot.tables[name];
      if (operation === "input" && request.method === "POST") {
        const ticket = await s.store.datasets.issueOutput(p.owner_id, key);
        return new Response(ticket, { headers });
      }
      if (operation !== "download") throw notFound();
      const object = await readTableObject(s, key);
      if (!object) throw notFound();
      return new Response(await object.arrayBuffer(), { headers: { ...headers, "Content-Type": "application/vnd.apache.arrow.file",
        "Content-Disposition": 'attachment; filename="' + name + '.arrow"' } });
    }
    const { user } = await requireUser(request, s, { sessionOnly: true });
    if (request.method !== "POST") return methodNotAllowed("GET, POST");
    const body = await readJson(request);
    if (id && operation === "fork") {
      const { p, snapshot } = await visibleRelease(s, id, user.id);
      if (body.version !== p.version) throw new DraftConflict("Refresh the release before forking.");
      return json(await fork(s, user.id, p, snapshot), 201);
    }
    if (id && bundled.has(id)) throw notFound();
    const existing = id ? await publicationById(s, id) : undefined;
    if (id && existing?.owner_id !== user.id) throw notFound();
    if (existing && operation === "restore") return json(await restore(s, existing, body));
    if (existing && operation === "withdraw") {
      if (body.version !== existing.version) throw new DraftConflict("Refresh before withdrawing.");
      await withdraw(s, existing);
      if (existing.kind === "artifact") {
        const a = await s.store.getArtifact(existing.id);
        if (a?.publishedHash) await s.store.publish(a.id, a.publishedHash, { visibility: "private" });
      }
      return new Response(null, { status: 204, headers });
    }
    if (operation) throw notFound();
    return json(await publishNotebook(s, user.id, body, existing), existing ? 200 : 201);
  });
}
