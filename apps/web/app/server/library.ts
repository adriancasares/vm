import type { StateIcon, Visibility } from "@models/protocol";
import type { PublishedLibrary } from "../lib/library";
import { bundled } from "./catalog";
import { badRequest, notFound } from "./http";
import { publicationById } from "./publications";
import type { Services } from "./services";

export interface Item {
  id: string;
  title: string;
  kind: "artifact" | "notebook" | "dataset";
  description: string;
  date: number;
  author?: string;
  visibility?: Visibility;
  icon?: StateIcon;
  thumbnail?: string;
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
    : (await s.store.getArtifact(id))?.ownerId === user;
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

/** Same ownership and release rules as My publications, without querying the public catalog. */
export async function publishedLibrary(s: Services, account: string): Promise<PublishedLibrary> {
  const [artifacts, releases] = await Promise.all([
    s.db.selectFrom("artifact").select(["id", "title", "visibility"])
      .where("owner_id", "=", account).where("published_hash", "is not", null).execute(),
    s.db.selectFrom("publication").select(["id", "title", "visibility", "kind"])
      .where("owner_id", "=", account).where("kind", "!=", "artifact").where("version", ">", 0).execute(),
  ]);
  const publications = [...artifacts.map(a => ({ ...a, kind: "artifact" as const })), ...releases];
  return { account, publications: publications.sort((a, b) => a.title.localeCompare(b.title)) };
}

// The prototype filters the visible metadata in memory: public releases plus
// everything the viewer has published. Never send stale star targets.
export async function library(s: Services, user?: string) {
  const [marks, gallery, mine, releases] = await Promise.all([
    user ? s.db.selectFrom("library_activity").selectAll().where("user_id", "=", user).execute() : [],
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
  for (const a of gallery) {
    add({ id: a.id, title: a.title, kind: "artifact", date: a.revisionAt, visibility: "public", author: a.author ?? undefined,
      description: a.presentation?.description ?? "", icon: a.presentation?.icon, thumbnail: a.presentation?.thumbnail });
  }
  for (const a of mine) {
    if (!a.publishedHash) continue; // Unfinished drafts from the retired editor still open at their own link.
    add({ id: a.id, title: a.title, kind: "artifact", date: items.get(a.id)?.date ?? a.updatedAt, owned: true,
      visibility: a.visibility, author: items.get(a.id)?.author,
      description: a.presentation?.description ?? "", icon: a.presentation?.icon, thumbnail: a.presentation?.thumbnail });
  }
  for (const p of releases) {
    if (p.kind === "artifact" || !p.version) continue;
    add({ id: p.id, title: p.title, kind: p.kind, description: p.description, author: p.author ?? undefined,
      date: Number(p.updated_at), visibility: p.visibility, owned: p.owner_id === user });
  }
  return [...items.values()];
}
