import { useRef, useState } from "react";
import { Form, Link, useFetcher, useLocation, useNavigate } from "react-router";
import { ChartNoAxesCombined, ChevronDown, FileUp, Files, LayoutGrid, NotebookText, Plus, Star, Table2 } from "lucide";
import { serializeNotebook } from "@models/notebook";
import { notebookPath } from "../lib/urls";
import type { action } from "../routes/home";
import { Icon } from "../notebook/Icon";
import { api } from "../notebook/client";
import "./library.css";

export const types = { all: LayoutGrid, artifact: ChartNoAxesCombined, dataset: Table2, notebook: NotebookText, file: Files };

function Create({ signedIn }: { signedIn: boolean }) {
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState("artifact");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const create = useFetcher<typeof action>();
  function show(value: string) {
    menu.current?.hidePopover();
    setMode(value);
    setError("");
    dialog.current?.showModal();
  }
  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/datasets?name=" + encodeURIComponent(file.name), { method: "POST", body: file });
      const result = await response.json() as { id: string; error?: { message: string } };
      if (!response.ok) throw Error(result.error?.message || "Upload failed.");
      const entry = "index.notebook.md";
      const source = serializeNotebook({ inputs: { data: "files/" + result.id + "@1" }, blocks: [{ language: "input", id: "data" }] });
      const notebook = await api<{ id: string }>("notebooks", "POST", {
        title: file.name.replace(/\.[^.]+$/, ""), entry, files: { [entry]: source },
      });
      await navigate(notebookPath(notebook.id));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <button className="primary create-trigger" popoverTarget="create-menu">
      <Icon shape={Plus} /> Create <Icon shape={ChevronDown} />
    </button>
    <div id="create-menu" className="create-menu" ref={menu} popover="auto">
      {!signedIn ? <p>Sign in to create a notebook, artifact or dataset.</p> : <>
        <Form action="/?index" method="post">
          <button name="intent" value="notebook"><Icon shape={NotebookText} />Blank notebook</button>
        </Form>
        <button onClick={() => show("artifact")}><Icon shape={ChartNoAxesCombined} />Artifact</button>
        <button onClick={() => show("dataset")}><Icon shape={Table2} />Dataset from file</button>
        <button onClick={() => show("template")}><Icon shape={LayoutGrid} />From template</button>
        <Link to="/notebook?import"><Icon shape={FileUp} />Import notebook</Link>
      </>}
    </div>
    <dialog ref={dialog} className="new-artifact" aria-label="Create">
      {mode === "dataset" ? <>
        <h2>Dataset from file</h2>
        <form className="create" onSubmit={e => {
          e.preventDefault();
          const file = new FormData(e.currentTarget).get("file");
          if (file instanceof File) void upload(file);
        }}>
          <label>CSV or JSON, up to 10 MiB<input type="file" name="file" accept=".csv,.json" required /></label>
          <p className="muted">Your file stays private. Run the notebook on a connected worker to publish a table.</p>
          {error && <p role="alert">{error}</p>}
          <div className="row"><button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="primary" disabled={busy}>Create notebook</button></div>
        </form>
      </> : <>
        <h2>{mode === "artifact" ? "New artifact" : "Start from a template"}</h2>
        <create.Form key={mode} method="post" action="/?index" className="create">
          <label>Title<input name="title" maxLength={200} placeholder="Untitled" /></label>
          <label>Start from<select name="starter" defaultValue={mode === "artifact" ? "hello" : "swing"}>
            <option value="hello">Hello model</option>
            <option value="blank">Blank file</option>
            <option value="custom">Paste code</option>
            <option value="swing">State swing</option>
            <option value="counties">County swing</option>
            <option value="atlas">Boundary atlas</option>
            <option value="elections">Election swing</option>
            <option value="districts">Congressional districts</option>
            <option value="table">Personal table</option>
            <option value="state-map">State map from a table</option>
          </select></label>
          <label className="custom-source">model.tsx<textarea name="source" rows={6} spellCheck={false} /></label>
          {create.data && "createError" in create.data && <p role="alert">{create.data.createError}</p>}
          <div className="row"><button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="primary" name="intent" value="create" disabled={create.state !== "idle"}>Create</button></div>
        </create.Form>
      </>}
    </dialog>
  </>;
}

export function Toolbar({ personal, signedIn }: { personal: boolean; signedIn: boolean }) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const selected = personal ? pathname.endsWith("/files") ? "files" : params.get("tab") ?? "notebook"
    : params.get("type") ?? "all";
  const links = personal ? [
    ["notebook", "Notebooks", "/library", NotebookText],
    ["starred", "Starred", "/library?tab=starred", Star],
    ["files", "Files", "/library/files", Files],
  ] as const : [
    ["all", "All", "/", LayoutGrid], ["artifact", "Artifacts", "/?type=artifact", ChartNoAxesCombined],
    ["dataset", "Datasets", "/?type=dataset", Table2], ["notebook", "Notebooks", "/?type=notebook", NotebookText],
  ] as const;
  return <div className="browse-bar">
    <nav aria-label={personal ? "Library sections" : "Content type"}>
      {links.map(([value, label, to, shape]) =>
        <Link key={value} to={to} aria-current={selected === value ? "page" : undefined} preventScrollReset>
          <Icon shape={shape} />{label}
        </Link>)}
    </nav>
    <Create signedIn={signedIn} />
  </div>;
}
