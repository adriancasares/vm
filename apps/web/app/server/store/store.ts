import { datasetStore } from "./datasets";
import type { Kysely, Selectable } from "kysely";
import type { ArtifactMeta, Presentation, Revision, Visibility } from "@models/protocol";
import { currentFace } from "../../publish/options";
import { newId } from "./id";
import { type ArtifactTable, type Database, type RevisionTable, toMs } from "./schema";

export class NotFoundError extends Error {
  override name = "NotFoundError";
}

export class DraftConflict extends Error {
  override name = "DraftConflict";
}

export interface CreateArtifactInput {
  /** A server-generated slot for a single-use creation grant. Never taken from the request. */
  reservedId?: string;
  ownerId: string;
  title: string;
  description?: string;
  visibility?: Visibility;
  runtime: string;
  entry: string;
  forkedFrom?: string | null;
}

export type PublishChanges = Partial<Pick<ArtifactMeta, "title" | "visibility" | "presentation">>;

interface Page { limit?: number; offset?: number }

interface GalleryArtifact {
  starred: boolean;
  id: string;
  title: string;
  revisionAt: number;
  author: string | null;
  presentation?: Presentation;
  ownerSettings?: Pick<ArtifactMeta, "visibility" | "draftHash" | "publishedHash">;
}

export interface Store {
  datasets: ReturnType<typeof datasetStore>;
  createArtifact(input: CreateArtifactInput): Promise<ArtifactMeta>;
  getArtifact(id: string): Promise<ArtifactMeta | null>;
  /** Public releases ordered by the viewer’s stars, then publication date. */
  listPublicArtifacts(opts?: Page & { viewerId?: string }): Promise<GalleryArtifact[]>;
  listStarredArtifacts(userId: string, opts?: Page): Promise<GalleryArtifact[]>;
  setStarred(userId: string, id: string, starred: boolean): Promise<boolean>;
  /** Starred first, then most recently updated. */
  listArtifactsByOwner(ownerId: string, opts?: Page): Promise<(ArtifactMeta & { starred: boolean })[]>;
  modelChoices(ownerId: string): Promise<Pick<ArtifactMeta, "id" | "title">[]>;
  saveRevision(
    artifactId: string,
    authorId: string,
    files: Record<string, string>,
    message?: string | null,
    baseHash?: string | null,
  ): Promise<Revision>;
  getRevision(artifactId: string, hash: string): Promise<Revision | null>;
  /** path → source. Empty object if the revision doesn't exist. */
  getRevisionFiles(artifactId: string, hash: string): Promise<Record<string, string>>;
  /** Newest first. */
  listRevisions(artifactId: string, opts?: { limit?: number }): Promise<Revision[]>;
  /** Point `published_hash` at an existing revision. */
  publish(artifactId: string, hash: string, changes?: PublishChanges): Promise<ArtifactMeta>;
}

