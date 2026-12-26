import { useContext, useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight, Database, FileText, Globe, Pencil } from "lucide";
import { Select, type SelectProps } from "@models/ui";
import type { InputBlock } from "@models/protocol";
import { fileLimit, type DatasetFile } from "../lib/datasets";
import { api } from "./client";
import { Icon } from "./Icon";
import { InputLookup } from "./Inputs";
import { datasetReference, hostedInput } from "./plan";
import type { Listing } from "./targets";

const types = {
  datasets: ["Published dataset", Database],
  files: ["Private file", FileText],
  local: ["Local file", FileText],
  domain: ["Allowed domain", Globe],
  frozen: ["Frozen table", Database],
} as const;

function Choice({ name, value, options, setValue, ...props }: Omit<SelectProps, "param"> & {
  name: string; value: string; options: string[]; setValue: (value: string) => void;
}) {
  return <Select className="nd-choice" {...props} param={{
    value, setValue, schema: { kind: "enum", name, default: value, options },
  }} />;
}

interface Props {
  block: InputBlock;
  reference?: string;
  replace: (next: InputBlock, reference?: string) => boolean;
}

function PublishedPicker({ reference, label, select }: {
  reference: string; label: string; select: (item: Listing) => void;
}) {
  const [query, search] = useState<string | null>(null);
  const [results, setResults] = useState<Listing[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setResults([]);
    if (query === null) return;
    let current = true;
    const value = query.trim();
    setMessage("Searching…");
    let id: string | undefined;
    if (/^(?:https?:|\/)/i.test(value)) {
      try {
        const url = new URL(value, window.location.origin);
        if (url.origin === window.location.origin) id = /^\/(?:p|m)\/(?:[^/]+-)?([a-zA-Z0-9]{12})\/?$/.exec(url.pathname)?.[1];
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
  const options = new Map(results.map(item => ["datasets/" + item.id + "@" + item.version, item]));
  return <Choice name="Search published datasets" value={reference} onSearch={search}
    emptyMessage={message} options={[...options.keys()]}
    setValue={value => { const item = options.get(value); if (item) select(item); }}
    format={value => options.get(value)?.title ?? (value ? label : "Search datasets or paste a link")}
    renderOption={(value, title) => {
      const version = value.split("@")[1];
      const item = options.get(value);
      return <>
        <span>{title}{item && <small> · {item.id}</small>}</span>
        {version && <small>{version === "latest" ? "Follow latest" : "Pinned v" + version}</small>}
      </>;
    }} />;
}

function FilePicker({ reference, label, select }: { reference: string; label: string; select: (ref: string) => void }) {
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
  const options = new Map(files.map(file => ["files/" + file.id + "@1", file]));
  return <>
    <Choice name="Private file" value={reference} disabled={busy} setValue={select}
      options={[...options.keys()]} format={value => {
        const file = options.get(value);
        return file ? file.name + " · " + file.rows + " rows" : value ? label : "Choose from Files";
      }} />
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

interface Selection { kind: string; value: string; dataset?: Listing }

function InputSummary({ source, label }: { source: Selection; label: string }) {
  const { kind, value } = source;
  const hosted = hostedInput(value);
  const [type, icon] = Object.hasOwn(types, kind) ? types[kind as keyof typeof types] : ["Input", Database];
  let text = label;
  let detail = "";
  if (!value) text = "Choose an input";
  else if (kind === "domain") {
    text = value;
    detail = "Documentation only";
  } else if (hosted?.kind === "datasets") {
    detail = hosted.version === "latest" ? "Follow latest" : "Pinned v" + hosted.version;
  } else if (kind === "raw") {
    text = value.slice(4);
    detail = "Read by votermodels run";
  } else if (kind === "local") text = value.slice(6);
  else if (!hosted) text = "Unknown source";
  return <div className="nd-input-summary">
    <Icon shape={icon} />
    <span>{value && <span className="muted">{type} · </span>}{text}
      {detail && <span className="muted"> · {detail}</span>}
    </span>
  </div>;
}

export function InputCell(props: Props) {
  const { block } = props;
  const reference = props.reference && datasetReference(props.reference);
  const { labels, status, local } = useContext(InputLookup);
  const [panel, setPanel] = useState<"closed" | "open" | "folded">("closed");
  const id = useId();
  const original = {
    kind: block.domain ? "domain" : reference?.split("/")[0] ?? "datasets",
    value: block.domain ?? reference ?? "",
  };
  const hosted = hostedInput(original.value);
  const lookup = hosted?.kind === "files" ? "files/" + hosted.id + "@1" : original.value;
  const label = status[lookup] === null ? "Unavailable"
    : hosted?.kind === "frozen" ? "Saved snapshot" : labels[lookup] ?? "Loading…";
  const configured = !!original.value;
  const expanded = !configured || panel === "open";
  const toggle = () => setPanel(expanded ? "folded" : "open");
  const heading = <>
    <span className="nd-language">input</span>
    <span className="nd-identity">{block.id}</span>
  </>;
  return <section className="nd-cell nd-binding nd-source" aria-label={"Input " + block.id}
    data-drag-label={"Input · " + block.id}>
    {configured ? <button type="button" className="nd-eyebrow" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      {heading}<Icon shape={expanded ? ChevronDown : ChevronRight} />
    </button> : <div className="nd-eyebrow">{heading}</div>}
    {configured && <div className="nd-rail">
      {hosted?.kind === "datasets" && <a href={"/m/" + hosted.id} target="_blank" rel="noreferrer"
        aria-label="Open dataset" title="Open dataset"><Icon shape={ArrowUpRight} /></a>}
      <button type="button" className="nd-change" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
        <Icon shape={Pencil} />Change
      </button>
    </div>}
    <InputSummary source={original} label={label} />
    <div id={id} hidden={!expanded}>
      {expanded && local?.(block.id)}
      {(!configured || panel !== "closed") && <InputEditor {...props} original={original} label={label}
        resolved={status[lookup]} close={() => setPanel("closed")} />}
    </div>
  </section>;
}

function InputEditor({ block, reference, replace, original, label, resolved, close }: Props & {
  original: Selection; label: string; resolved?: string | null; close: () => void;
}) {
  const { local } = useContext(InputLookup);
  const [draft, edit] = useState<Selection>(original);
  const originalKind = original.kind;
  const { kind, value, dataset } = draft;
  const hosted = hostedInput(value);
  const policy = hosted?.kind === "datasets" ? hosted.version : undefined;
  const pin = dataset?.version.toString() ?? resolved?.split("@")[1] ?? (policy !== "latest" ? policy : undefined);

  function change(next: string) { edit({ kind, value: next, dataset }); }
  return <form className="nd-reference" onSubmit={e => {
    e.preventDefault();
    const id = String(new FormData(e.currentTarget).get("alias")).trim();
    const next = { ...block, id, domain: kind === "domain" ? value.trim().toLowerCase() : undefined };
    const ref = kind === "domain" ? undefined : value;
    if ((id === block.id && next.domain === block.domain && ref === reference) || replace(next, ref)) close();
  }}>
    <Choice name="Input type" value={kind} options={Object.keys(types).filter(k =>
      k === originalKind || (k !== "frozen" && k !== "local" && (!local || k !== "files")))}
      format={k => types[k as keyof typeof types]?.[0] ?? "Unknown input"}
      renderOption={(k, title) => <><Icon shape={types[k as keyof typeof types]?.[1] ?? Database} />{title}</>}
      setValue={next => edit(next === originalKind ? original : { kind: next, value: "" })} />
    {kind === "datasets" && <PublishedPicker reference={value} label={dataset?.title ?? label}
      select={item => edit({ kind, value: "datasets/" + item.id + "@" + item.version, dataset: item })} />}
    {kind === "local" && <span>{value.slice(6)} · Change the path in your filesystem editor.</span>}
    {kind === "files" && !local && <FilePicker reference={value} label={label} select={change} />}
    {kind === "domain" && <input aria-label="Domain" placeholder="api.census.gov" required
      value={value} onChange={e => change(e.target.value)} />}
    <div className="nd-bar nd-apply">
      <input name="alias" aria-label="Input name" size={14} required defaultValue={block.id} />
      {policy && !local && <Choice name="Version policy"
        value={policy} options={pin ? [pin, "latest"] : ["latest"]} setValue={next => change(value.replace(/@[^@]+$/, "@" + next))}
        format={v => v === "latest" ? "Follow latest" : "Pinned · v" + v} />}
      {kind === "domain" && <span className="muted">Records the source only. Network access depends on the worker.</span>}
      <button type="submit" disabled={!value.trim()}>Apply input</button>
      {original.value && <button type="button" onClick={close}>Cancel</button>}
    </div>
  </form>;
}
