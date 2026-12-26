import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { executionOrder, parseNotebook } from "@models/notebook";
import type { ArrowTable } from "@models/data";
import { ReadTable } from "../preview/ReadTable";
import { AccountControls, LibraryHeader } from "../LibraryHeader";
import { StarButton } from "../Activity";
import { notebookItemPath, notebookPath, viewerPath } from "../lib/urls";
import { CopyLink, ReleaseLinks } from "./ReleaseLinks";
import { LocalOrigin } from "./NotebookLocation";
import { NewNotebook } from "./NewNotebook";
import { api } from "./client";
import { blockCode, isArtifact, resultNames } from "./plan";
import { ReadCode, ReadInput } from "./Reader";
import { ReaderWorkspace, ReaderProse, type ReadStep } from "./ReaderWorkspace";
import { blockFile } from "./document-edit";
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
  const owner = !!loaderData.ownerId;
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
      await navigate(notebookPath(copy.id));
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
  const download = "/api/v1/publications/" + id + "/download?version=" + version;
  const table = (name: string, primary = false) => <Table key={name} name={name} primary={primary}
    auto={small.has(name)} path={download} />;
  const robots = (historical || visibility !== "public") && <meta name="robots" content="noindex" />;
  const { item, items } = loaderData;
  const info = <>
      <div className="row"><span className="badge">{kind} · v{version}</span>
        <span className="muted">{visibility} · {loaderData.resultsOnly || sharing === "final" ? "Results only" : "Full notebook"}</span>
      </div>
      <div className="row">{dataset && <h1>{title}</h1>}
        {account.user && (owner || visibility === "public") && <StarButton id={id} title={title} saved={loaderData.starred} />}</div>
      {loaderData.description && <p>{loaderData.description}</p>}
      {owner && loaderData.latest > 1 && <div className="row">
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
        {kind === "dataset" && !historical && <Link to={dataset ? "?view=notebook" : path}>{dataset ? loaderData.resultsOnly ? "View source" : "View notebook" : "Open dataset"}</Link>}
        {notebookId && <Link to={notebookPath(notebookId)}>Edit notebook · Hosted</Link>}
        {loaderData.ownerId && <LocalOrigin account={loaderData.ownerId} releaseId={id} />}
        {!dataset && !historical && (account.user ? <button disabled={busy} onClick={fork}>Fork notebook</button> : <span className="muted">Sign in to fork</span>)}
      </div>
      {owner && <p className="muted">{notebookId
        ? "This release is read-only. Edit a draft and publish an update to change what readers see."
        : "Published from local files. Open the original project with votermodels open to edit and publish an update."}</p>}
      {!historical && kind === "notebook" && <details className="release-menu">
        <summary>Share links</summary>
        <ReleaseLinks release={loaderData} items={items} />
      </details>}
      {!historical && dataset && <CopyLink path={path} label="dataset" />}
      {error && <p role="alert">{error}</p>}
  </>;
  if (dataset && loaderData.primary) return <main className="library datasets release-page">
    {robots}
    <LibraryHeader {...account} />
    <section className="release-body dataset-body">
      {info}
      {table(loaderData.primary, true)}
      <p className="muted">Notebook input <code>datasets/{id}@{version}</code></p>
    </section>
  </main>;
  const steps: ReadStep[] = executionOrder(doc).map(b => {
    const inputs = Object.values(b.inputs);
    // The preview reloads its sandbox whenever the input binding changes.
    const release = inputs.length ? { publication: id, version, table: inputs[0] } : undefined;
    const published = b.source.type === "published" ? b.source.reference : "";
    return {
      id: b.id, language: b.language, inputs, file: blockFile(source, b),
      outputs: isArtifact(b) ? [] : resultNames(b),
      preview: isArtifact(b) ? report => frame
        ? <LivePreview frame={frame} onPreview={report} code={published ? "" : blockCode(source, b)} published={published}
            release={release} />
        : <p role="alert">Configure the sandbox to preview this artifact.</p> : undefined,
    };
  });
  if (item) {
    const back = path + (historical ? "?version=" + version : "");
    const header = <header className="chrome">
      <div className="row">
        <Link className="content-title" to={back}>← {title}</Link>
        <span className="badge">{item.kind} · v{version} · {visibility}</span>
        <h1>{item.name}</h1>
      </div>
      {!historical && <CopyLink path={notebookItemPath(loaderData, item)} label={item.kind + " " + item.name} />}
    </header>;
    if (item.kind === "dataset") return <div className="release-page">
      {robots}{header}
      <main className="release-body dataset-body">{table(item.name, true)}</main>
    </div>;
    const preview = steps.find(step => step.id === item.name)?.preview;
    return <div className="viewer release-artifact">
      {robots}{header}
      {preview ? preview(() => {}) : <p role="alert">Artifact unavailable.</p>}
    </div>;
  }
  return <main className="nb nb-editor">
    {robots}
    <ReaderWorkspace id={notebookId ?? id} title={title} source={source} steps={steps} table={name => table(name, true)}
      tools={<AccountControls {...account} />} heading={<div className="reader-info">{info}</div>}>
        {doc.blocks.map((b, i) => {
          if (b.language === "markdown") return <ReaderProse key={i} content={b.content} pageTitle={i === 0 ? title : undefined} />;
          if (b.language === "clear") return <p key={b.id}>Free up space</p>;
          if (b.language === "input") return <ReadInput key={b.id} name={b.id} domain={b.domain}
            reference={doc.inputs[b.id]} initialOpen={kind !== "notebook"}>
            {!b.domain && doc.inputs[b.id] && table(b.id)}
          </ReadInput>;
          const published = b.source.type === "published" ? b.source.reference : "";
          const names = resultNames(b);
          return <ReadCode key={b.id} name={b.id} language={b.language} published={published}
            code={published ? undefined : blockCode(source, b)} file={blockFile(source, b)}
            options={!isArtifact(b) && <div className="nd-output-menu">{names.map(name =>
              <a key={name} href={download + "&table=" + encodeURIComponent(name)} download>
                Download Arrow{names.length > 1 && " · " + name}
              </a>)}</div>}>
            {!isArtifact(b) && names.map(name => table(name))}
          </ReadCode>;
        })}
        <details><summary>Notebook source</summary><pre>{source.files[source.entry]}</pre></details>
    </ReaderWorkspace>
  </main>;
}
