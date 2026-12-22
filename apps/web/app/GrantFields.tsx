import { useEffect, useState, type ReactNode } from "react";

export const labels = { read: "Read draft", edit: "Read and edit draft", create: "Create one private model and edit it" };

export function GrantFormFields({ children }: { children: ReactNode }) {
  // A selection made before hydration could reset to the default permission.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <fieldset disabled={!ready}>{children}</fieldset>;
}

export function GrantFields({ models }: { models: { id: string; title: string }[] }) {
  const [access, setAccess] = useState(models.length ? "read" : "create");
  return <>
    <label>Access
      <select name="scope" value={access} onChange={e => setAccess(e.target.value)}>
        <option value="workspace">All models and notebooks</option>
        {Object.entries(labels).map(([value, text]) =>
          <option key={value} value={value} disabled={!models.length && value !== "create"}>{text}</option>)}
      </select>
    </label>
    {access !== "create" && access !== "workspace" && <label>Model
      <select name="artifactId" required defaultValue="">
        <option value="" disabled>Select a model</option>
        {models.map(m => <option key={m.id} value={m.id}>{m.title} · {m.id}</option>)}
      </select>
    </label>}
    {access === "workspace" ? <p className="muted">Access lasts 90 days and works only over MCP. The agent can read
      and edit all your models and notebooks, and run notebook code on your computer while your worker is on.
      It cannot publish or delete anything.</p> : <p className="muted">Access lasts seven days. The agent can see all saved source files for this model.
      Only you can publish. Review edits before connecting private data.</p>}
  </>;
}
