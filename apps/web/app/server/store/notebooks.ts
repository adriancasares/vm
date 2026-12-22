import type { Kysely } from "kysely";
import type { NotebookRevision } from "@models/protocol";
import { DraftConflict, NotFoundError } from "./store";
import type { Database } from "./schema";
import { newId } from "./id";

export function notebooks(db: Kysely<Database>, owner: string) {
  const owned = () => db.selectFrom("notebook_revision").where("owner_id", "=", owner);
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

  return {
    read,
    async head(id: string) {
      const row = await owned().select("version").where("id", "=", id)
        .orderBy("version", "desc").limit(1).executeTakeFirst();
      if (!row) throw new NotFoundError();
      return String(row.version);
    },
    async list() {
      const heads = owned().select(["id", db.fn.max("version").as("latest")]).groupBy("id").as("heads");
      return owned().innerJoin(heads, join => join.onRef("heads.id", "=", "notebook_revision.id")
        .onRef("heads.latest", "=", "version"))
        .select(["notebook_revision.id", "title", "entry", "version"])
        .orderBy("created_at", "desc").execute();
    },
    async save(source: Omit<NotebookRevision, "id" | "revision">, base?: { id: string; revision: string }) {
      const current = base && await read(base.id);
      if (base && current?.revision !== base.revision) throw new DraftConflict();
      const id = current?.id ?? newId();
      const version = Number(current?.revision ?? 0) + 1;
      // One immutable insert. Concurrent writes to the same parent compete for the same key.
      const saved = await db.insertInto("notebook_revision").values({
        id, owner_id: owner, version, entry: source.entry, title: source.title,
        files: JSON.stringify(source.files), created_at: Date.now(),
      }).onConflict(c => c.columns(["id", "version"]).doNothing()).returning("version").executeTakeFirst();
      if (!saved) throw new DraftConflict();
      return { ...source, id, revision: String(version) };
    },
  };
}
