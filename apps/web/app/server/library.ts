import type { StateIcon, Visibility } from "@models/protocol";
import { bundled } from "./catalog";
import { badRequest, notFound } from "./http";
import { localSource, publicationById } from "./publications";
import type { Services } from "./services";
import { notebooks } from "./store/notebooks";

export interface Item {
  id: string;
  title: string;
  kind: "artifact" | "notebook" | "dataset" | "file";
  description: string;
  date: number;
  author?: string;
  visibility?: Visibility;
  icon?: StateIcon;
  thumbnail?: string;
  // Only the owner can see a link to the private working notebook.
  notebookId?: string;
  draft?: boolean;
  localRelease?: boolean;
  owned?: boolean;
  starred: number;
  viewed: number;
}

export async function activity(s: Services, user: string, id: string) {
  return s.db.selectFrom("library_activity").select(["starred", "viewed"])
    .where("user_id", "=", user).where("content_id", "=", id).executeTakeFirst();
}

export async function recordActivity(s: Services, user: string, id: string, intent: string) {
  if (!/^[a-zA-Z0-9]{12}$/.test(id) || !["star", "unstar", "view"].includes(intent)) throw badRequest("Invalid activity");
  const p = await publicationById(s, id);
  const own = p ? p.owner_id === user
    : !!await s.db.selectFrom("notebook_revision").select("id").where("owner_id", "=", user)
        .where("id", "=", id).limit(1).executeTakeFirst()
      || !!await s.db.selectFrom("dataset").select("id").where("owner_id", "=", user)
        .where("id", "=", id).where("status", "!=", "pending").executeTakeFirst()
      || (await s.store.getArtifact(id))?.ownerId === user;
  if (!own) {
    if (intent === "view") throw notFound();
    const visible = p ? p.visibility === "public" && p.version > 0
      : await s.store.getArtifact(id).then(a => a?.visibility === "public" && a.publishedHash);
    if (!visible) throw notFound();
  }
  const change = intent === "view" ? { viewed: Date.now() } : { starred: intent === "star" ? Date.now() : 0 };
  await s.db.insertInto("library_activity").values({ user_id: user, content_id: id, starred: 0, viewed: 0, ...change })
    .onConflict(c => c.columns(["user_id", "content_id"]).doUpdateSet(change)).execute();
}

// The prototype filters the visible metadata in memory. Never send working
// source, private notebook IDs of other authors or stale star targets.
export async function library(s: Services, user?: string) {
  const [marks, drafts, files, gallery, mine, releases] = await Promise.all([
    user ? s.db.selectFrom("library_activity").selectAll().where("user_id", "=", user).execute() : [],
    user ? notebooks(s.db, user).listWithDates() : [],
    user ? s.store.datasets.list(user, 0, 2147483647) : [],
    s.store.listPublicArtifacts({ limit: 2147483647, offset: 0, viewerId: user }),
    user ? s.store.listArtifactsByOwner(user, { limit: 2147483647, offset: 0 }) : [],
    s.db.selectFrom("publication as p").leftJoin("user", "user.id", "p.owner_id")
      .selectAll("p").select("user.name as author")
      .where(eb => eb.or([eb("p.owner_id", "=", user ?? ""),
        eb.and([eb("p.visibility", "=", "public"), eb("p.version", ">", 0)])])).execute(),
  ]);
  const byId = new Map(marks.map(m => [m.content_id, m]));
  const items = new Map<string, Item>();
  function add(item: Omit<Item, "starred" | "viewed">) {
    const mark = byId.get(item.id);
    items.set(item.id, { ...item, starred: Number(mark?.starred ?? 0), viewed: Number(mark?.viewed ?? 0) });
  }
  for (const { publication: p } of bundled.values()) {
    add({ id: p.id, title: p.title, kind: p.kind, description: p.description, date: 0, author: "Models", visibility: "public" });
  }
  for (const d of drafts) add({ id: d.id, title: d.title, kind: "notebook", description: "", date: d.date,
    owned: true, draft: true, icon: d.icon });
  for (const f of files) add({ id: f.id, title: f.name, kind: "file", description: f.rows + " rows · " + f.columns + " columns",
    date: f.createdAt, owned: true });
  const bindings = new Map(releases.map(p => [p.id, p]));
  for (const a of gallery) {
    add({ id: a.id, title: a.title, kind: "artifact", date: a.revisionAt, visibility: "public", author: a.author ?? undefined,
      description: a.presentation?.description ?? "", icon: a.presentation?.icon, thumbnail: a.presentation?.thumbnail });
  }
  for (const a of mine) {
    const p = bindings.get(a.id);
    if (!a.publishedHash && p) continue; // The draft is already represented by its notebook.
    add({ id: a.id, title: a.title, kind: "artifact", date: items.get(a.id)?.date ?? a.updatedAt, owned: true,
      visibility: a.publishedHash ? a.visibility : undefined, ...(p && localSource(p.notebook_id) ? { localRelease: true } : { notebookId: p?.notebook_id }), author: items.get(a.id)?.author,
      description: a.presentation?.description ?? "", icon: a.presentation?.icon, thumbnail: a.presentation?.thumbnail });
  }
  for (const p of releases) {
    if (p.kind === "artifact" || !p.version) continue;
    const owned = p.owner_id === user;
    add({ id: p.id, title: p.title, kind: p.kind, description: p.description, author: p.author ?? undefined,
      date: Number(p.updated_at), visibility: p.visibility, owned,
      notebookId: owned && !localSource(p.notebook_id) ? p.notebook_id : undefined,
      localRelease: owned && localSource(p.notebook_id) });
  }
  return [...items.values()];
}
