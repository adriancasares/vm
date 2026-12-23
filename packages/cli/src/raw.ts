import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

export interface RawFile { url: string; sha256: string; bytes: number; license: string; retrieved: string }

/** One pinned file, or a named group that a cell receives as a directory. */
export type Raw = { file: RawFile } | { files: Record<string, RawFile> };

export function readRaw(dir: string, name: string): Raw {
  const path = join(dir, "raw.json");
  const entries = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown> : {};
  if (!Object.hasOwn(entries, name)) throw Error(`Add "${name}" to ${path}`);
  const entry = entries[name] as { files?: Record<string, unknown> } | null;
  if (!entry?.files) return { file: checkPin(name, entry, path) };
  const files = Object.entries(entry.files);
  if (!files.length) throw Error(`${name}: list at least one file in ${path}`);
  return { files: Object.fromEntries(files.map(([key, value]) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(key)) throw Error(`${name}: invalid file name "${key}"`);
    return [key, checkPin(`${name}/${key}`, value, path)];
  })) };
}

function checkPin(name: string, value: unknown, path: string): RawFile {
  const file = value as RawFile;
  if (typeof file?.url !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0 || typeof file.license !== "string" || !file.license || !/^\d{4}-\d{2}-\d{2}$/.test(file.retrieved)) {
    throw Error(`${name}: expected url, sha256, bytes, license and retrieved (YYYY-MM-DD) in ${path}`);
  }
  return file;
}

/** Our private copy, named by hash. Needs a Wrangler login for the account in apps/web/wrangler.jsonc. */
function restore(sha256: string, to: string) {
  const run = spawnSync("pnpm", ["--filter", "web", "exec", "wrangler", "r2", "object", "get", "models-raw/" + sha256,
    "--file", to, "--remote", "--profile", "personal"], {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)), encoding: "utf8", timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.status !== 0 || !existsSync(to)) return false;
  return createHash("sha256").update(readFileSync(to)).digest("hex") === sha256;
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
  mkdirSync(dir, { recursive: true });
  const partial = `${path}.${process.pid}.partial`;
  try {
    try {
      await download(name, file, partial);
    } catch (error) {
      // Never accept different bytes. Ask our copy for the pinned ones instead.
      console.error(`${error instanceof Error ? error.message : error}\n  Trying the backup`);
      rmSync(partial, { force: true });
      if (!restore(file.sha256, partial)) throw error;
    }
    chmodSync(partial, 0o444); // a cell should not edit the shared copy
    renameSync(partial, path);
  } finally { rmSync(partial, { force: true }); }
  return path;
}

async function download(name: string, file: RawFile, partial: string) {
  const response = await fetch(file.url, { headers: { "User-Agent": "models-notebook/1" } });
  if (!response.ok || !response.body) throw Error(`${name}: ${file.url} returned HTTP ${response.status}`);
  const hash = createHash("sha256");
  let bytes = 0;
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      hash.update(chunk);
      done(bytes > file.bytes ? Error(`${name}: the source is larger than the ${file.bytes} bytes in raw.json`) : null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), verify, createWriteStream(partial));
  const digest = hash.digest("hex");
  if (bytes !== file.bytes || digest !== file.sha256) {
    throw Error(`${name}: source changed. Expected ${file.bytes} bytes, sha256 ${file.sha256}. Got ${bytes} bytes, sha256 ${digest}.`);
  }
}

/** Link a group's verified files into one directory under their pinned names. */
export async function fetchGroup(name: string, files: Record<string, RawFile>, cache: string, to: string) {
  mkdirSync(to, { recursive: true });
  // One at a time: many of these share a small public server.
  for (const [key, file] of Object.entries(files)) symlinkSync(await fetchRaw(key, file, cache), join(to, key));
  return to;
}
