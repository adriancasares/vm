import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { ArrowTable, openArrowTable } from "@models/data";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, PanelRightOpen } from "lucide";
import { Icon } from "./Icon";
import { ResultFooter, type ResultStatusProps } from "./ResultFooter";
import { PromoteTable } from "./Promote";
import { duration, type RunActivity } from "./RunStatus";

type Reader = ReturnType<typeof openArrowTable>;
const count = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

const Rows = memo(function Rows({ data, name, full }: { data: ArrowTable; name: string; full: boolean }) {
  const fields = data.columns.map(key => ({
    key,
    fractional: !full && data.rows.some(row => typeof row[key] === "number" && !Number.isInteger(row[key])),
  }));
  return <div className="nb-table" tabIndex={0}>
    <table aria-label={name + " results"}>
      <thead><tr>{fields.map(({ key }) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
      <tbody>{data.rows.map((row, i) => <tr key={i}>{fields.map(({ key, fractional }) => {
        const value = row[key];
        const text = !full && typeof value === "number"
          ? (fractional ? decimal : count).format(value) : String(value ?? "—");
        const exact = String(value ?? "Missing value");
        return <td key={key}
          title={full || exact !== text ? exact : undefined}
          onMouseEnter={full || exact !== text ? undefined : event => {
            const cell = event.currentTarget;
            if (cell.scrollWidth > cell.clientWidth) cell.title = exact;
            else cell.removeAttribute("title");
          }}>
          {text}
        </td>;
      })}</tr>)}</tbody>
    </table>
    {!data.total && <p className="muted">No rows returned</p>}
  </div>;
});

export function ResultTable({ id, name, menu, took, multiple, inspect, status, activity }: {
  multiple: boolean; status?: ResultStatusProps; activity?: RunActivity;
  id: string; name: string; menu?: HTMLElement; took?: number; inspect?: (key: string) => void;
}) {
  const full = !menu;
  // Keep showing the previous run's table until the next one has loaded.
  const [shown, setShown] = useState<{ id: string; reader: Reader; took?: number }>();
  const reader = shown?.reader;
  const [error, setError] = useState("");
  const [start, setStart] = useState(0);
  const size = full ? 100 : 5;
  const url = (run: string) => "/api/v1/runs?" + new URLSearchParams({ id: run, output: name });
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      const response = await fetch(url(id), { signal: abort.signal });
      if (!response.ok) throw Error("Unable to load this table.");
      const { openArrowTable } = await import("@models/data");
      const result = openArrowTable(new Uint8Array(await response.arrayBuffer()));
      if (!abort.signal.aborted) { setShown({ id, reader: result, took }); setStart(0); setError(""); }
    }
    load().catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [id, name]);
  const data = useMemo(() => {
    try { return reader?.read(start, size); }
    catch (e) { return (e as Error).message; }
  }, [reader, start, size]);
  const pending = menu && activity?.onCancel && <ResultFooter name={name} status={{ state: "Running" }} activity={activity} />;
  if (error || typeof data === "string") return <><p role="alert">{error || String(data)}</p>{pending}</>;
  if (!shown || !data) return <><p className="muted nb-loading">Loading table…</p>{pending}</>;
  const last = Math.max(0, Math.ceil(data.total / size) - 1) * size;
  const range = data.total > size
    ? count.format(start + 1) + "–" + count.format(start + data.rows.length) + " of " : "";
  const label = range + count.format(data.total) + (data.total === 1 ? " row" : " rows");
  const tools = <>
    {multiple && inspect && <button type="button" onClick={() => inspect(name)}>
      <Icon shape={PanelRightOpen} />Open {name}
    </button>}
    <a href={url(shown.id)} download={name + ".arrow"}>{menu ? "Download Arrow" : "Arrow ↓"}</a>
    <PromoteTable key={shown.id} runId={shown.id} name={name} />
  </>;
  const rows = <Rows key={start} data={data} full={full} name={name} />;
  return <div className="nb-grid">
    {menu ? <>
      {rows}
      <ResultFooter name={name} status={shown.id === id && status ? status : { state: "Loading" }} activity={activity}
        rows={label} columns={data.columns.length}
        time={shown.took != null ? duration(shown.took) : undefined} open={() => inspect?.(name)} />
      {createPortal(<div>{tools}</div>, menu)}
    </> : <>
      {rows}
      <div className="nb-footer">
        <strong>{name}</strong>
        <span aria-live="polite">{label}</span>
        {last > 0 && <div className="nb-pages">
          <button title="First page" disabled={!start} onClick={() => setStart(0)}><Icon shape={ChevronFirst} /></button>
          <button title="Previous page" disabled={!start} onClick={() => setStart(start - size)}><Icon shape={ChevronLeft} /></button>
          <button title="Next page" disabled={start >= last} onClick={() => setStart(start + size)}><Icon shape={ChevronRight} /></button>
          <button title="Last page" disabled={start >= last} onClick={() => setStart(last)}><Icon shape={ChevronLast} /></button>
        </div>}
        {tools}
      </div>
    </>}
  </div>;
}
