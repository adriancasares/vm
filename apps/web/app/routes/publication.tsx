import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { parseNotebook } from "@models/notebook";
import type { ArrowTable } from "@models/data";
import { LibraryHeader } from "../LibraryHeader";
import { api } from "../notebook/client";
import { blockCode, isArtifact, resultNames } from "../notebook/plan";
import { Prose } from "../notebook/Prose";
import { LivePreview } from "../notebook/Output";
import { getServices } from "../server/context";
import { getCaller, libraryAccount } from "../server/session";
import { publicView, visibleRelease } from "../server/api/publications";
import { ApiError } from "../server/http";
import { sandboxFrameUrl } from "../server/sandbox";
import type { Route } from "./+types/publication";
import "./datasets.css";
import "./publication.css";

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  try {
    const query = new URL(request.url).searchParams;
    const { p, snapshot, version } = await visibleRelease(s, params.id, caller?.user.id,
      query.has("version") ? Number(query.get("version")) : undefined);
    return { ...publicView(p, snapshot, caller?.user.id), version, latest: p.version, sharing: snapshot.sharing,
      frame: sandboxFrameUrl(s), account: libraryAccount(s.env, caller) };
  } catch (e) {
    if (e instanceof ApiError) throw new Response(e.message, { status: e.status });
    throw e;
  }
}

function Table({ name, path, primary }: { name: string; path: string; primary: boolean }) {
  const [sample, setSample] = useState<ArrowTable>();
  const [error, setError] = useState("");
  const url = path + "&table=" + encodeURIComponent(name);
  async function load() {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error();
      const { readArrowTable } = await import("@models/data");
      setSample(readArrowTable(new Uint8Array(await response.arrayBuffer()), 10));
    } catch { setError("Couldn’t load the table. Refresh to check for an updated release."); }
  }
  return <div className="release-table" id={primary ? "published-table" : undefined}>
    <div className="row"><strong>{name}</strong>
      {primary && <span className="badge">Published dataset</span>}
      <a href={url} download>Download Arrow</a>
      {!sample && <button onClick={load}>Preview rows</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {sample && <div className="table-scroll">
      <table><caption>Showing {sample.rows.length} of {sample.total.toLocaleString("en-US")} rows</caption>
        <thead><tr>{sample.columns.map(key => <th key={key}>{key}</th>)}</tr></thead>
        <tbody>{sample.rows.map((row, i) => <tr key={i}>
          {sample.columns.map(key => <td key={key}>{String(row[key] ?? "—")}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

export default function PublishedNotebook({ loaderData }: Route.ComponentProps) {
  const { source, title, version, id, kind, visibility, sharing, account, frame, notebookId } = loaderData;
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
      await navigate("/p/" + id);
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
    <title>{title + " · Models"}</title>
    {(historical || visibility !== "public") && <meta name="robots" content="noindex" />}
    <LibraryHeader {...account} />
    <section className="release-body" key={id + version}>
      <div className="row"><span className="badge">{kind} · v{version}</span>
        <span className="muted">{visibility} · {sharing === "full" ? "Entire notebook" : "Final result only"}</span>
      </div>
      <h1>{title}</h1>
      <p>{loaderData.description}</p>
      {kind === "dataset" && <p>Notebook input <code>datasets/{id}@{version}</code> · <a href="#published-table">Jump to {loaderData.primary}</a></p>}
      {notebookId && loaderData.latest > 1 && <div className="row">
        {version > 1 && <Link to={"?version=" + (version - 1)}>← Previous version</Link>}
        {historical && <>
          <Link to={"?version=" + (version + 1)}>Next version →</Link>
          <Link to={"/p/" + id}>Latest · v{loaderData.latest}</Link>
          <button disabled={busy} onClick={restore}>Restore v{version}</button>
        </>}
      </div>}
      <div className="row">
        {!historical && kind === "artifact" && <Link to={"/m/" + id}>Open artifact</Link>}
        {notebookId && <Link to={"/notebooks/" + notebookId}>Edit working notebook</Link>}
        {!historical && (account.user ? <button disabled={busy} onClick={fork}>Fork notebook</button> : <span className="muted">Sign in to fork</span>)}
      </div>
      {error && <p role="alert">{error}</p>}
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
    </section>
  </main>;
}
