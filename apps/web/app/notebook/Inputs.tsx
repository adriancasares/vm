import { useState } from "react";
import type { ExecutableBlock, Notebook } from "@models/protocol";
import { attachInput, datasetReference, electionYears, uniqueName } from "./document-edit";

export function Datasets({ doc, update }: { doc: Notebook; update: (inputs: Notebook["inputs"]) => void }) {
  const [choice, select] = useState(electionYears[0]);
  const [message, setMessage] = useState("");
  const entries = Object.entries(doc.inputs);
  const isFile = choice === "file";
  const suggested = uniqueName(doc, isFile ? "data" : "votes" + choice.slice(-2));
  return <details className="nd-sources">
    <summary>{entries.length ? "Datasets · " + entries.length : "Attach a dataset"}</summary>
    {entries.map(([name, ref]) => {
      const locked = doc.blocks.some(b => b.language !== "markdown" && b.language !== "input" && Object.values(b.inputs).includes(name));
      const election = /^models\/president-(2016|2020|2024)-county@(medsl-v20|latest)$/.exec(ref);
      return <div key={name} className="nd-bar">
        <code>{name}</code> {election ? <>
          {election[1]} presidential results
          <select aria-label={name + " version"} value={election[2]}
            onChange={e => update({ ...doc.inputs, [name]: datasetReference(election[1], e.target.value) })}>
            <option value="medsl-v20">Pinned · MEDSL v20</option>
            <option value="latest">Follow latest</option>
          </select>
        </> : ref}
        <button type="button" disabled={locked} aria-label={"Remove " + name}
          title={locked ? "Disconnect this dataset from its blocks first" : "Remove dataset"}
          onClick={() => {
            const inputs = { ...doc.inputs };
            delete inputs[name];
            update(inputs);
          }}>Remove</button>
      </div>;
    })}
    <div className="nd-bar">
      <form onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = new FormData(form);
        try {
          const ref = datasetReference(isFile ? String(values.get("file")) : choice, String(values.get("version")));
          const alias = String(values.get("alias")).trim() || suggested;
          update(attachInput(doc, alias, ref));
          setMessage("");
          form.reset();
          select(electionYears[0]);
        } catch (e) { setMessage((e as Error).message); }
      }}>
        <select aria-label="Dataset to attach" value={choice} onChange={e => { select(e.target.value); setMessage(""); }}>
          {electionYears.map(year => <option value={year} key={year}>{year} presidential results</option>)}
          <option value="file">Public upload</option>
        </select>
        {isFile ? <input name="file" placeholder="Public file ID" aria-label="Public file ID" required />
          : <select name="version" aria-label="Version policy">
            <option value="medsl-v20">Pinned · MEDSL v20</option>
            <option value="latest">Follow latest</option>
          </select>}
        <input name="alias" placeholder={suggested} size={12} aria-label="Dataset alias" />
        <button>Attach</button>
      </form>
    </div>
    {message && <p role="alert" className="error">{message}</p>}
    <div className="muted">Select the dataset under Inputs in each block that needs it.</div>
  </details>;
}

export function Connections({ doc, block, onChange }: {
  doc: Notebook; block: ExecutableBlock; onChange: (block: ExecutableBlock) => void;
}) {
  const visual = block.language === "tsx" || block.language === "artifact";
  const options = [...Object.keys(doc.inputs), ...doc.blocks.flatMap(b =>
    b.language === "markdown" || b.language === "input" || b.id === block.id || b.language === "tsx" || b.language === "artifact"
      ? [] : b.outputs.length ? b.outputs.map(o => b.id + "." + o) : [b.id])];

  return <div className="nd-inputs nd-bar">
    <b>Inputs</b>
    {!options.length && <span>Attach a dataset in Notebook options or create a SQL or Python block.</span>}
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
