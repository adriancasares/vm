import { parseNotebook, serializeNotebook } from "@models/notebook";
import { viewerId } from "../lib/urls";
import { visibleRelease } from "./api/publications";
import { hasTableObject, readTableObject } from "./catalog";
import { notFound } from "./http";
import type { Snapshot } from "./publications";
import type { Services } from "./services";
import { getCaller } from "./session";

export interface ReleaseFile {
  path: string;
  /** Tables load on demand, so a caller can hold one in memory at a time. */
  read(): Promise<Uint8Array<ArrayBuffer>>;
}

// Frozen inputs only resolve on the host. Point each one at its copy in the
// folder so the CLI can run the notebook as downloaded.
function releaseFolder({ source: { entry, files }, tables }: Snapshot) {
  const doc = parseNotebook(files[entry]);
  const base = entry.slice(0, entry.lastIndexOf("/") + 1);
  const objects = Object.entries(tables).map(([name, key]) => {
    const input = Object.hasOwn(doc.inputs, name);
    const path = (input ? "data/" : "results/") + name + ".arrow";
    if (input) doc.inputs[name] = "local/" + path;
    return { path: base + path, key };
  });
  return { files: { ...files, [entry]: serializeNotebook(doc) }, objects };
}

/** The folder behind a page's link, with the same access rules as the page. */
export async function releaseFiles(request: Request, s: Services, segment: string, version?: number) {
  const viewer = (await getCaller(request, s))?.user.id;
  const release = await visibleRelease(s, viewerId(segment), viewer, version);
  const folder = releaseFolder(release.snapshot);
  // Fail with a status now. Once streaming starts we can only cut the download short.
  for (const { key } of folder.objects) if (!await hasTableObject(s, key)) throw notFound();
  const files: ReleaseFile[] = [
    ...Object.entries(folder.files).map(([path, text]) => ({ path, read: async () => new TextEncoder().encode(text) })),
    ...folder.objects.map(({ path, key }) => ({ path, read: async () => {
      const object = await readTableObject(s, key);
      if (!object) throw Error("Missing release table");
      return new Uint8Array(await object.arrayBuffer());
    } })),
  ];
  return { p: release.p, version: release.version, files };
}
