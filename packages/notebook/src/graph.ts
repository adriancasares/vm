import type { ExecutableBlock, Notebook } from "@models/protocol";

function checkName(name: string) {
  if (!/^[A-Za-z_][\w-]*$/.test(name) || Object.hasOwn(Object.prototype, name)) {
    throw Error(`Invalid notebook identifier "${name}"`);
  }
}

/** Sort dependencies before consumers without changing display order. */
export function executionOrder(doc: Notebook): ExecutableBlock[] {
  const byId = new Map<string, ExecutableBlock>();
  for (const alias of Object.keys(doc.inputs)) checkName(alias);
  for (const block of doc.blocks) {
    if (block.language === "markdown") continue;
    checkName(block.id);
    if (byId.has(block.id) || Object.hasOwn(doc.inputs, block.id)) {
      throw Error(`Duplicate notebook identifier "${block.id}"`);
    }
    for (const name of [...Object.keys(block.inputs), ...block.outputs]) checkName(name);
    if (new Set(block.outputs).size !== block.outputs.length) throw Error(`${block.id}: duplicate output`);
    byId.set(block.id, block);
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
