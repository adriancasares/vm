import { createHash } from "node:crypto";
import type { ReleaseFile } from "./release-files";

// Just enough of Git's object and pack formats to serve one commit.
// https://git-scm.com/docs/gitformat-pack
const types = { commit: 1, tree: 2, blob: 3 };
type Type = keyof typeof types;
type Bytes = Uint8Array<ArrayBuffer>;
export interface GitObject {
  type: Type;
  oid: string;
  read(): Promise<Bytes>;
}

const encoder = new TextEncoder();

function join(parts: Bytes[]) {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}

const hash = (type: Type, bytes: Bytes) =>
  createHash("sha1").update(type + " " + bytes.length + "\0").update(bytes).digest("hex");

type Tree = Map<string, Tree | string>;

/** Commit files with no parent. Equal contents, message and time give an equal ID. */
export async function commit(files: ReleaseFile[], message: string, author: string, modified: number) {
  // A pack must list each object once, even if two files match.
  const objects = new Map<string, GitObject>();
  const root: Tree = new Map();
  for (const { path, read } of files) {
    const oid = hash("blob", await read());
    objects.set(oid, { type: "blob", oid, read });
    const parts = path.split("/");
    const name = parts.pop()!;
    let folder = root;
    for (const part of parts) {
      let next = folder.get(part);
      if (!(next instanceof Map)) folder.set(part, next = new Map());
      folder = next;
    }
    folder.set(name, oid);
  }
  function add(type: Type, bytes: Bytes) {
    const oid = hash(type, bytes);
    objects.set(oid, { type, oid, read: async () => bytes });
    return oid;
  }
  function write(tree: Tree): string {
    // Git sorts by bytes, comparing a folder as if its name ended in a slash.
    const entries = [...tree].map(([name, value]) =>
      ({ name, value, order: Buffer.from(value instanceof Map ? name + "/" : name) }))
      .sort((a, b) => Buffer.compare(a.order, b.order));
    return add("tree", join(entries.flatMap(({ name, value }) => {
      const folder = value instanceof Map;
      return [encoder.encode((folder ? "40000 " : "100644 ") + name + "\0"),
        Uint8Array.from(Buffer.from(folder ? write(value) : value, "hex"))];
    })));
  }
  const stamp = author + " " + Math.floor(modified / 1000) + " +0000";
  const oid = add("commit", encoder.encode(
    "tree " + write(root) + "\nauthor " + stamp + "\ncommitter " + stamp + "\n\n" + message + "\n"));
  return { oid, objects: [...objects.values()] };
}

function entryHeader(type: Type, size: number) {
  const bytes = [types[type] << 4 | size & 15];
  for (size = Math.floor(size / 16); size; size = Math.floor(size / 128)) {
    bytes[bytes.length - 1] |= 128;
    bytes.push(size & 127);
  }
  return Uint8Array.from(bytes);
}

export async function* pack(objects: GitObject[]): AsyncGenerator<Bytes> {
  const checksum = createHash("sha1");
  const header = new Uint8Array(12);
  header.set(encoder.encode("PACK"));
  new DataView(header.buffer).setUint32(4, 2);
  new DataView(header.buffer).setUint32(8, objects.length);
  checksum.update(header);
  yield header;
  for (const { type, read } of objects) {
    const bytes = await read();
    const deflated = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    const entry = join([entryHeader(type, bytes.length), new Uint8Array(await new Response(deflated).arrayBuffer())]);
    checksum.update(entry);
    yield entry;
  }
  yield Uint8Array.from(checksum.digest());
}

export const flush = "0000";
export const packet = (line: string) =>
  (encoder.encode(line).length + 4).toString(16).padStart(4, "0") + line;

/** Read packet lines, skipping flushes. */
export function packets(text: string) {
  const lines: string[] = [];
  for (let at = 0; at < text.length;) {
    const size = /^[0-9a-f]{4}$/i.test(text.slice(at, at + 4)) ? parseInt(text.slice(at, at + 4), 16) : -1;
    if (size === 0) { at += 4; continue; }
    if (size < 4 || at + size > text.length) throw Error("Invalid packet");
    lines.push(text.slice(at + 4, at + size).replace(/\n$/, ""));
    at += size;
  }
  return lines;
}
