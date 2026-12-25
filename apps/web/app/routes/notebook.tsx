import { notebookPath } from "../lib/urls";
import { activity } from "../server/library";
import { Link, redirect, useNavigate } from "react-router";
import { useEffect, useState } from "react";
import type { NotebookFiles, NotebookRevision } from "@models/protocol";
import { LibraryHeader } from "../LibraryHeader";
import { getServices } from "../server/context";
import { getCaller, libraryAccount } from "../server/session";
import { sandboxFrameUrl } from "../server/sandbox";
import { notebooks } from "../server/store/notebooks";
import { executionStore } from "../server/store/execution";
import { NotFoundError } from "../server/store/store";
import { api } from "../notebook/client";
import { RepositoryImport } from "../notebook/RepositoryImport";
import { Workspace } from "../notebook/Workspace";
import { notebookIcon } from "../notebook/NotebookAvatar";
import { avatarPath } from "../publish/options";
import clusters from "../../../../examples/notebooks/county-clusters/clusters.notebook.md?raw";
import sql from "../../../../examples/notebooks/county-clusters/features.sql?raw";
import python from "../../../../examples/notebooks/county-clusters/cluster.py?raw";
import map from "../../../../examples/notebooks/county-clusters/map.tsx?raw";
import type { Route } from "./+types/notebook";
import "../notebook/workspace.css";

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, context, params }: Route.LoaderArgs) {
  if (!params.id && !new URL(request.url).searchParams.has("import")) throw redirect("/library");
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const account = libraryAccount(s.env, caller);
  const host = new URL(request.url).origin;
  if (!caller) return { account, host };
  const { id } = params;
  const owner = caller.user.id;
  const store = notebooks(s.db, owner);
  if (!id) return { account, host };
  try {
    const source = await store.read(id);
    const queue = executionStore(s.db);
    const [runs, workers, custom] = await Promise.all([queue.list(owner, id), queue.workers(owner), store.icon(id)]);
    const focus = new URL(request.url).searchParams.get("focus");
    const starred = !!Number((await activity(s, owner, id))?.starred);
    const icon = custom ?? notebookIcon(id);
    return { account, host, favicon: avatarPath(icon, "tab"),
      workspace: { accountId: owner, focus, starred, source, icon, runs, workers, frame: sandboxFrameUrl(s) } };
  } catch (error) {
    if (error instanceof NotFoundError) throw new Response("Notebook not found", { status: 404 });
    throw error;
  }
}

const example = { entry: "clusters.notebook.md", files: {
  "clusters.notebook.md": clusters, "features.sql": sql, "cluster.py": python, "map.tsx": map,
} };

export default function Notebook({ loaderData }: Route.ComponentProps) {
  const { account, host, workspace } = loaderData;
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => setBusy(false), []);
  async function create(source: NotebookFiles, title: string) {
    if (busy) return;
    setBusy(true);
    try {
      const snapshot = await api<NotebookRevision>("notebooks", "POST", { ...source, title });
      await navigate(notebookPath(snapshot.id));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className={workspace ? "nb nb-editor" : "library nb"}>
    {workspace ? <Workspace key={workspace.source.id} {...workspace} host={host} /> : <>
      <title>Notebooks · Models</title>
      <LibraryHeader {...account} />
      <div className="section-heading"><h1>Import a notebook</h1><Link to="/library">My Library</Link></div>
      {error && <p role="alert">{error}</p>}
      {account.user ? <div className="nb-library">
        <section><RepositoryImport onImport={create} /></section>
        <aside><h2>County swing clusters</h2>
          <p>Run SQL and Python on your computer, then explore the groups on a map.</p>
          <button disabled={busy} onClick={() => void create(example, "County swing clusters")}>Try county clustering</button>
        </aside>
      </div> : <p>Sign in to import a notebook.</p>}
    </>}
  </main>;
}
