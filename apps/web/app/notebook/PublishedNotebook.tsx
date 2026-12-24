import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { parseNotebook } from "@models/notebook";
import type { ArrowTable } from "@models/data";
import { ReadTable } from "../preview/ReadTable";
import { LibraryHeader } from "../LibraryHeader";
import { StarButton } from "../Activity";
import { viewerPath } from "../lib/urls";
import { NewNotebook } from "./NewNotebook";
import { api } from "./client";
import { blockCode, isArtifact, resultNames } from "./plan";
import { ReadCode, ReadInput, Reader } from "./Reader";
import { Prose } from "./Prose";
import { LivePreview } from "./Output";
import type { Route } from "../routes/+types/viewer";
import "../routes/datasets.css";
import "../routes/publication.css";

function Table({ name, path, primary, auto }: { name: string; path: string; primary: boolean; auto: boolean }) {
  const [sample, setSample] = useState<ArrowTable>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const url = path + "&table=" + encodeURIComponent(name);
  async function load(signal?: AbortSignal) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw Error();
      const { readArrowTable } = await import("@models/data");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!signal?.aborted) setSample(readArrowTable(bytes, primary ? 50000 : 10));
    } catch {
      if (!signal?.aborted) setError("Couldn’t load the table. Refresh to check for an updated release.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    if (primary || auto) void load(abort.signal);
    return () => abort.abort();
  }, [primary, auto, url]);
  return <ReadTable name={name} primary={primary} sample={sample} actions={<>
    <a href={url} download>Download Arrow</a>
    {!sample && !loading && <button onClick={() => load()}>Preview rows</button>}
  </>}>
    {error && <p role="alert">{error}</p>}
    {loading && <p className="muted">Loading rows…</p>}
  </ReadTable>;
}

export default function PublishedNotebook({ loaderData }: { loaderData: Extract<Route.ComponentProps["loaderData"], { page: "release" }> }) {
  const { source, title, version, id, kind, visibility, sharing, account, frame, notebookId } = loaderData;
  const location = useLocation();
  const dataset = kind === "dataset" && new URLSearchParams(location.search).get("view") !== "notebook";
  const path = viewerPath(loaderData);
  const doc = parseNotebook(source.files[source.entry]);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const historical = version !== loaderData.latest;
  async function restore() {
    if (!confirm("Restore v" + version + " as a new " + visibility + " release? This shares all the source and data shown here. Your working notebook stays unchanged.")) return;
    setBusy(true);
    try {
      await api("publications/" + id + "/restore", "POST", {
        version: loaderData.latest, visibility, from: version, confirmed: true,
      });
      await navigate(path);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function fork() {
    setBusy(true);
    try {
      const copy = await api<{ id: string }>("publications/" + id + "/fork", "POST", { version });
      await navigate("/notebooks/" + copy.id);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  // The download endpoint serves complete Arrow files. Bound the automatic
  // previews per table and per page, leaving larger results one click away.
  let remaining = 4 * 1024 * 1024;
  const small = new Set(Object.entries(loaderData.tableBytes ?? {}).flatMap(([name, bytes]) => {
    if (bytes > 1024 * 1024 || bytes > remaining || bytes <= 0) return [];
    remaining -= bytes;
    return [name];
  }));
  const table = (name: string) => <Table key={id + version + name} name={name} primary={dataset && name === loaderData.primary}
    auto={small.has(name)} path={"/api/v1/publications/" + id + "/download?version=" + version} />;
  return <main className="library datasets release-page">
    {(historical || visibility !== "public") && <meta name="robots" content="noindex" />}
    <LibraryHeader {...account} />
    <section className={dataset ? "release-body dataset-body" : "release-body"} key={id + version}>
      <div className="row"><span className="badge">{kind} · v{version}</span>
        <span className="muted">{visibility} · {sharing === "full" ? "Entire notebook" : "Final result only"}</span>
      </div>
      <div className="row"><h1>{title}</h1>
        {account.user && (notebookId || visibility === "public") && <StarButton id={id} title={title} saved={loaderData.starred} />}</div>
      <p>{loaderData.description}</p>
      {notebookId && loaderData.latest > 1 && <div className="row">
        {version > 1 && <Link to={"?version=" + (version - 1)}>← Previous version</Link>}
        {historical && <>
          <Link to={"?version=" + (version + 1)}>Next version →</Link>
          <Link to={path}>Latest · v{loaderData.latest}</Link>
          <button disabled={busy} onClick={restore}>Restore v{version}</button>
        </>}
      </div>}
      <div className="row">
        {!historical && kind === "artifact" && <Link to={path}>Open artifact</Link>}
        {dataset && !historical && account.user && <NewNotebook title={title} reference={"datasets/" + id + "@" + version} />}
        {kind === "dataset" && !historical && <Link to={dataset ? "?view=notebook" : path}>{dataset ? "View notebook" : "Open dataset"}</Link>}
        {notebookId && <Link to={"/notebooks/" + notebookId}>Edit notebook</Link>}
        {!dataset && !historical && (account.user ? <button disabled={busy} onClick={fork}>Fork notebook</button> : <span className="muted">Sign in to fork</span>)}
      </div>
      {error && <p role="alert">{error}</p>}
      {dataset && loaderData.primary ? <>
        {table(loaderData.primary)}
        <p className="muted">Notebook input <code>datasets/{id}@{version}</code></p>
      </> : <>
      <Reader>
        {doc.blocks.map((b, i) => {
          if (b.language === "markdown") return <Prose follow="link" key={i} content={b.content} pageTitle={i === 0 ? title : undefined} />;
          if (b.language === "clear") return <p key={b.id}>Free up space</p>;
          if (b.language === "input") return <ReadInput key={b.id} name={b.id} domain={b.domain}
            reference={doc.inputs[b.id]} initialOpen={kind !== "notebook"}>
            {!b.domain && doc.inputs[b.id] && table(b.id)}
          </ReadInput>;
          const published = b.source.type === "published" ? b.source.reference : "";
          const code = published ? "" : blockCode(source, b);
          const names = resultNames(b);
          return <ReadCode key={b.id} name={b.id} language={b.language} published={published}
            code={published ? undefined : code} file={b.source.type === "file" ? b.source.path : undefined}>
            {isArtifact(b) ? frame && <LivePreview code={code} published={published} frame={frame}
              release={names.length ? { publication: id, version, table: names[0] } : undefined} /> : names.map(table)}
          </ReadCode>;
        })}
      </Reader>
      <details><summary>Notebook source</summary><pre>{source.files[source.entry]}</pre></details>
      </>}
    </section>
  </main>;
}
