import { bundled, readTableObject } from "../catalog";
import { parseNotebook } from "@models/notebook";
import type { NotebookRevision, Visibility } from "@models/protocol";
import { exposedTables, type Listing, type Sharing, type Target } from "../../notebook/targets";
import { materializeArtifact } from "../artifact-notebook";
import { publishedModule } from "../compiled";
import { badRequest, handle, methodNotAllowed, notFound, readJson } from "../http";
import { advance, fromCli, frozenAlias, project, publicationById, readSnapshot, withdraw, type Publication, type Snapshot } from "../publications";
import type { Services } from "../services";
import { checkCsrf, getCaller, requireUser } from "../session";
import { newId } from "../store/id";
import { DraftConflict } from "../store/store";
import { validateFiles } from "./validate";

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
    primary: snapshot.primary, tableBytes: snapshot.tableBytes, local: p.owner_id === viewer && fromCli(p, snapshot) };
}

export interface Release {
  source: NotebookRevision;
  title: string;
  description: string;
  visibility: Visibility;
  sharing: Sharing;
  target: Target;
  /** Reviewed table name -> its verified, immutable object. */
  tables: Map<string, { key: string; bytes: number }>;
  includeRequirements: boolean;
  manifest: Snapshot["manifest"];
}

/** Publish a reviewed upload as a new page, or as the next version of `existing`. */
export async function publishRelease(s: Services, owner: string, release: Release, existing?: Publication) {
  const { source, title, description, visibility, sharing, target, manifest } = release;
  const doc = parseNotebook(source.files[source.entry]);
  const { kind, uid, output, block, table } = target;
  if ((kind === "notebook" ? sharing !== "full" : !uid)) throw badRequest("Choose a valid target.");
  if (existing && (existing.kind !== kind || existing.uid !== (uid ?? null) || existing.output !== (output ?? null))) {
    throw badRequest("The original block or output is missing.");
  }
  const full = sharing === "full";
  const visual = kind === "artifact" ? block : undefined;
  const projection = project(source, full, visual, table);
  if (release.includeRequirements && full && Object.hasOwn(source.files, "requirements.txt")) {
    projection.files["requirements.txt"] = source.files["requirements.txt"];
  }
  validateFiles(projection.files, projection.entry);
  const tables: Record<string, string> = {};
  const tableBytes: Record<string, number> = {};
  for (const name of exposedTables(doc, target, sharing)) {
    const { key, bytes } = release.tables.get(name)!;
    const alias = full ? name : frozenAlias(visual);
    tables[alias] = key;
    tableBytes[alias] = bytes;
  }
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
  const updated = await advance(s, { ...p, title, description, notebook_id: source.id }, source.revision, {
    source: projection, manifest, tables, tableBytes, primary: full ? table : Object.keys(tables)[0], hash, sharing, visibility,
  });
  if (artifact && hash) await s.store.publish(p.id, hash, { title, visibility,
    presentation: { ...artifact.presentation, description: description || undefined } });
  return summary(updated);
}

// Restore bytes from the reviewed release, even if its original files are gone. Keep today's title, audience and draft, and append a new version.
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
    const { user } = await requireUser(request, s);
    if (request.method !== "POST") return methodNotAllowed("GET, POST");
    const body = await readJson(request);
    if (id && bundled.has(id)) throw notFound();
    const existing = id ? await publicationById(s, id) : undefined;
    // The oldest site-made artifacts have no publication row or versions.
    if (id && !existing && operation === "withdraw") {
      const a = await s.store.getArtifact(id);
      if (!a?.publishedHash || a.ownerId !== user.id) throw notFound();
      await s.store.publish(a.id, a.publishedHash, { visibility: "private" });
      return new Response(null, { status: 204, headers });
    }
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
    throw notFound();
  });
}
