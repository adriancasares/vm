// STUB: local copies of artifact-metadata types until `@models/protocol`
// exists. Replace imports of this file with `@models/protocol` and delete it.

export type Visibility = "public" | "unlisted" | "private";

export interface ArtifactMeta {
  id: string;
  title: string;
  ownerId: string;
  visibility: Visibility;
  runtime: string;
  entry: string;
  files: string[];
  draftHash: string | null;
  publishedHash: string | null;
  forkedFrom: string | null;
  /** Epoch ms. */
  createdAt: number;
  /** Epoch ms. */
  updatedAt: number;
}

export interface Revision {
  hash: string;
  artifactId: string;
  authorId: string;
  message: string | null;
  /** Epoch ms. */
  createdAt: number;
  files: string[];
}
