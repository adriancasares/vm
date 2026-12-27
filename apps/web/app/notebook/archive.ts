import type { NotebookFiles } from "@models/protocol";

const isSourcePath = (path: string) => path.length <= 200 &&
  path.split("/").every(part => /^[a-zA-Z0-9_@+-][a-zA-Z0-9._@+-]*$/.test(part));

// A downloaded archive must not place files inside a checkout's .git directory.
export async function sourceArchive(source: NotebookFiles) {
  const { zipSync, strToU8 } = await import("fflate");
  const entries: Record<string, Uint8Array> = Object.create(null);
  const paths = new Set<string>();
  for (const [path, text] of Object.entries(source.files)) {
    if (!isSourcePath(path) || path.split("/").some(s => s.endsWith(".") || s === "__proto__")) {
      throw Error("Rename the unsupported path before exporting: " + path);
    }
    if (paths.has(path.toLowerCase())) throw Error("Two paths differ only in case: " + path);
    paths.add(path.toLowerCase());
    entries[path] = strToU8(text);
  }
  return new Blob([new Uint8Array(zipSync(entries))], { type: "application/zip" });
}
