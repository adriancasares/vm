export type Visibility = "public" | "unlisted" | "private";

export interface StateIcon {
  /** US postal abbreviation, including DC. */
  state: string;
  color: string;
  face: string;
  hat?: string;
}

export interface Presentation {
  description?: string;
  icon?: StateIcon;
  /** Opaque ID of the current cover, served through the visibility-checked host. */
  thumbnail?: string;
}

export interface ArtifactMeta {
  presentation?: Presentation;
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
