import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { CliTable as TableFile } from "@models/protocol";
import { MiB, notebookLimit } from "../../lib/datasets";
import { ApiError, badRequest, readBytes } from "../http";
import type { BlobBucket } from "../services";

export type { TableFile };
const partBytes = 4 * MiB;
type Part = { name: string; offset: number; length: number };

/** Use notebook identifiers (block or block.output), never client-supplied R2 paths. */
export function validateTables(files: TableFile[]): void {
  if (!Array.isArray(files) || files.length > 100) throw badRequest("Expected at most 100 tables.");
  const names = new Set<string>();
  const sizes = new Map<string, number>();
  let total = 0;
  for (const file of files) {
    if (!file || typeof file.name !== "string" || file.name.length > 256 ||
        !/^[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)?$/.test(file.name) ||
        file.name.split(".").some(name => Object.hasOwn(Object.prototype, name)) || names.has(file.name)) {
      throw badRequest("Expected distinct notebook table names.");
    }
    if (typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256) ||
        !Number.isSafeInteger(file.bytes) || file.bytes < 20 ||
        (sizes.has(file.sha256) && sizes.get(file.sha256) !== file.bytes)) {
      throw badRequest("Invalid Arrow size or SHA-256 for " + file.name);
    }
    total += file.bytes;
    if (total > notebookLimit) throw new ApiError(413, "output_limit", "Notebook tables exceed 25 MiB.");
    names.add(file.name);
    sizes.set(file.sha256, file.bytes);
  }
}

// Include length in the key so a HEAD hit always proves the expected size,
// even on BlobBucket implementations that return no metadata.
function location(owner: string, file: TableFile) {
  if (!owner) throw badRequest("Missing table owner.");
  const id = createHash("sha256").update(owner).digest("hex") + "/" + file.sha256 + "-" + file.bytes;
  return { key: "releases/cli/" + id, staging: "staging/cli/" + id + "/" };
}

function parts(file: TableFile): Part[] {
  const result: Part[] = [];
  for (let offset = 0; offset < file.bytes; offset += partBytes) {
    result.push({ name: file.name, offset, length: Math.min(partBytes, file.bytes - offset) });
  }
  return result;
}

export async function planParts(bucket: BlobBucket, owner: string, files: TableFile[]): Promise<Part[]> {
  validateTables(files);
  const missing: Part[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    const { key, staging } = location(owner, file);
    if (await bucket.head(key)) continue;
    for (const part of parts(file)) {
      if (!await bucket.head(staging + part.offset)) missing.push(part);
    }
  }
  return missing;
}

export async function putPart(bucket: BlobBucket, owner: string, file: TableFile, offset: number, req: Request) {
  validateTables([file]);
  const part = parts(file).find(p => p.offset === offset);
  if (!part) throw badRequest("Invalid table part offset.");
  const { key, staging } = location(owner, file);
  if (await bucket.head(key)) return;
  const wrongLength = () => badRequest("Table part length does not match the plan.");
  const bytes = await readBytes(req, part.length, wrongLength);
  if (bytes.byteLength !== part.length) throw wrongLength();
  await bucket.put(staging + offset, bytes);
}

/** Verify one table at a time. Only the bytes checked here can reach a release key. */
export async function verifyTable(bucket: BlobBucket, owner: string, file: TableFile): Promise<string> {
  validateTables([file]);
  const { key, staging } = location(owner, file);
  if (await bucket.head(key)) return key;
  const chunks = parts(file);
  const table = new Uint8Array(file.bytes);
  for (const { offset, length } of chunks) {
    const part = await bucket.get(staging + offset);
    if (!part) {
      // A concurrent finalization may have just promoted and removed the parts.
      if (await bucket.head(key)) return key;
      throw badRequest("Missing upload part for " + file.name + ". Plan again to resume.");
    }
    const bytes = await part.arrayBuffer();
    if (bytes.byteLength !== length) {
      await bucket.delete(staging + offset);
      throw badRequest("Incorrect upload part length for " + file.name + ". Plan again to resume.");
    }
    table.set(new Uint8Array(bytes), offset);
  }

  const clear = () => Promise.all(chunks.map(p => bucket.delete(staging + p.offset)));
  if (createHash("sha256").update(table).digest("hex") !== file.sha256) {
    await clear();
    throw badRequest("SHA-256 mismatch for " + file.name + ". Plan again to re-upload.");
  }
  // Match execution.ts. The host checks IPC file framing without decoding worker data.
  const bytes = Buffer.from(table.buffer);
  if (bytes.toString("utf8", 0, 6) !== "ARROW1" || bytes.toString("utf8", bytes.length - 6) !== "ARROW1" ||
      bytes.readUInt32LE(bytes.length - 10) > bytes.length - 18) {
    await clear();
    throw badRequest("Expected an Arrow IPC file for " + file.name);
  }
  await bucket.put(key, table.buffer, { httpMetadata: { contentType: "application/vnd.apache.arrow.file" } });
  await clear();
  return key;
}
