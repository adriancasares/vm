import type { ExecutableBlock, Notebook } from "@models/protocol";
import { createContext, type ReactNode } from "react";
import type { InputDetails } from "./plan";

export const InputLookup = createContext<InputDetails & { local?: (id: string) => ReactNode }>({ status: {}, labels: {} });

export function Connections({ doc, block, onChange }: {
  doc: Notebook; block: ExecutableBlock; onChange: (block: ExecutableBlock) => void;
}) {
  const visual = block.language === "tsx" || block.language === "artifact";
  const options = [...Object.keys(doc.inputs), ...doc.blocks.flatMap(b =>
    !("source" in b) || b.id === block.id || b.language === "tsx" || b.language === "artifact"
      ? [] : b.outputs.length ? b.outputs.map(o => b.id + "." + o) : [b.id])];

  return <div className="nd-inputs nd-bar">
    <b>Inputs</b>
    {!options.length && <span>Type /input to attach a dataset or create a SQL or Python block.</span>}
    {visual && <span>Bind one table and read it with <code>selectedTable()</code> from @models/data.</span>}
    {options.map(ref => {
      const name = ref.split(".").at(-1)!;
      const bound = Object.values(block.inputs).includes(ref);
      return <label key={ref}><input type="checkbox" checked={bound}
        disabled={!bound && (Object.hasOwn(block.inputs, name) || (visual && !!Object.keys(block.inputs).length))}
        onChange={() => {
          const inputs = bound
            ? Object.fromEntries(Object.entries(block.inputs).filter(([, value]) => value !== ref))
            : { ...block.inputs, [name]: ref };
          onChange({ ...block, inputs });
        }} />{ref}</label>;
    })}
  </div>;
}
