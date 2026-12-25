import { useState } from "react";
import { useNavigate } from "react-router";
import { serializeNotebook } from "@models/notebook";
import { notebookPath } from "../lib/urls";
import { api } from "./client";

export function NewNotebook({ title, reference }: { title: string; reference: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  async function create() {
    setBusy(true);
    setError("");
    try {
      const entry = "index.notebook.md";
      const source = serializeNotebook({ inputs: { data: reference }, blocks: [{ language: "input", id: "data" }] });
      const notebook = await api<{ id: string }>("notebooks", "POST", { title, entry, files: { [entry]: source } });
      await navigate(notebookPath(notebook.id));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" disabled={busy} onClick={create}>{busy ? "Creating…" : "Use in new notebook"}</button>
    {error && <span role="alert" className="error">{error}</span>}
  </>;
}
