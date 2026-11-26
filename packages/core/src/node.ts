import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataSource } from './source.ts';

/** Reads files from a local directory. Node/Bun/Deno only. */
export function fsSource(dir: string): DataSource {
  return {
    async read(path) {
      return new Uint8Array(await readFile(join(dir, path)));
    },
  };
}
