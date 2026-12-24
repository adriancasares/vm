import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { parseNotebook } from "@models/notebook";
import type { ArrowTable } from "@models/data";
import { LibraryHeader } from "../LibraryHeader";
import { StarButton } from "../Activity";
import { viewerPath } from "../lib/urls";
import { NewNotebook } from "./NewNotebook";
import { api } from "./client";
import { blockCode, isArtifact, resultNames } from "./plan";
import { Prose } from "./Prose";
import { LivePreview } from "./Output";
import type { Route } from "../routes/+types/viewer";
import "../routes/datasets.css";
import "../routes/publication.css";
function Table({ name, path, primary }: { name: string; path: string; primary: boolean }) {
  const [sample, setSample] = useState<ArrowTable>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const url = path + "&table=" + encodeURIComponent(name);
  async function load() {
    setError("");
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error();
      const { readArrowTable } = await import("@models/data");
      setSample(readArrowTable(new Uint8Array(await response.arrayBuffer()), primary ? 50000 : 10));
    } catch { setError("Couldn’t load the table. Refresh to check for an updated release."); }
  }
  useEffect(() => { if (primary) void load(); }, [primary, url]);
  const rows = sample && (query ? sample.rows.filter(row =>
    Object.values(row).some(value => String(value).toLowerCase().includes(query.toLowerCase()))) : sample.rows);
  return <div className="release-table" id={primary ? "published-table" : undefined}>
    <div className="row"><strong>{name}</strong>
      {primary && sample && <input type="search" aria-label="Search rows" placeholder="Search rows"
        value={query} onChange={e => { setQuery(e.target.value); setOffset(0); }} />}
      <a href={url} download>Download Arrow</a>
      {!sample && (!primary || error) && <button onClick={load}>Preview rows</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!sample && primary && !error && <p className="muted">Loading rows…</p>}
    {sample && rows && <div className="table-scroll">
      <table><caption>{rows.length ? (offset + 1) + "–" + Math.min(offset + 25, rows.length) + " of " : ""}{rows.length.toLocaleString("en-US")} {query ? "matches" : "rows"}
        {sample.total > sample.rows.length && " · Preview of " + sample.total.toLocaleString("en-US") + " rows"}</caption>
        <thead><tr>{sample.columns.map(key => <th key={key}>{key}</th>)}</tr></thead>
        <tbody>{rows.slice(offset, offset + 25).map((row, i) => <tr key={i}>
          {sample.columns.map(key => <td key={key}>{String(row[key] ?? "—")}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
    {rows && rows.length > 25 && <div className="pagination">
      <button disabled={!offset} onClick={() => setOffset(offset - 25)}>Previous</button>
      <button disabled={offset + 25 >= rows.length} onClick={() => setOffset(offset + 25)}>Next</button>
    </div>}
  </div>;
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
  const table = (name: string) => <Table key={id + version + name} name={name} primary={kind === "dataset" && name === loaderData.primary}
    path={"/api/v1/publications/" + id + "/download?version=" + version} />;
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
      {doc.blocks.map((b, i) => {
        if (b.language === "markdown") return <Prose key={i} content={b.content} />;
        if (b.language === "clear") return <p key={b.id}>Free up space</p>;
        if (b.language === "input") return <article key={b.id}>
          {b.domain ? <p>Declared domain · {b.domain}</p> : doc.inputs[b.id] ? table(b.id) : b.id}
        </article>;
        const published = b.source.type === "published" ? b.source.reference : "";
        const code = published ? "" : blockCode(source, b);
        const names = resultNames(b);
        return <article key={b.id}>
          <h2>{b.id} <span className="badge">{b.language}</span></h2>
          <details><summary>{b.source.type === "file" ? b.source.path : "View source"}</summary><pre>{published || code}</pre></details>
          {isArtifact(b) ? frame && <LivePreview code={code} published={published} frame={frame}
            release={names.length ? { publication: id, version, table: names[0] } : undefined} /> : names.map(table)}
        </article>;
      })}
      <details><summary>Notebook source</summary><pre>{source.files[source.entry]}</pre></details>
      </>}
    </section>
  </main>;
}
