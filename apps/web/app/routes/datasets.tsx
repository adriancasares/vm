import { catalog } from "../server/api/publications";
import { api } from "../notebook/client";
import { LibraryHeader } from "../LibraryHeader";
import type { ErrorBody } from "../server/http";
import { useRef, useState } from "react";
import { Form, Link, useNavigate, useRevalidator } from "react-router";
import { fileLimit, MiB, storageLimit, type DatasetFile } from "../lib/datasets";
import { listingPath, paging } from "../lib/paging";
import { parseTable, type TableInput } from "../lib/table";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/datasets";
import "./datasets.css";

export const headers = () => ({ "Cache-Control": "private, no-store" });
const pageSize = 20;
export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const { page, options } = paging(url.searchParams.get("page"), pageSize);
  const frame = sandboxFrameUrl(s);
  const common = { account: libraryAccount(s.env, caller), editor: !!caller && !!frame, page };
  if (url.pathname.replace(/\/$/, "") === "/files") {
    const [items, used] = caller ? await Promise.all([
      s.store.datasets.list(caller.user.id, options.offset, options.limit),
      s.store.datasets.usage(caller.user.id),
    ]) : [[], 0] as const;
    return { ...common, files: true as const, items: items.slice(0, pageSize), more: items.length > pageSize, used };
  }
  const mine = !!caller && url.searchParams.get("view") === "mine";
  const query = url.searchParams.get("q")?.trim().slice(0, 200) ?? "";
  const items = await catalog(s, mine ? caller.user.id : undefined, query, mine, options.offset);
  return { ...common, files: false as const, mine, query, base: frame && new URL("/data/", frame).href,
    items: items.slice(0, pageSize), more: items.length > pageSize };
}

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < MiB) return +(bytes / 1024).toFixed(1) + " KiB";
  return +(bytes / MiB).toFixed(2) + " MiB";
}

