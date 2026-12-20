import { datasetStore } from "./datasets";
import type { Kysely, Selectable } from "kysely";
import type { ArtifactMeta, Presentation, Revision, Visibility } from "@models/protocol";
import { currentFace } from "../../publish/options";
import { newId } from "./id";
import { type ArtifactTable, type Database, type RevisionTable, toMs } from "./schema";

export class NotFoundError extends Error {
  override name = "NotFoundError";
}

export interface CreateArtifactInput {
  ownerId: string;
  title: string;
  description?: string;
  visibility?: Visibility;
  runtime: string;
  entry: string;
  forkedFrom?: string | null;
}

export type PublishChanges = Partial<Pick<ArtifactMeta, "title" | "visibility" | "presentation">>;

export interface Store {
  datasets: ReturnType<typeof datasetStore>;
  createArtifact(input: CreateArtifactInput): Promise<ArtifactMeta>;
  getArtifact(id: string): Promise<ArtifactMeta | null>;
  /** Only published revisions of public artifacts, newest revision first. */
  listPublicArtifacts(opts?: { limit?: number; offset?: number; viewerId?: string }): Promise<{
    id: string;
    title: string;
    revisionAt: number;
    author: string | null;
    presentation?: Presentation;
    ownerSettings?: Pick<ArtifactMeta, "visibility" | "draftHash" | "publishedHash">;
  }[]>;
  /** Most recently updated first. */
  listArtifactsByOwner(ownerId: string, opts?: { limit?: number; offset?: number }): Promise<ArtifactMeta[]>;
  saveRevision(
    artifactId: string,
    authorId: string,
    files: Record<string, string>,
    message?: string | null,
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

function card(json: string | null) {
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

  return {
    datasets: datasetStore(db),
    async createArtifact(input) {
      const now = Date.now();
      const id = newId();
      await db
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
        .execute();
      const created = await getArtifact(id);
      if (!created) throw new Error(`artifact ${id} vanished after insert`);
      return created;
    },

    getArtifact,

    async listPublicArtifacts(opts) {
      // Draft saves change artifact.updated_at. Keep them out of both the
      // public metadata and the public ordering.
      const rows = await db
        .selectFrom("artifact")
        .innerJoin("revision", (join) => join
          .onRef("revision.artifact_id", "=", "artifact.id")
          .onRef("revision.hash", "=", "artifact.published_hash"))
        .where("artifact.visibility", "=", "public")
        .leftJoin("user", "user.id", "artifact.owner_id")
        .select(["artifact.id", "artifact.title", "artifact.presentation", "revision.created_at", "user.name as author",
          "artifact.owner_id", "artifact.draft_hash", "artifact.published_hash"])
        .orderBy("revision.created_at", "desc")
        .orderBy("artifact.id", "asc")
        .limit(opts?.limit ?? 100)
        .offset(opts?.offset ?? 0)
        .execute();
      return rows.map(({ id, title, created_at, author, presentation, owner_id, draft_hash, published_hash }) => ({
        id, title, author, revisionAt: toMs(created_at), ...card(presentation),
        ...(owner_id === opts?.viewerId && {
          ownerSettings: { visibility: "public" as const, draftHash: draft_hash, publishedHash: published_hash },
        }),
      }));
    },

    async listArtifactsByOwner(ownerId, opts) {
      const rows = await selectArtifacts()
        .where("artifact.owner_id", "=", ownerId)
        .orderBy("artifact.updated_at", "desc")
        .orderBy("artifact.id", "asc")
        .limit(opts?.limit ?? 100)
        .offset(opts?.offset ?? 0)
        .execute();
      return rows.map(toArtifact);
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
    async saveRevision(artifactId, authorId, files, message) {
      const exists = await db
        .selectFrom("artifact")
        .select("id")
        .where("id", "=", artifactId)
        .executeTakeFirst();
      if (!exists) throw new NotFoundError(`artifact ${artifactId} not found`);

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

      await db
        .updateTable("artifact")
        .set({ draft_hash: hash, updated_at: now })
        .where("id", "=", artifactId)
        .execute();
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
