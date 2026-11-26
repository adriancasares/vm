// Streaming CSV reader for the large MEDSL precinct files: handles quoted fields
// (with embedded commas and doubled quotes), not quoted newlines.
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export function parseLine(line: string, sep = ','): string[] {
  const out: string[] = [];
  let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { out.push(field); field = ''; }
    else field += c;
  }
  out.push(field);
  return out;
}

/** Rows as header-keyed records. `entry` reads one member of a zip archive. */
export async function* records(path: string, opts: { entry?: string; sep?: string } = {}): AsyncGenerator<Record<string, string>> {
  const input = opts.entry ? spawn('unzip', ['-p', path, opts.entry]).stdout : createReadStream(path);
  let header: string[] | undefined;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line) continue;
    const f = parseLine(line, opts.sep);
    if (!header) { header = f; continue; }
    if (f.length !== header.length) throw new Error(`${path}: ${f.length} fields, expected ${header.length}: ${line.slice(0, 200)}`);
    yield Object.fromEntries(header.map((h, i) => [h, f[i]]));
  }
}