function PreviewRows({ sample }: { sample: TableInput }) {
  return <div className="table-scroll" tabIndex={0}>
    <table>
      <thead><tr>{sample.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{sample.rows.map((row, i) => <tr key={i}>
        {sample.columns.map(c => <td key={c}>{String(row[c] ?? "—")}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function OfficialTable({ base, year }: { base: string; year: number }) {
  const id = `president-${year}-county`;
  const [sample, setSample] = useState<{ table: TableInput; url: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function load() {
    setLoading(true);
    setError(false);
    try {
      // The sandbox ships the public Arrow release. Ignore unrelated manifest entries.
      const { httpSource, readArrowTable, readManifest } = await import("@models/data");
      const source = httpSource(base, url => fetch(url, { credentials: "omit" }));
      const manifest = await readManifest(source);
      const info = manifest.tables.find(t => t.id === id && t.revision === "medsl-v20");
      if (!info) throw Error();
      const table = readArrowTable(await source.read(info.file), 5);
      setSample({ table, url: base + info.file });
    } catch { setError(true); }
    finally { setLoading(false); }
  }
  return <details onToggle={e => { if (e.currentTarget.open && !sample && !loading) void load(); }}>
    <summary>{year} · Preview county returns</summary>
    {sample ? <>
      <p className="muted">First five of {sample.table.total.toLocaleString("en-US")} reporting units · <code>{id}</code></p>
      <PreviewRows sample={sample.table} />
      <a href={sample.url}>Download {year} Arrow table</a>
    </> : error ? <p role="alert">Couldn’t load this table. <button onClick={load}>Retry</button></p>
      : <p role="status">Loading table…</p>}
  </details>;
}

function PresidentialResults({ base, editor }: { base: string | null; editor: boolean }) {
  return <article className="county-returns">
    <div className="row">
      <h2>US presidential results by county</h2>
      <span className="badge">Models</span>
    </div>
    <p className="muted">Compare the 2016, 2020 and 2024 elections across 3,104 reporting units.
      Coverage is partial. Use another source for national totals.</p>
    {base && [2024, 2020, 2016].map(year => <OfficialTable key={year} base={base} year={year} />)}
    <p className="muted">Margin is Democratic votes minus Republican votes, divided by all votes.</p>
    <div className="row">
      <a href="https://doi.org/10.7910/DVN/VOQCHQ">MIT Election Lab · V20 · CC0</a>
      <Link to="/docs/data-availability">Coverage notes</Link>
      {editor && <Form method="post" action="/?index">
        <input type="hidden" name="intent" value="create" />
        <input type="hidden" name="starter" value="counties" />
        <input type="hidden" name="title" value="County swing" />
        <button type="submit">Create county swing map</button>
      </Form>}
    </div>
  </article>;
}

function FilePreview({ file }: { file: DatasetFile }) {
  const [sample, setSample] = useState<TableInput>();
  const [error, setError] = useState(false);
  async function load() {
    try {
      const response = await fetch("/api/v1/datasets/" + file.id);
      if (!response.ok) throw Error();
      setSample(parseTable(file.name, await response.arrayBuffer(), 5));
    } catch { setError(true); }
  }
  return <details onToggle={e => { if (e.currentTarget.open && !sample) void load(); }}>
    <summary>Preview rows</summary>
    {sample ? <PreviewRows sample={sample} /> : error ? <p role="alert">Couldn’t load this file. Check access and retry.</p> : "Loading…"}
  </details>;
}

function NewNotebook({ title, reference }: { title: string; reference: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  async function create() {
    setBusy(true);
    setError("");
    try {
      const { serializeNotebook } = await import("@models/notebook");
      const entry = "index.notebook.md";
      const source = serializeNotebook({ inputs: { data: reference }, blocks: [{ language: "input", id: "data" }] });
      const notebook = await api<{ id: string }>("notebooks", "POST", { title, entry, files: { [entry]: source } });
      await navigate("/notebooks/" + notebook.id);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" disabled={busy} onClick={create}>{busy ? "Creating…" : "Use in new notebook"}</button>
    {error && <span role="alert" className="error">{error}</span>}
  </>;
}

type Library = Route.ComponentProps["loaderData"];

function Pagination({ page, more, path }: { page: number; more: boolean; path: (page: number) => string }) {
  if (!more && page === 1) return null;
  return <nav className="pagination" aria-label="Library pages">
    {page > 1 && <Link to={path(page - 1)}>← Previous</Link>}
    Page {page}
    {more && <Link to={path(page + 1)}>Next →</Link>}
  </nav>;
}

function Catalog({ items, mine, account, page, more, query, base, editor }: Extract<Library, { files: false }>) {
  const path = (p: number) => {
    const params = new URLSearchParams({ page: String(p) });
    if (mine) params.set("view", "mine");
    if (query) params.set("q", query);
    return "/datasets?" + params;
  };
  return <>
    <title>Datasets · Models</title>
    <link rel="alternate" type="text/markdown" href={listingPath("/datasets", mine ? 1 : page)} />
    <div className="dataset-heading">
      <div className="section-heading">
        <h1>{mine ? "Your datasets" : "Public datasets"}</h1>
        {account.user && <Link to={mine ? "/datasets" : "/datasets?view=mine"}>
          {mine ? "Public datasets" : "Your datasets"} →
        </Link>}
      </div>
      <p className="muted">{mine ? <>Publish a table from a <Link to="/notebooks">notebook</Link> to list it here.
        {" "}Manage private uploads in <Link to="/files">Files</Link>.</>
        : "Explore data from Models and tables published by the community."}</p>
      <Form method="get" role="search" className="row dataset-search">
        {mine && <input type="hidden" name="view" value="mine" />}
        <input type="search" name="q" key={query} defaultValue={query} maxLength={200}
          aria-label="Search datasets" placeholder="Search datasets by title or ID" />
        <button type="submit">Search</button>
        {query && <Link to={mine ? "/datasets?view=mine" : "/datasets"}>Clear</Link>}
      </Form>
    </div>
    <section aria-label="Dataset releases">
      {!mine && page === 1 && (!query || /president|county|election|2016|2020|2024|medsl/i.test(query)) &&
        <PresidentialResults base={base} editor={editor} />}
      {items.map(item => <article key={item.id}>
        <div className="row">
          <h2><Link to={"/p/" + item.id}>{item.title}</Link></h2>
          <span className="badge">v{item.version}</span>
          {mine && <span className="badge">{item.visibility}</span>}
        </div>
        {item.description && <p className="muted">{item.description}</p>}
        <div className="row">
          <Link to={"/p/" + item.id}>View release →</Link>
          {account.user && <NewNotebook title={item.title} reference={"datasets/" + item.id + "@" + item.version} />}
        </div>
      </article>)}
      {!items.length && (mine || query || page > 1) && <div className="empty-list">
        <h2>{page > 1 ? "No more datasets" : query ? "No matching publications" : "No published datasets yet"}</h2>
      </div>}
      <Pagination page={page} more={more} path={path} />
    </section>
  </>;
}

function Files({ items, account, used, page, more, editor }: Extract<Library, { files: true }>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { revalidate } = useRevalidator();
  const navigate = useNavigate();
  const pageLink = (p: number) => "/files?page=" + p;

  async function write(path: string, init: RequestInit) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/datasets" + path, init);
      if (!response.ok) {
        const body = await response.json() as ErrorBody;
        setError(body.error?.message || "Check the file and try again.");
        return;
      }
      if (init.method === "POST" && input.current) input.current.value = "";
      if (init.method === "POST" && page > 1) await navigate("/files");
      else if (init.method === "DELETE" && page > 1 && items.length === 1) await navigate(pageLink(page - 1));
      else await revalidate();
    } catch { setError("Couldn’t update your library. Please try again."); }
    finally { setBusy(false); }
  }

  function upload() {
    const file = input.current?.files?.[0];
    if (!file) return;
    if (file.size > fileLimit) return setError("Each file must be 10 MiB or smaller.");
    if (used + file.size > storageLimit) return setError("This upload would exceed your 100 MiB storage limit.");
    void write("?name=" + encodeURIComponent(file.name), { method: "POST", body: file });
  }

  if (!account.user) return <>
    <title>Files · Models</title>
    <h1>Files</h1><p>Sign in to upload and reuse private files across your notebooks.</p>
  </>;
  return <>
    <title>Files · Models</title>
    <div className="dataset-heading">
      <div className="section-heading"><h1>Your files</h1></div>
      <p className="muted">Uploads stay private. Use a file in any notebook and publish a selected result as a dataset.</p>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="library-workspace">
      <section aria-label="Your files">
        {items.map(file => <article key={file.id}>
          <div className="row">
            <h2>{file.name}</h2>
            <span className="badge">{file.status}</span>
          </div>
          <p className="muted">{file.rows.toLocaleString("en-US")} rows · {file.columns} columns · {size(file.bytes)}</p>
          <FilePreview file={file} />
          {editor && <p className="muted">From <code>@models/data</code> use <code>{file.status === "public"
            ? 'await publicTable("' + file.id + '")' : "await selectedTable()"}</code></p>}
          <div className="row">
            <a href={"/api/v1/datasets/" + file.id} download>Download</a>
            <NewNotebook title={file.name} reference={"files/" + file.id + "@1"} />
            {editor && <Form className="row" method="post" action="/?index">
              <input type="hidden" name="intent" value="table" />
              <input type="hidden" name="id" value={file.id} />
              <button type="submit">Use in new model</button>
              {file.columns >= 2 && <button type="submit" name="starter" value="state-map">Map by state</button>}
            </Form>}
            {editor && file.columns >= 3 &&
              <Link to={file.status === "public" ? "/markets?dataset=" + file.id : "/markets"}>Blend with Polymarket</Link>}
            {file.status === "public" && <button disabled={busy} onClick={() => {
              if (confirm("Make " + file.name + " private? Existing copies will still work.")) {
                void write("/" + file.id, { method: "PATCH", headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ status: "private" }) });
              }
            }}>Make private</button>}
            <button disabled={busy} onClick={() => {
              if (confirm("Permanently delete " + file.name + "? Notebooks using this file will need a replacement.")) {
                void write("/" + file.id, { method: "DELETE" });
              }
            }}>Delete</button>
          </div>
        </article>)}
        {!items.length && <div className="empty-list">
          <h2>{page > 1 ? "No more files" : "No files yet"}</h2>
          {page === 1 && <p className="muted">Upload a table to preview its first five rows.</p>}
        </div>}
        <Pagination page={page} more={more} path={pageLink} />
      </section>
      <aside>
        <h2>Upload a file</h2>
        <form className="create" onSubmit={event => { event.preventDefault(); upload(); }}>
          <label>File<input ref={input} required disabled={busy} type="file" accept=".csv,.json" /></label>
          <p className="muted">Use a CSV with column headers or a JSON array of flat records. Up to 10 MiB per file.</p>
          <button type="submit" disabled={busy} className="primary">Upload privately</button>
        </form>
        <label className="space-meter">
          <span>{size(used)} of 100 MiB used</span>
          <progress value={used} max={storageLimit} />
        </label>
      </aside>
    </div>
  </>;
}

export default function Datasets({ loaderData }: Route.ComponentProps) {
  return <main className="library datasets">
    <LibraryHeader {...loaderData.account} />
    {loaderData.files ? <Files {...loaderData} /> : <Catalog {...loaderData} />}
  </main>;
}
