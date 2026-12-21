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
  const mine = !!caller && url.searchParams.get("view") !== "public";
  const { page, options } = paging(url.searchParams.get("page"), pageSize);
  const [items, used] = await Promise.all([
    s.store.datasets.list(mine ? caller.user.id : null, options.offset, options.limit),
    caller ? s.store.datasets.usage(caller.user.id) : 0,
  ]);
  return { account: libraryAccount(s.env, caller), editor: !!caller && !!sandboxFrameUrl(s), items: items.slice(0, pageSize), more: items.length > pageSize, used, mine, page };
}

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < MiB) return +(bytes / 1024).toFixed(1) + " KiB";
  return +(bytes / MiB).toFixed(2) + " MiB";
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
    {sample ? <div className="table-scroll" tabIndex={0}>
      <table>
        <thead><tr>{sample.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{sample.rows.map((row, i) => <tr key={i}>
          {sample.columns.map(c => <td key={c}>{String(row[c] ?? "—")}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : error ? <p role="alert">Couldn’t load this file. Check access and retry.</p> : "Loading…"}
  </details>;
}

export default function Datasets({ loaderData }: Route.ComponentProps) {
  const { items, mine, account, used, page, more } = loaderData;
  const signedIn = !!account.user;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { revalidate } = useRevalidator();
  const navigate = useNavigate();
  const pageLink = (p: number) => "/datasets?" + (mine ? "" : "view=public&") + "page=" + p;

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
      if (init.method === "POST" && (!mine || page > 1)) await navigate("/datasets");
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

  function toggle(file: DatasetFile) {
    const publish = file.status === "private";
    if (!confirm(publish ? "Publish " + file.name + "? Anyone can download and reuse the entire file."
      : "Make " + file.name + " private? Others will lose access, but can keep existing copies.")) return;
    void write("/" + file.id, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: publish ? "public" : "private" }) });
  }

  return <main className="library datasets">
    <title>Datasets · Models</title>
    <link rel="alternate" type="text/markdown" href={listingPath("/datasets", mine ? 1 : page)} />
    <LibraryHeader {...account} />
    <div className="dataset-heading">
      <div className="section-heading">
        <h1>{mine ? "Your datasets" : "Public datasets"}</h1>
        {signedIn && <Link to={mine ? "/datasets?view=public" : "/datasets"}>
          {mine ? "Public datasets" : "Your datasets"} →
        </Link>}
      </div>
      <p className="muted">{mine ? "Files start private. You decide which ones to share."
        : "Explore tables published by the community. Anyone can download these files."}</p>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className={signedIn ? "library-workspace" : undefined}>
      <section aria-label="Dataset files">
        {items.map(file => <article key={file.id}>
          <div className="row">
            <h2>{file.name}</h2>
            {mine && <span className="badge">{file.status}</span>}
          </div>
          <p className="muted">{file.rows.toLocaleString("en-US")} rows · {file.columns} columns · {size(file.bytes)}</p>
          <FilePreview file={file} />
          {loaderData.editor && <p className="muted">From <code>@models/data</code> use <code>{file.status === "public"
            ? 'await publicTable("' + file.id + '")' : "await selectedTable()"}</code></p>}
          <div className="row">
            <a href={"/api/v1/datasets/" + file.id} download>Download</a>
            {loaderData.editor && <Form className="row" method="post" action="/?index">
              <input type="hidden" name="intent" value="table" />
              <input type="hidden" name="id" value={file.id} />
              <button type="submit">Use in new model</button>
              {file.columns >= 2 && <button type="submit" name="starter" value="state-map">Map by state</button>}
            </Form>}
            {loaderData.editor && file.columns >= 3 &&
              <Link to={file.status === "public" ? "/markets?dataset=" + file.id : "/markets"}>Blend with Polymarket</Link>}
            {mine && <>
              <button disabled={busy} onClick={() => toggle(file)}>{file.status === "private" ? "Publish" : "Make private"}</button>
              <button disabled={busy} onClick={() => {
                if (confirm("Permanently delete " + file.name + " and free " + size(file.bytes) + "?")) {
                  void write("/" + file.id, { method: "DELETE" });
                }
              }}>Delete</button>
            </>}
          </div>
        </article>)}
        {!items.length && <div className="empty-list">
          <h2>{page > 1 ? "No more files" : mine ? "No datasets yet" : "No public datasets yet"}</h2>
          {mine && page === 1 && <p className="muted">Upload a table to preview its first five rows.</p>}
        </div>}
        {(page > 1 || more) && <nav className="pagination" aria-label="Dataset pages">
          {page > 1 && <Link to={pageLink(page - 1)}>← Previous</Link>}
          Page {page}
          {more && <Link to={pageLink(page + 1)}>Next →</Link>}
        </nav>}
      </section>
      {signedIn && <aside>
        <h2>Upload a dataset</h2>
        <form className="create" onSubmit={event => { event.preventDefault(); upload(); }}>
          <label>Dataset file<input ref={input} required disabled={busy} type="file" accept=".csv,.json" /></label>
          <p className="muted">Use a CSV with column headers or a JSON array of flat records. Up to 10 MiB per file.</p>
          <button type="submit" disabled={busy} className="primary">Upload privately</button>
        </form>
        <label className="space-meter">
          <span>{size(used)} of 100 MiB used</span>
          <progress value={used} max={storageLimit} />
        </label>
      </aside>}
    </div>
  </main>;
}
