import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { executionOrder, parseNotebook } from "@models/notebook";
import type { ArrowTable } from "@models/data";
import { Download } from "lucide";
import { Icon } from "./Icon";
import { TableSource } from "./TableSource";
import { ReadTable } from "../preview/ReadTable";
import { ViewerBar } from "../ViewerBar";
import { notebookPath, viewerPath } from "../lib/urls";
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

export const releaseDownload = (id: string, version: number) =>
  "/api/v1/publications/" + id + "/download?version=" + version;
export const tableUrl = (path: string, name: string) => path + "&table=" + encodeURIComponent(name);

export async function fetchRows(url: string, primary: boolean, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error();
  const { readArrowTable } = await import("@models/data");
  return readArrowTable(new Uint8Array(await response.arrayBuffer()), primary ? 50000 : 10);
}

function Table({ name, path, primary, auto, initial, provenance }: {
  name: string; path: string; primary: boolean; auto: boolean; initial?: ArrowTable; provenance?: ReactNode;
}) {
  const [sample, setSample] = useState(initial);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!initial && (primary || auto));
  const url = tableUrl(path, name);
  async function load(signal?: AbortSignal) {
    setLoading(true);
    setError("");
    try {
      const rows = await fetchRows(url, primary, signal);
      if (!signal?.aborted) setSample(rows);
    } catch {
      if (!signal?.aborted) setError("Couldn’t load the table. Refresh to check for an updated release.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    if (!initial && (primary || auto)) void load(abort.signal);
    return () => abort.abort();
  }, [primary, auto, url, initial]);
  return <ReadTable name={name} primary={primary} sample={sample} provenance={provenance} actions={<>
    <a href={url} download={name + ".arrow"} title="Download Arrow file"><Icon shape={Download} />Download</a>
    {!sample && !loading && <button onClick={() => load()}>Preview rows</button>}
  </>}>
    {error && <p role="alert">{error}</p>}
    {loading && <p className="muted">Loading rows…</p>}
  </ReadTable>;
}

export default function PublishedNotebook({ loaderData }: { loaderData: Extract<Route.ComponentProps["loaderData"], { page: "release" }> }) {
  const { source, title, version, id, kind, visibility, account, frame, notebookId } = loaderData;
  const location = useLocation();
  const dataset = !loaderData.item && kind === "dataset" && new URLSearchParams(location.search).get("view") !== "notebook";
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
  // The download endpoint serves complete Arrow files. Bound the automatic
  // previews per table and per page, leaving larger results one click away.
  let remaining = 4 * 1024 * 1024;
  const small = new Set(Object.entries(loaderData.tableBytes ?? {}).flatMap(([name, bytes]) => {
    if (bytes > 1024 * 1024 || bytes > remaining || bytes <= 0) return [];
    remaining -= bytes;
    return [name];
  }));
  const download = releaseDownload(id, version);
  const initial = "initialTable" in loaderData ? loaderData.initialTable : undefined;
  const table = (name: string, primary = false) => <Table key={name} name={name} primary={primary}
    provenance={primary && <TableSource page={loaderData} doc={doc} name={name} />}
    initial={initial?.name === name ? initial.rows : undefined} auto={small.has(name)} path={download} />;
  const robots = (historical || visibility !== "public") && <meta name="robots" content="noindex" />;
  const { item } = loaderData;
  const options = <>
    {owner && loaderData.latest > 1 && <>
      {version > 1 && <Link to={"?version=" + (version - 1)}>← Previous version</Link>}
      {historical && <>
        <Link to={"?version=" + (version + 1)}>Next version →</Link>
        <Link to={path}>Latest · v{loaderData.latest}</Link>
        <button disabled={busy} onClick={restore}>Restore v{version}</button>
      </>}
    </>}
    {dataset && !historical && account.user && <NewNotebook title={title} reference={"datasets/" + id + "@" + version} />}
    {notebookId && <Link to={notebookPath(notebookId)}>Edit notebook</Link>}
    {loaderData.ownerId && !notebookId && <>
      <LocalOrigin account={loaderData.ownerId} releaseId={id} />
      <p>To edit, run <code>votermodels open</code> in the original project.</p>
    </>}
    {error && <p role="alert">{error}</p>}
  </>;
  const description = loaderData.description && <p className="release-description">{loaderData.description}</p>;
  if (dataset && loaderData.primary) return <>
    {robots}
    <ViewerBar page={loaderData}>{options}</ViewerBar>
    <main className="dataset-body published-data">
      {table(loaderData.primary, true)}
    </main>
  </>;
  const steps: ReadStep[] = executionOrder(doc).map(b => {
    const inputs = Object.values(b.inputs);
    // The preview reloads its sandbox whenever the input binding changes.
    const release = inputs.length ? { publication: id, version, table: inputs[0] } : undefined;
    const published = b.source.type === "published" ? b.source.reference : "";
    return {
      id: b.id, language: b.language, inputs, file: blockFile(source, b),
      outputs: isArtifact(b) ? [] : resultNames(b),
      preview: isArtifact(b) ? report => frame
        ? <LivePreview frame={frame} debounce={0} onPreview={report} code={published ? "" : blockCode(source, b)} published={published}
            release={release} />
        : <p role="alert">Configure the sandbox to preview this artifact.</p> : undefined,
    };
  });
  if (item) {
    const header = <ViewerBar page={loaderData} />;
    if (item.kind === "dataset") return <>
      {robots}{header}
      <main className="dataset-body published-data">{table(item.name, true)}</main>
    </>;
    const preview = steps.find(step => step.id === item.name)?.preview;
    return <div className="viewer release-artifact">
      {robots}{header}
      {preview ? preview(() => {}) : <p role="alert">Artifact unavailable.</p>}
    </div>;
  }
  return <main className="nb nb-editor">
    {robots}
    <ReaderWorkspace id={notebookId ?? id} title={title} source={source} steps={steps} table={name => table(name, true)}
      heading={kind === "notebook" ? description : undefined} renderHeader={(tools, onTitle) =>
        <ViewerBar page={loaderData} tools={tools} onTitle={onTitle}>{options}</ViewerBar>}>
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
              <a key={name} href={tableUrl(download, name)} download={name + ".arrow"}>
                Download{names.length > 1 && " · " + name}
              </a>)}</div>}>
            {!isArtifact(b) && names.map(name => table(name))}
          </ReadCode>;
        })}
    </ReaderWorkspace>
  </main>;
}
