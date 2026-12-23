import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide";
import type { InputBlock } from "@models/protocol";
import { fileLimit, type DatasetFile } from "../lib/datasets";
import { api } from "./client";
import { Icon } from "./Icon";
import type { Listing } from "./targets";

const electionYears = ["2024", "2020", "2016"];
const electionReference = (year: string, version: string) => `models/president-${year}-county@${version}`;

interface Props {
  block: InputBlock;
  reference?: string;
  replace: (next: InputBlock, reference?: string) => boolean;
}

function PublishedPicker({ reference, select }: { reference?: string; select: (ref: string) => void }) {
  const [query, search] = useState(reference?.split(/[/@]/)[1] ?? "");
  const [results, setResults] = useState<Listing[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let current = true;
    const value = query.trim();
    setResults([]);
    setMessage("Searching…");
    let id: string | undefined;
    if (/^(?:https?:|\/)/i.test(value)) {
      try {
        const url = new URL(value, window.location.origin);
        if (url.origin === window.location.origin) id = /^\/p\/([a-zA-Z0-9]{12})\/?$/.exec(url.pathname)?.[1];
      } catch { /* Report malformed links together. */ }
      if (!id) { setMessage("Paste a dataset link from this site."); return; }
    }
    const timer = setTimeout(async () => {
      try {
        const list = await api<Listing[]>("publications?q=" + encodeURIComponent(id ?? value));
        if (!current) return;
        const datasets = list.filter(item => item.kind === "dataset" && (!id || item.id === id));
        setResults(datasets);
        setMessage(datasets.length ? "" : "No matching datasets.");
      } catch (e) { if (current) setMessage((e as Error).message); }
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);
  const [, selected, version] = reference?.split(/[/@]/) ?? [];
  const latest = results.find(item => item.id === selected)?.version;
  return <>
    <input type="search" aria-label="Search published datasets" className="nd-search"
      placeholder="Search datasets or paste a link" value={query}
      onChange={e => { search(e.target.value); select(""); }} />
    <div className="nd-matches">
      {message && <span role="status">{message}</span>}
      {results.map(item => <button type="button" key={item.id} aria-pressed={item.id === selected}
        onClick={() => select("datasets/" + item.id + "@" + item.version)}>
        <span>{item.title} <small>· {item.id}</small></span> v{item.version}
      </button>)}
    </div>
    {selected && <select aria-label="Version policy" value={version}
      onChange={e => select("datasets/" + selected + "@" + e.target.value)}>
      {version !== "latest" && Number(version) !== latest && <option value={version}>Pinned · v{version}</option>}
      {latest && <option value={latest}>Pinned · v{latest}</option>}
      <option value="latest">Follow latest</option>
    </select>}
  </>;
}

function FilePicker({ reference, select }: { reference?: string; select: (ref: string) => void }) {
  const [page, setPage] = useState(1);
  const [files, setFiles] = useState<DatasetFile[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [error, report] = useState("");
  useEffect(() => {
    let current = true;
    setMore(false);
    api<{ items: DatasetFile[]; more: boolean }>("datasets?page=" + page).then(({ items, more }) => {
      if (!current) return;
      setFiles(prev => prev.concat(items.filter(item => !prev.some(file => file.id === item.id))));
      setMore(more);
    }, e => { if (current) report(e.message); });
    return () => { current = false; };
  }, [page]);
  async function upload(file: File) {
    report("");
    select("");
    setBusy(true);
    try {
      if (file.size > fileLimit) throw Error("Choose a file of 10 MiB or less.");
      const response = await fetch("/api/v1/datasets?name=" + encodeURIComponent(file.name), {
        method: "POST", body: file,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: { message: string } } | null;
        throw Error(data?.error?.message || "Upload failed.");
      }
      const item = await response.json() as DatasetFile;
      if (!active.current) return;
      setFiles(prev => [item, ...prev.filter(f => f.id !== item.id)]);
      select("files/" + item.id + "@1");
    } catch (e) { report((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <select aria-label="Private file" value={reference ?? ""} disabled={busy} onChange={e => select(e.target.value)}>
      <option value="">Choose from Files</option>
      {reference && !files.some(f => reference === "files/" + f.id + "@1") && <option value={reference}>{reference}</option>}
      {files.map(f => <option key={f.id} value={"files/" + f.id + "@1"}>{f.name} · {f.rows} rows · {f.id}</option>)}
    </select>
    {more && <button type="button" onClick={() => setPage(page + 1)}>Load more</button>}
    <label>Upload CSV or JSON to Files
      <input type="file" accept=".csv,.json" disabled={busy} onChange={e => {
        const file = e.target.files?.[0];
        if (file) void upload(file);
        e.target.value = "";
      }} />
    </label>
    {busy && <span role="status">Uploading…</span>}
    {error && <span role="alert">{error}</span>}
  </>;
}

function Configure({ block, reference, replace, close }: Props & { close: () => void }) {
  const [kind, setKind] = useState(block.domain ? "domain" : reference?.split("/")[0] ?? "datasets");
  const [value, select] = useState(reference ?? "");
  const [domain, setDomain] = useState(block.domain ?? "");
  const [year, version] = /^models\/president-(\d+)-county@(.+)$/.exec(value)?.slice(1) ?? [];
  return <form className="nd-bar" onSubmit={e => {
    e.preventDefault();
    const id = String(new FormData(e.currentTarget).get("alias")).trim();
    const next = { ...block, id, domain: kind === "domain" ? domain.trim().toLowerCase() : undefined };
    const ref = kind === "domain" ? undefined : value;
    if ((next.id === block.id && next.domain === block.domain && ref === reference) || replace(next, ref)) close();
  }}>
    <select aria-label="Input type" value={kind} onChange={e => {
      setKind(e.target.value);
      select(e.target.value === "models" ? electionReference(electionYears[0], "medsl-v20")
        : e.target.value === "frozen" ? reference! : "");
    }}>
      <option value="datasets">Published dataset</option>
      <option value="files">Private file</option>
      <option value="models">Election results</option>
      <option value="domain">Allowed domain</option>
      {reference?.startsWith("frozen/") && <option value="frozen">Frozen table</option>}
    </select>
    <input name="alias" aria-label="Input name" size={14} required defaultValue={block.id} />
    {kind === "datasets" && <PublishedPicker reference={value} select={select} />}
    {kind === "files" && <FilePicker reference={value} select={select} />}
    {kind === "models" && <>
      <select aria-label="Election year" value={year} onChange={e => select(electionReference(e.target.value, version))}>
        {electionYears.map(y => <option key={y} value={y}>{y} presidential results</option>)}
      </select>
      <select aria-label="Version policy" value={version} onChange={e => select(electionReference(year, e.target.value))}>
        <option value="medsl-v20">Pinned · MEDSL v20</option>
        <option value="latest">Follow latest</option>
      </select>
    </>}
    {kind === "domain" && <>
      <input aria-label="Domain" placeholder="api.census.gov" value={domain} required
        onChange={e => setDomain(e.target.value)} />
      <span className="muted">Records the source only. Network access stays disabled.</span>
    </>}
    <div className="nd-bar nd-apply">
      <button disabled={kind === "domain" ? !domain.trim() : !value}>Apply input</button>
      {(block.domain || reference) && <button type="button" onClick={close}>Cancel</button>}
    </div>
  </form>;
}

export function InputCell(props: Props) {
  const { block, reference } = props;
  const [editing, edit] = useState(false);
  const file = reference?.startsWith("files/");
  const published = /^datasets\/([A-Za-z0-9]{12})@(latest|\d+)$/.exec(reference ?? "");
  return <section className="nd-cell nd-binding nd-source" aria-label={"Input " + block.id}
    data-drag-label={"Input · " + block.id}>
    <div className="nd-eyebrow">
      <span className="nd-language">input</span>
      <span className="nd-identity">{block.id}</span>
    </div>
    {!editing && (reference || block.domain) && <div className="nd-rail">
      <button type="button" className="nd-change" onClick={() => edit(true)}>
        <Icon shape={Pencil} />Change
      </button>
    </div>}
    <div className="nd-reference">
      {block.domain ? <span>{block.domain} · Documentation only</span> :
        published ? <a href={"/p/" + published[1]} target="_blank" rel="noreferrer">
          {published[1]} · {published[2] === "latest" ? "Follow latest" : "Pinned v" + published[2]} ↗</a>
        : <span>{file && "Private file · "}{reference || "Choose an input"}</span>}
    </div>
    {(editing || (!reference && !block.domain)) && <Configure {...props} key={reference ?? block.domain}
      close={() => edit(false)} />}
  </section>;
}
