import type { CliDestination } from "@models/protocol";

/** Metadata needed to choose a publication without downloading any source or manifests. */
export type PublicationSummary = Pick<CliDestination, "id" | "title" | "kind" | "visibility">;
export type PublishedLibrary = { account: string; publications: PublicationSummary[] };
