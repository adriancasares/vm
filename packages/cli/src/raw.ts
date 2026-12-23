import { createHash } from "node:crypto";
import { chmodSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface RawFile { url: string; sha256: string; bytes: number; license: string; retrieved: string }

export function readRaw(dir: string, name: string): RawFile {
  const path = join(dir, "raw.json");
  const entries = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, RawFile> : {};
  if (!Object.hasOwn(entries, name)) throw Error(`Add "${name}" to ${path}`);
  const file = entries[name];
  if (typeof file?.url !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0 || typeof file.license !== "string" || !file.license || !/^\d{4}-\d{2}-\d{2}$/.test(file.retrieved)) {
    throw Error(`${name}: expected url, sha256, bytes, license and retrieved (YYYY-MM-DD) in ${path}`);
  }
  return file;
}

/** Return a cached file whose size and hash match its pin, downloading it once. */
export async function fetchRaw(name: string, file: RawFile, cache: string) {
  const dir = join(cache, file.sha256);
  const path = join(dir, name); // keep the extension, which readers use to detect a format
  if (existsSync(path)) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (statSync(path).size !== file.bytes || hash.digest("hex") !== file.sha256) {
      throw Error(`${name}: the cached file does not match raw.json. If the pin is right, delete ${path} to download it again.`);
    }
    return path;
  }
  console.error(`Downloading ${name} (${(file.bytes / 1024 ** 2).toFixed(1)} MiB)`);
  const response = await fetch(file.url, { headers: { "User-Agent": "models-notebook/1" } });
  if (!response.ok || !response.body) throw Error(`${name}: ${file.url} returned HTTP ${response.status}`);
  mkdirSync(dir, { recursive: true });
  const partial = `${path}.${process.pid}.partial`;
  const hash = createHash("sha256");
  let bytes = 0;
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      hash.update(chunk);
      done(bytes > file.bytes ? Error(`${name}: the source is larger than the ${file.bytes} bytes in raw.json`) : null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), verify, createWriteStream(partial));
    const digest = hash.digest("hex");
    if (bytes !== file.bytes || digest !== file.sha256) {
      throw Error(`${name}: source changed. Expected ${file.bytes} bytes, sha256 ${file.sha256}. Got ${bytes} bytes, sha256 ${digest}.`);
    }
    chmodSync(partial, 0o444); // a cell should not edit the shared copy
    renameSync(partial, path);
  } finally { rmSync(partial, { force: true }); }
  return path;
}