/**
 * Content hash of a file set: sha256 (hex) over the files sorted by path
 * (code-unit order, not locale), serialised as JSON `[[path, source], …]` so
 * no separator can be forged by file contents.
 */
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export async function hashFiles(files: Record<string, string>): Promise<string> {
  const entries = Object.entries(files).sort(([a], [b]) => byCodeUnit(a, b));
  const bytes = new TextEncoder().encode(JSON.stringify(entries));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type ArtifactRow = Selectable<ArtifactTable>;
type RevisionRow = Selectable<RevisionTable>;

function toRevision(row: RevisionRow): Revision {
  return {
    hash: row.hash,
    artifactId: row.artifact_id,
    authorId: row.author_id,
    message: row.message,
    createdAt: toMs(row.created_at),
    files: JSON.parse(row.files) as string[],
  };
}

function toArtifact(row: ArtifactRow & { files: string | null }): ArtifactMeta {
  return {
    id: row.id,
    ...card(row.presentation),
    title: row.title,
    ownerId: row.owner_id,
    visibility: row.visibility,
    runtime: row.runtime,
    entry: row.entry,
    files: row.files ? (JSON.parse(row.files) as string[]) : [],
    draftHash: row.draft_hash,
    publishedHash: row.published_hash,
    forkedFrom: row.forked_from,
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
  };
}

export function card(json: string | null) {
  if (!json) return {};
  const presentation = JSON.parse(json) as Presentation;
  if (presentation.icon) {
    const { state, face, color, hat } = presentation.icon;
    presentation.icon = { state, face: currentFace(face), color, hat };
  }
  return { presentation };
}

export function createStore(db: Kysely<Database>): Store {
  // `files` on ArtifactMeta = the draft revision's file list.
  const selectArtifacts = () =>
    db
      .selectFrom("artifact")
      .leftJoin("revision", (j) =>
        j
          .onRef("revision.artifact_id", "=", "artifact.id")
          .onRef("revision.hash", "=", "artifact.draft_hash"),
      )
      .selectAll("artifact")
      .select("revision.files");

  const getArtifact = async (id: string) => {
    const row = await selectArtifacts().where("artifact.id", "=", id).executeTakeFirst();
    return row ? toArtifact(row) : null;
  };

  const getRevision = async (artifactId: string, hash: string) => {
    const row = await db
      .selectFrom("revision")
      .selectAll()
      .where("artifact_id", "=", artifactId)
      .where("hash", "=", hash)
      .executeTakeFirst();
    return row ? toRevision(row) : null;
  };

  async function gallery(opts: Page | undefined, viewerId?: string, starred = false): Promise<GalleryArtifact[]> {
    const cards = db.selectFrom("artifact")
      .leftJoin("revision", join => join
        .onRef("revision.artifact_id", "=", "artifact.id")
        .onRef("revision.hash", "=", "artifact.published_hash"))
      .leftJoin("user", "user.id", "artifact.owner_id")
      .leftJoin("artifact_star", join => join.onRef("artifact_star.artifact_id", "=", "artifact.id")
        .on("artifact_star.user_id", "=", viewerId ?? ""))
      .select(["artifact_star.created_at as starred_at", "artifact.id", "artifact.title", "artifact.presentation",
        "revision.created_at", "user.name as author",
        "artifact.owner_id", "artifact.visibility", "artifact.draft_hash", "artifact.published_hash", "artifact.updated_at"]);

    // A star never grants access. Check current visibility before paging, even for old stars.
    const query = starred && viewerId
      ? cards.where("artifact_star.user_id", "is not", null)
          .where(eb => eb.or([eb("artifact.owner_id", "=", viewerId),
            eb.and([eb("artifact.visibility", "=", "public"), eb("revision.hash", "is not", null)])]))
          .orderBy("artifact_star.created_at", "desc")
      : cards.where("artifact.visibility", "=", "public").where("revision.hash", "is not", null)
          .orderBy(eb => eb("artifact_star.user_id", "is not", null), "desc")
          .orderBy("revision.created_at", "desc");
    const rows = await query.orderBy("artifact.id", "asc")
      .limit(opts?.limit ?? 100).offset(opts?.offset ?? 0).execute();
    return rows.map(row => ({
      id: row.id, title: row.title, author: row.author, ...card(row.presentation),
      starred: row.starred_at !== null,
      revisionAt: toMs(row.created_at ?? row.updated_at),
      ...(row.owner_id === viewerId && {
        ownerSettings: { visibility: row.visibility, draftHash: row.draft_hash, publishedHash: row.published_hash },
      }),
    }));
  }

  return {
    datasets: datasetStore(db),
    async createArtifact(input) {
      const now = Date.now();
      const id = input.reservedId ?? newId();
      const inserted = await db
        .insertInto("artifact")
        .values({
          id,
          owner_id: input.ownerId,
          title: input.title,
          presentation: input.description ? JSON.stringify({ description: input.description }) : null,
          visibility: input.visibility ?? "private",
          runtime: input.runtime,
          entry: input.entry,
          draft_hash: null,
          published_hash: null,
          forked_from: input.forkedFrom ?? null,
          created_at: now,
          updated_at: now,
        })
        .onConflict(oc => oc.column("id").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!inserted) throw new DraftConflict("This model already exists. Read it before editing.");
      const created = await getArtifact(id);
      if (!created) throw new Error(`artifact ${id} vanished after insert`);
      return created;
    },

    getArtifact,

    listPublicArtifacts(opts) {
      return gallery(opts, opts?.viewerId);
    },

    listStarredArtifacts(userId, opts) {
      return gallery(opts, userId, true);
    },

    async setStarred(userId, id, starred) {
      if (!starred) {
        await db.deleteFrom("artifact_star").where("user_id", "=", userId).where("artifact_id", "=", id).execute();
        return true;
      }
      // Only cards in the user's own library or public gallery can be saved.
      const item = await getArtifact(id);
      if (!item || (item.ownerId !== userId && !(item.visibility === "public" && item.publishedHash))) return false;
      await db.insertInto("artifact_star").values({ user_id: userId, artifact_id: id, created_at: Date.now() })
        .onConflict(oc => oc.columns(["user_id", "artifact_id"]).doNothing()).execute();
      return true;
    },

    async modelChoices(ownerId) {
      return db.selectFrom("artifact").select(["id", "title"]).where("owner_id", "=", ownerId)
        .orderBy("updated_at", "desc").orderBy("id").execute();
    },

    async listArtifactsByOwner(ownerId, opts) {
      const rows = await selectArtifacts()
        .leftJoin("artifact_star", join => join.onRef("artifact_star.artifact_id", "=", "artifact.id")
          .onRef("artifact_star.user_id", "=", "artifact.owner_id"))
        .select("artifact_star.created_at as starred_at")
        .where("artifact.owner_id", "=", ownerId)
        .orderBy(eb => eb("artifact_star.user_id", "is not", null), "desc")
        .orderBy("artifact.updated_at", "desc")
        .orderBy("artifact.id", "asc")
        .limit(opts?.limit ?? 100)
        .offset(opts?.offset ?? 0)
        .execute();
      return rows.map(row => ({ ...toArtifact(row), starred: row.starred_at !== null }));
    },

    /**
     * No interactive transaction (D1 has none). Writes are ordered so any
     * prefix of them is harmless and a retry converges:
     *   1. revision_file rows (ON CONFLICT DO NOTHING) — orphans without a
     *      revision row are invisible and get reused by a retry;
     *   2. the revision row — it only appears once all its files exist, so a
     *      visible revision is always complete;
     *   3. artifact.draft_hash/updated_at — only points at a complete revision.
     * Saving content whose hash already exists skips 1–2 and just moves the
     * draft pointer (e.g. reverting to an earlier revision).
     */
    async saveRevision(artifactId, authorId, files, message, baseHash) {
      const current = await db
        .selectFrom("artifact")
        .select("draft_hash")
        .where("id", "=", artifactId)
        .executeTakeFirst();
      if (!current) throw new NotFoundError(`artifact ${artifactId} not found`);

      const conflict = "The draft changed. Read the latest version and merge your changes before saving.";
      if (baseHash !== undefined && baseHash !== current.draft_hash) throw new DraftConflict(conflict);

      const hash = await hashFiles(files);
      let revision = await getRevision(artifactId, hash);
      const now = Date.now();

      if (!revision) {
        const paths = Object.keys(files).sort(byCodeUnit);
        // Chunked to stay under SQLite/D1's bound-parameter limit (100 on D1).
        for (let i = 0; i < paths.length; i += 20) {
          const chunk = paths.slice(i, i + 20);
          await db
            .insertInto("revision_file")
            .values(chunk.map((path) => ({ artifact_id: artifactId, hash, path, source: files[path]! })))
            .onConflict((oc) => oc.columns(["artifact_id", "hash", "path"]).doNothing())
            .execute();
        }
        await db
          .insertInto("revision")
          .values({
            artifact_id: artifactId,
            hash,
            author_id: authorId,
            message: message ?? null,
            created_at: now,
            files: JSON.stringify(paths),
          })
          .onConflict((oc) => oc.columns(["artifact_id", "hash"]).doNothing())
          .execute();
        // Re-read: a concurrent identical save may have won the insert.
        revision = await getRevision(artifactId, hash);
        if (!revision) throw new Error(`revision ${hash} vanished after insert`);
      }

      // Check again atomically. A concurrent loser may leave a complete
      // revision in history, but can never overwrite the winning draft.
      let update = db.updateTable("artifact")
        .set({ draft_hash: hash, updated_at: now })
        .where("id", "=", artifactId);
      if (baseHash !== undefined) {
        update = update.where("draft_hash", baseHash === null ? "is" : "=", baseHash);
      }
      if (!(await update.returning("id").executeTakeFirst())) throw new DraftConflict(conflict);
      return revision;
    },

    getRevision,

    async getRevisionFiles(artifactId, hash) {
      const rows = await db
        .selectFrom("revision_file")
        .select(["path", "source"])
        .where("artifact_id", "=", artifactId)
        .where("hash", "=", hash)
        .orderBy("path")
        .execute();
      return Object.fromEntries(rows.map((r) => [r.path, r.source]));
    },

    async listRevisions(artifactId, opts) {
      const rows = await db
        .selectFrom("revision")
        .selectAll()
        .where("artifact_id", "=", artifactId)
        .orderBy("created_at", "desc")
        .orderBy("hash", "asc")
        .limit(opts?.limit ?? 100)
        .execute();
      return rows.map(toRevision);
    },

    async publish(artifactId, hash, changes = {}) {
      const revision = await getRevision(artifactId, hash);
      if (!revision) throw new NotFoundError(`revision ${hash} of artifact ${artifactId} not found`);
      await db
        .updateTable("artifact")
        .set({
          published_hash: hash, updated_at: Date.now(),
          title: changes.title, visibility: changes.visibility,
          presentation: changes.presentation && JSON.stringify(changes.presentation),
        })
        .where("id", "=", artifactId)
        .execute();
      const artifact = await getArtifact(artifactId);
      if (!artifact) throw new NotFoundError(`artifact ${artifactId} not found`);
      return artifact;
    },
  };
}
