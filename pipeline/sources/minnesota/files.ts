import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const base = "https://electionresultsfiles.sos.mn.gov/";
export const cache = resolve(import.meta.dirname, "../../raw/minnesota");
const pins = readFileSync(new URL("inputs.sha256", import.meta.url), "utf8").trim().split(/\r?\n/);

export async function readInputs(dir: string, offline: boolean) {
  const elections = new Map<string, Map<string, Buffer>>();
  for (const pin of pins) {
    const match = /^([a-f0-9]{64})  (\d{8})\/(\w+\.txt)$/.exec(pin);
    if (!match) throw Error("Invalid Minnesota input pin: " + pin);
    const [, expected, date, name] = match;
    const file = join(dir, date, name);
    const url = base + date + "/" + name;
    const cached = existsSync(file);
    let bytes: Buffer;
    if (cached) {
      bytes = readFileSync(file);
    } else {
      if (offline) throw Error("Missing offline input: " + file);
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw Error(url + ": HTTP " + response.status);
      bytes = Buffer.from(await response.arrayBuffer());
    }
    if (createHash("sha256").update(bytes).digest("hex") !== expected) {
      throw Error("Minnesota checksum mismatch: " + (cached ? file : url));
    }
    if (!cached) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes, { flag: "wx" });
    }
    const files = elections.get(date) ?? new Map<string, Buffer>();
    files.set(name, bytes);
    elections.set(date, files);
  }
  return elections;
}
