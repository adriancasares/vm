import type { ExecutableBlock, Notebook } from "@models/protocol";

function validName(name: string) {
  return /^[A-Za-z_][\w-]*$/.test(name) && !Object.hasOwn(Object.prototype, name);
}

function checkName(name: string) {
  if (!validName(name)) {
    throw Error(`Invalid notebook identifier "${name}"`);
  }
}

/** Pin the whole publication and optionally select a block or block.output table. */
export function datasetRef(ref: string) {
  const match = /^datasets\/([a-zA-Z0-9]{12})@([1-9]\d*)(?:\/(.+))?$/.exec(ref);
  if (!match || !Number.isSafeInteger(Number(match[2]))) return;
  const [, id, version, table] = match;
  if (table) {
    const parts = table.split(".");
    if (parts.length > 2 || !parts.every(validName)) return;
  }
  return { id, version, table };
}

/** The raw.json key for a raw file reference, or undefined for a table. */
export function rawName(ref: string) {
  return /^raw\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(ref)?.[1];
}

/** Sort dependencies before consumers without changing display order. */
export function executionOrder(doc: Notebook): ExecutableBlock[] {
  const byId = new Map<string, ExecutableBlock>();
  const ids = new Set<string>();
  const identities = new Set<string>();
  for (const block of doc.blocks) {
    if (block.language === "markdown") continue;
    checkName(block.id);
    if (block.uid !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(block.uid)) throw Error("Invalid block uid");
      if (identities.has(block.uid)) throw Error("Duplicate block uid: " + block.uid);
      identities.add(block.uid);
    }
    if (ids.has(block.id) || (block.language !== "input" && Object.hasOwn(doc.inputs, block.id))) {
      throw Error(`Duplicate notebook identifier "${block.id}"`);
    }
    ids.add(block.id);
    if (block.language === "clear") continue;
    if (block.language === "input") {
      if (block.domain !== undefined) {
        if (Object.hasOwn(doc.inputs, block.id)) throw Error(block.id + ": choose a table or a domain");
        if (block.domain.length > 253 || !block.domain.includes(".") ||
            block.domain.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) {
          throw Error("Enter a domain like api.census.gov, without a protocol, port or path.");
        }
      }
      continue;
    }
    for (const name of [...Object.keys(block.inputs), ...block.outputs]) checkName(name);
    if (new Set(block.outputs).size !== block.outputs.length) throw Error(`${block.id}: duplicate output`);
    byId.set(block.id, block);
  }

  for (const alias of Object.keys(doc.inputs)) {
    if (!ids.has(alias)) throw Error(`Missing input block "${alias}"`);
    const ref = doc.inputs[alias];
    if (!ref.startsWith("raw/")) continue;
    if (!rawName(ref)) throw Error(`${alias}: invalid raw input "${ref}"`);
    if (doc.run !== "local") throw Error(`${alias}: raw inputs need run = "local" in front matter`);
    for (const block of byId.values()) {
      if (block.language !== "python" && Object.values(block.inputs).includes(alias)) {
        throw Error(`${block.id}: only Python can read the raw input "${alias}"`);
      }
    }
  }

  const ordered: ExecutableBlock[] = [];
  const visited = new Set<string>();
  const active = new Set<string>();
  function visit(block: ExecutableBlock) {
    if (visited.has(block.id)) return;
    if (active.has(block.id)) {
      const path = [...active];
      throw Error("Circular dependency: " + [...path.slice(path.indexOf(block.id)), block.id].join(" → "));
    }
    active.add(block.id);
    for (const ref of Object.values(block.inputs)) {
      if (Object.hasOwn(doc.inputs, ref)) continue;
      const [id, output, extra] = ref.split(".");
      const dependency = byId.get(id);
      if (!dependency || extra !== undefined || (dependency.outputs.length
        ? !dependency.outputs.includes(output) : output !== undefined)) {
        throw Error(`${block.id}: unknown input "${ref}"`);
      }
      visit(dependency);
    }
    active.delete(block.id);
    visited.add(block.id);
    ordered.push(block);
  }
  for (const block of byId.values()) visit(block);
  return ordered;
}
