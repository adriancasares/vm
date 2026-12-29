import { useContext, useEffect, useId, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight, Database, FileText, Globe, Pencil } from "lucide";
import { datasetRef } from "@models/notebook";
import { Select, type SelectProps } from "@models/ui";
import type { InputBlock } from "@models/protocol";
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

type DatasetChoice = Pick<Listing, "id" | "version" | "title"> & { ref: string };
type PublishedTables = Listing & { primary?: string; tables: string[] };

async function publishedChoices(value: string): Promise<DatasetChoice[]> {
  const pin = datasetRef(value);
  let id = pin?.id;
  let version = pin?.version;
  let page: string | undefined;
  if (/^(?:https?:|\/)/i.test(value)) {
    const url = new URL(value, window.location.origin);
    const match = /^\/(?:p|m)\/(?:([^/]+)-)?([a-zA-Z0-9]{12})\/?$/.exec(url.pathname);
    if (url.origin !== window.location.origin || !match) throw Error("Paste a publication link from this site.");
    [, page, id] = match;
    version = url.searchParams.get("version") ?? undefined;
  }
  if (!id) {
    const list = await api<Listing[]>("publications?q=" + encodeURIComponent(value));
    return list.filter(item => item.kind === "dataset" && item.visibility !== "private").map(item => ({
      ...item, ref: `datasets/${item.id}@${item.version}`,
    }));
  }

  // The catalog lists standalone datasets. A publication link can also expose
  // tables that exist only inside a shared notebook.
  const release = await api<PublishedTables>("publications/" + id + (version ? "?version=" + encodeURIComponent(version) : ""));
  if (release.visibility === "private") throw Error("Download private tables and use a local file input.");
  const base = `datasets/${release.id}@${release.version}`;
  const preferred = page && release.tables.includes(page) ? page : release.primary;
  const tables = release.tables.filter(name => !pin || name === (pin.table ?? release.primary));
  tables.sort((a, b) => Number(b === preferred) - Number(a === preferred));
  return tables.map(table => {
    const ref = pin ? value : table === release.primary ? base : base + "/" + table;
    const title = release.tables.length > 1 || !release.primary ? release.title + " · " + table : release.title;
    return { id: release.id, version: release.version, title, ref };
  });
}

function PublishedPicker({ reference, label, select }: {
  reference: string; label: string; select: (item: DatasetChoice) => void;
}) {
  const [query, search] = useState<string | null>(null);
  const [results, setResults] = useState<DatasetChoice[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setResults([]);
    if (query === null) return;
    let current = true;
    setMessage("Searching…");
    const timer = setTimeout(async () => {
      try {
        const datasets = await publishedChoices(query.trim());
        if (!current) return;
        setResults(datasets);
        setMessage(datasets.length ? "" : "No matching datasets.");
      } catch (e) { if (current) setMessage((e as Error).message); }
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);
  const options = new Map(results.map(item => [item.ref, item]));
  return <Choice name="Search published datasets" value={reference} onSearch={search}
    emptyMessage={message} options={[...options.keys()]}
    setValue={value => { const item = options.get(value); if (item) select(item); }}
    format={value => options.get(value)?.title ?? (value ? label : "Search datasets or paste a link")}
    renderOption={(value, title) => {
      const item = options.get(value);
      return <>
        <span>{title}{item && <small> · {item.id}</small>}</span>
        {item && <small>Pinned v{item.version}</small>}
      </>;
    }} />;
}

interface Selection { kind: string; value: string; dataset?: DatasetChoice }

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
  const { labels, local } = useContext(InputLookup);
  const [panel, setPanel] = useState<"closed" | "open" | "folded">("closed");
  const id = useId();
  const original = {
    kind: block.domain ? "domain" : reference?.split("/")[0] ?? "datasets",
    value: block.domain ?? reference ?? "",
  };
  const hosted = hostedInput(original.value);
  const label = hosted?.kind === "frozen" ? "Saved snapshot" : labels[original.value] ?? original.value;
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
      {hosted?.kind === "datasets" && <a target="_blank" rel="noreferrer"
        href={hosted.table ? `/m/${hosted.table}-${hosted.id}?view=dataset&version=${hosted.version}` : "/m/" + hosted.id}
        aria-label="Open dataset" title="Open dataset"><Icon shape={ArrowUpRight} /></a>}
      <button type="button" className="nd-change" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
        <Icon shape={Pencil} />Change
      </button>
    </div>}
    <InputSummary source={original} label={label} />
    <div id={id} hidden={!expanded}>
      {expanded && local(block.id)}
      {(!configured || panel !== "closed") && <InputEditor {...props} original={original} label={label} close={() => setPanel("closed")} />}
    </div>
  </section>;
}

function InputEditor({ block, reference, replace, original, label, close }: Props & {
  original: Selection; label: string; close: () => void;
}) {
  const [draft, edit] = useState<Selection>(original);
  const originalKind = original.kind;
  const { kind, value, dataset } = draft;
  return <form className="nd-reference" onSubmit={e => {
    e.preventDefault();
    const id = String(new FormData(e.currentTarget).get("alias")).trim();
    const next = { ...block, id, domain: kind === "domain" ? value.trim().toLowerCase() : undefined };
    const ref = kind === "domain" ? undefined : value;
    if ((id === block.id && next.domain === block.domain && ref === reference) || replace(next, ref)) close();
  }}>
    <Choice name="Input type" value={kind} options={Object.keys(types).filter(k =>
      k === originalKind || (k === "datasets" || k === "domain"))}
      format={k => types[k as keyof typeof types]?.[0] ?? "Unknown input"}
      renderOption={(k, title) => <><Icon shape={types[k as keyof typeof types]?.[1] ?? Database} />{title}</>}
      setValue={next => edit(next === originalKind ? original : { kind: next, value: "" })} />
    {kind === "datasets" && <PublishedPicker reference={value} label={dataset?.title ?? label}
      select={item => edit({ kind, value: item.ref, dataset: item })} />}
    {kind === "local" && <span>{value.slice(6)} · Change the path in your filesystem editor.</span>}
    {kind === "domain" && <input aria-label="Domain" placeholder="api.census.gov" required
      value={value} onChange={e => edit({ kind, value: e.target.value })} />}
    <div className="nd-bar nd-apply">
      <input name="alias" aria-label="Input name" size={14} required defaultValue={block.id} />
      {kind === "domain" && <span className="muted">Records the source only. It does not limit network access.</span>}
      <button type="submit" disabled={!value.trim()}>Apply input</button>
      {original.value && <button type="button" onClick={close}>Cancel</button>}
    </div>
  </form>;
}
