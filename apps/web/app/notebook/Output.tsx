import { useEffect, useMemo, useState } from "react";
import type { ExecutableBlock, NotebookFiles, Run } from "@models/protocol";
import type { ArrowTable } from "@models/data";
import type { CompileResult } from "@models/compile";
import { blockCode, computation, fileIds } from "./plan";
import { api } from "./client";
import LocalPreview from "../editor/LocalPreview";
import { PromoteArtifact, PromoteTable } from "./Promote";
import { duration, useClock } from "./RunStatus";

function Table({ id, name }: { id: string; name: string }) {
  const [data, setData] = useState<ArrowTable>();
  const [error, setError] = useState("");
  const path = "/api/v1/runs?" + new URLSearchParams({ id, output: name });
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      const response = await fetch(path, { signal: abort.signal });
      if (!response.ok) throw Error("Unable to load this table.");
      const { readArrowTable } = await import("@models/data");
      const sample = readArrowTable(new Uint8Array(await response.arrayBuffer()), 5);
      if (!abort.signal.aborted) setData(sample);
    }
    load().catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [path]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading table…</p>;
  return <>
    <div className="nb-table" tabIndex={0}><table>
      <thead><tr>{data.columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{data.rows.map((row, i) => <tr key={i}>{data.columns.map(c => <td key={c}>
        {typeof row[c] === "number" ? row[c].toLocaleString("en-US", { maximumFractionDigits: 4 })
          : String(row[c] ?? "—")}</td>)}</tr>)}</tbody>
    </table></div>
    <div className="nb-footer"><strong>{name}</strong> {data.total.toLocaleString("en-US")} rows
      <a href={path} download={name + ".arrow"}>Arrow ↓</a>
      <PromoteTable runId={id} name={name} /></div>
  </>;
}

function Preview({ frame, source, block, id, name }: {
  frame: string; source: NotebookFiles; block: ExecutableBlock; id?: string; name?: string;
}) {
  const [error, setError] = useState("");
  const [compiled, setCompiled] = useState<CompileResult>();
  const binding = useMemo(() => id && name ? { id, output: name } : undefined, [id, name]);
  const published = block.source.type === "published" ? block.source.reference : "";
  const code = published ? "" : blockCode(source, block);
  useEffect(() => {
    let active = true;
    async function load() {
      let result: CompileResult;
      if (published) {
        const match = /^([a-zA-Z0-9]{12})@([a-f0-9]{64})$/.exec(published);
        if (!match) throw Error("Use the public artifact ID followed by @ and its published revision hash.");
        result = await api<CompileResult>("artifacts/" + match[1] + "/preview/" + match[2]);
      } else {
        const { compile } = await import("@models/compile");
        result = await compile({ "model.tsx": code }, { entry: "model.tsx" });
      }
      if (!result.ok) throw Error(result.diagnostics[0].message);
      if (active) { setCompiled(result); setError(""); }
    }
    const timer = setTimeout(() => load().catch(e => { if (active) setError(e.message); }), 250);
    return () => { active = false; clearTimeout(timer); };
  }, [code, published]);
  return <>
    {error && <p role="alert">{error}</p>}
    {compiled && <div className="nb-frame">
      <LocalPreview src={frame} result={compiled} signedIn={false} runInput={binding} />
    </div>}
    {code && !error && <div className="nb-footer">
      <PromoteArtifact source={code} title={block.id} input={id && name ? { runId: id, name } : undefined} />
    </div>}
  </>;
}

// Compare only this block's transitive computation with its last successful snapshot.
// Changing prose, presentation order or an unrelated file doesn't invalidate a table.
function useFreshness(source: NotebookFiles, run: Run | undefined, target: string, missing: string[]) {
  const [base, setBase] = useState<NotebookFiles>();
  const notebook = run?.notebookId, version = run?.revision;
  useEffect(() => {
    let current = true;
    if (notebook && version) {
      api<NotebookFiles>("notebooks/" + notebook + "?revision=" + version)
        .then(value => { if (current) setBase(value); })
        .catch(() => { if (current) setBase(undefined); });
    }
    return () => { current = false; };
  }, [notebook, version]);
  return useMemo(() => {
    let now;
    try { now = computation(source, target); }
    catch (e) { return { label: "Blocked", error: (e as Error).message }; }
    const unavailable = fileIds(now.inputs).filter(id => missing.includes(id));
    if (unavailable.length) return { label: "Blocked", error: "Unavailable public file " + unavailable.join(", ") };
    if (!run) return { label: "Uncomputed" };
    try {
      const sameVersions = Object.entries(now.inputs).every(([alias, ref]) => run.inputs?.[alias] === ref);
      if (base && sameVersions && JSON.stringify(computation(base, target)) === JSON.stringify(now)) {
        return { label: "Current" };
      }
    } catch { /* A new block can reuse the name of an older output. */ }
    return { label: "Stale" };
  }, [source, run, target, base, missing]);
}

export function Output({ source, block, frame, runs, active, missing, statusOnly }: {
  missing: string[]; statusOnly?: boolean;
  source: NotebookFiles; block: ExecutableBlock; frame: string | null; runs: Run[]; active?: Run;
}) {
  const visual = block.language === "tsx" || block.language === "artifact";
  const names = visual ? Object.values(block.inputs)
    : block.outputs.length ? block.outputs.map(o => block.id + "." + o) : [block.id];
  const run = names.length ? runs.find(r => r.status === "completed" && names.every(n => r.outputs.includes(n))) : undefined;
  const status = useFreshness(source, run, block.id, missing);
  const progress = active?.status === "running" && active.progress?.phase === "step"
    && active.progress.step === block.id ? active.progress : undefined;
  const now = useClock(!!progress);
  const took = run?.progress?.steps?.[block.id];
  const showStatus = statusOnly || status.label === "Blocked" || status.label === "Stale";
  if (visual && names.length > 1) return <p role="alert">Bind one result table to this preview.</p>;
  return <>
    {progress ? <div className="nb-status" data-state="Running">
      Running · {duration(now - (progress.at ?? now))}
    </div> : showStatus && names.length > 0 && <div className="nb-status" data-state={status.label}>
      {status.label}{run && " · Revision " + run.revision}{took != null && " · ran in " + duration(took)}
      {status.error && " · " + status.error}
    </div>}
    {statusOnly ? null : visual ? frame && (!names.length || run)
      ? <Preview frame={frame} source={source} block={block} id={run?.id} name={names[0]} />
      : !frame && <p className="muted">Configure the sandbox to preview.</p>
      : run && names.map(name => <Table key={run.id + name} id={run.id} name={name} />)}
  </>;
}
