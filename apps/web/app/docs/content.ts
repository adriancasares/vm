import { buildDocs, type DocsSite } from "./site";

// Bundled at build time from the repo-root docs folder.
const files = import.meta.glob<string>("../../../../docs/*.md", { query: "?raw", import: "default", eager: true });

let site: DocsSite | undefined;
export function docsSite() {
  return site ??= buildDocs(files);
}
