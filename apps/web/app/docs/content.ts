import { buildDocs, type DocsSite } from "./site";

// Bundled at build time from the repo-root docs folder, including subfolders.
const files = import.meta.glob<string>("../../../../docs/**/*.md", { query: "?raw", import: "default", eager: true });
const prefix = "../../../../docs/";

let site: DocsSite | undefined;
export function docsSite() {
  return site ??= buildDocs(Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(prefix.length), text])));
}
