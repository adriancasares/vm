import { ensureBlockIds } from "@models/notebook";
import { syncNotebookArtifacts } from "./artifact-drafts";
import type { Kysely } from "kysely";
import type { NotebookRevision, StateIcon } from "@models/protocol";
import { DraftConflict, NotFoundError } from "./store";
import type { Database } from "./schema";
import { newId } from "./id";

export function notebooks(db: Kysely<Database>, owner: string) {
  const owned = () => db.selectFrom("notebook_revision").where("owner_id", "=", owner);
  const avatars = () => db.selectFrom("notebook_avatar").select(["notebook_id", "icon"]).where("owner_id", "=", owner);
  async function read(id: string, revision?: string): Promise<NotebookRevision> {
    let query = owned().where("id", "=", id);
    if (revision !== undefined) {
      if (!/^[1-9]\d{0,8}$/.test(revision)) throw new NotFoundError();
      query = query.where("version", "=", Number(revision));
    }
    const row = await query.selectAll().orderBy("version", "desc").limit(1).executeTakeFirst();
    if (!row) throw new NotFoundError();
    return { id, revision: String(row.version), entry: row.entry, title: row.title, files: JSON.parse(row.files) };
  }

  async function listWithDates() {
    const heads = owned().select(["id", db.fn.max("version").as("latest")]).groupBy("id").as("heads");
    const rows = await owned().innerJoin(heads, join => join.onRef("heads.id", "=", "notebook_revision.id")
      .onRef("heads.latest", "=", "version"))
      .leftJoin(avatars().as("avatars"), "avatars.notebook_id", "notebook_revision.id")
      .select(["notebook_revision.id", "title", "entry", "version", "avatars.icon", "created_at"])
      .orderBy("created_at", "desc").execute();
    return rows.map(({ icon, created_at, ...item }) => ({ ...item, date: Number(created_at), icon: icon ? JSON.parse(icon) as StateIcon : undefined }));
  }

  return {
    read,
    async icon(id: string): Promise<StateIcon | undefined> {
      const row = await avatars().where("notebook_id", "=", id).executeTakeFirst();
      if (row) return JSON.parse(row.icon);
    },
    async setIcon(id: string, icon: StateIcon) {
      if (!await owned().select("id").where("id", "=", id).executeTakeFirst()) throw new NotFoundError();
      const value = JSON.stringify(icon);
      await db.insertInto("notebook_avatar").values({ owner_id: owner, notebook_id: id, icon: value })
        .onConflict(c => c.columns(["owner_id", "notebook_id"]).doUpdateSet({ icon: value })).execute();
    },
    async head(id: string) {
      const row = await owned().select("version").where("id", "=", id)
        .orderBy("version", "desc").limit(1).executeTakeFirst();
      if (!row) throw new NotFoundError();
      return String(row.version);
    },
    listWithDates,
    async list() {
      return (await listWithDates()).map(({ date, ...item }) => item);
    },
    async save(source: Omit<NotebookRevision, "id" | "revision">, base?: { id: string; revision: string; replace?: boolean; skipArtifact?: string },
               reservedId?: string) {
      const current = base && await read(base.id);
      source = ensureBlockIds(source, current);
      if (base && current?.revision !== base.revision) throw new DraftConflict("A newer revision of this notebook was saved.");
      // Only the server may reserve an ID. Competing upload finalizations share one version-1 insert.
      const id = current?.id ?? reservedId ?? newId();
      const version = Number(current?.revision ?? 0) + 1;
      // One immutable insert. Concurrent writes to the same parent compete for the same key.
      const saved = await db.insertInto("notebook_revision").values({
        id, owner_id: owner, version, entry: source.entry, title: source.title,
        files: JSON.stringify(source.files), created_at: Date.now(),
      }).onConflict(c => c.columns(["id", "version"]).doNothing()).returning("version").executeTakeFirst();
      if (!saved) throw new DraftConflict("A newer revision of this notebook was saved.");
      // Autosaves replace their predecessor, except a revision that was run. Numbers
      // still advance, so anyone holding the old revision gets a conflict.
      if (base?.replace) {
        await db.deleteFrom("notebook_revision").where("id", "=", id).where("owner_id", "=", owner)
          .where("version", "=", version - 1)
          .where(eb => eb.not(eb.exists(eb.selectFrom("publication_release as r")
            .innerJoin("publication as p", "p.id", "r.publication_id").select("p.id")
            .where("p.notebook_id", "=", id).where("r.revision", "=", base.revision))))
          .where(eb => eb.not(eb.exists(eb.selectFrom("notebook_run").select("notebook_run.id")
            .where("notebook_id", "=", id).where("revision", "=", base.revision)))).execute();
      }
      const snapshot = { ...source, id, revision: String(version) };
      if (base) await syncNotebookArtifacts(db, owner, snapshot, base.skipArtifact);
      return snapshot;
    },
  };
}
