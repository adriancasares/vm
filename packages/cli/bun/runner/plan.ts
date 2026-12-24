import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseNotebook, executionOrder, rawName, resolveFile } from "@models/notebook";
import type { ExecutableBlock } from "@models/protocol";

export type Step = {
  id: string;
  language: "input" | ExecutableBlock["language"];
  inputs: Record<string, string>;
  outputs: string[];
  names: string[];
  sourceHash?: string;
  file?: string;
  code?: string;
  error?: string;
  pin?: { url: string; bytes: number; sha256: string; name: string };
};

export const sha = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const message = (error: unknown) => error instanceof Error ? error.message : String(error);

// Stamp input files and materialized outputs without re-reading their contents
// on every poll. Read code in full since it is small.
export function stamp(file: string) {
  const s = lstatSync(file, { bigint: true });
  if (!s.isFile() || realpathSync(file) !== file) throw Error("Expected a regular file with no symlinks: " + basename(file));
  return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}

function source(file: string) {
  stamp(file);
  if (lstatSync(file).size > 1024 * 1024) throw Error("Code files must be at most 1 MiB");
  return readFileSync(file, "utf8");
}

export function plan(file: string, saved: Record<string, {ref: string; file: string}>,
  engine: string, target?: string, overrides: Record<string, string> = {}) {
  const doc = parseNotebook(source(file));
  const local = (src: string) => join(dirname(file), resolveFile(basename(file), src));
  const steps: Step[] = [];
  for (const [id, ref] of Object.entries(doc.inputs)) {
    const item: Step = { id, language: "input", outputs: [], names: [id], inputs: {} };
    try {
      const name = rawName(ref);
      if (name) {
        const pin = JSON.parse(source(local("raw.json")))[name];
        if (typeof pin?.url !== "string" || !/^https?:\/\//.test(pin.url) ||
            !/^[a-f0-9]{64}$/.test(pin.sha256) || !Number.isSafeInteger(pin.bytes) || pin.bytes < 0)
          throw Error("Expected url, bytes and sha256 for " + name + " in raw.json");
        item.pin = { ...pin, name };
        item.sourceHash = sha([engine, ref, pin]);
      } else {
        if (ref.startsWith("local/")) item.file = local(ref.slice(6));
        else if (overrides[id]) item.file = overrides[id];
        else if (saved[id]?.ref === ref) item.file = saved[id].file;
        else throw Error("Supply " + ref + " with --input " + id + "=file.arrow");
        item.sourceHash = sha([engine, ref, stamp(item.file)]);
      }
    } catch (error) { item.error = message(error); }
    steps.push(item);
  }
  const requirements = doc.run === "local" && existsSync(local("requirements.txt")) ? local("requirements.txt") : undefined;
  for (const block of executionOrder(doc)) {
    const { id, language, inputs, outputs } = block;
    const item: Step = { id, language, inputs, outputs, names: outputs.length ? outputs.map(o => id + "." + o) : [id] };
    try {
      const spec = block.source;
      if (spec.type === "published") throw Error("Published artifact execution is unavailable locally.");
      item.code = spec.type === "file" ? source(local(spec.path)) : spec.code;
      if (!item.code.trim()) throw Error("Empty source");
      item.sourceHash = sha([engine, language, inputs, outputs, item.code, requirements && source(requirements)]);
    } catch (error) { item.error = message(error); }
    steps.push(item);
  }

  const requested = steps.find(s => s.id === target || s.names.includes(target!));
  if (target && !requested) throw Error("Unknown target " + target);
  const needed = new Set(requested ? [requested.id] : steps.map(s => s.id));
  for (const s of [...steps].reverse()) {
    if (needed.has(s.id)) for (const ref of Object.values(s.inputs)) needed.add(ref.split(".")[0]);
  }

  // A clear marker keeps metadata but can discard an intermediate consumed
  // only above the boundary. Never discard final outputs or TSX dependencies.
  const positions = new Map(doc.blocks.map((b, i) => [b.language === "markdown" ? "" : b.id, i]));
  const cut = doc.blocks.findLastIndex(b => b.language === "clear");
  const clear = new Set<string>();
  if (cut >= 0 && !target) {
    for (const s of steps) {
      if (s.pin || positions.get(s.id)! >= cut) continue;
      for (const name of s.names) {
        const readers = steps.filter(r => Object.values(r.inputs).includes(name));
        if (readers.length && readers.every(r => r.language !== "tsx" && r.language !== "artifact" && positions.get(r.id)! < cut))
          clear.add(name);
      }
    }
  }
  return { steps, needed, clear, requirements, refs: doc.inputs };
}
