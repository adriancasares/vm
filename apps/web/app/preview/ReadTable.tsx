import { useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide";
import { Icon } from "../notebook/Icon";
import type { LocalPreviewTable } from "@models/protocol";
import { ReaderContext } from "../notebook/ReaderWorkspace";
import { ResultFooter, type ResultStatusProps } from "../notebook/ResultFooter";
import { ResultRows } from "../notebook/ResultRows";
import "./table.css";

const pageSize = 25;
const count = new Intl.NumberFormat("en-US");

function cell(value: unknown) {
  if (value == null) return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** A release or local result may contain fewer rows than its full Arrow file. */
export function ReadTable({ name, sample, primary, provenance, actions, children, status, inspect }: {
  inspect?: (name: string) => void; provenance?: ReactNode;
  name: string; sample?: LocalPreviewTable; primary: boolean; actions?: ReactNode; children?: ReactNode; status?: ResultStatusProps;
}) {
  const workspace = useContext(ReaderContext);
  const open = inspect ?? workspace?.viewer.inspect;
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const data = useMemo(() => sample && ({
    ...sample, columns: sample.columns ?? Object.keys(sample.rows[0] ?? {}),
  }), [sample?.rows, sample?.columns, sample?.total]);
  const columns = data?.columns ?? [];
  const filter = query.trim().toLowerCase();
  const rows = useMemo(() => filter ? data?.rows.filter(row => Object.values(row).some(value =>
    cell(value).toLowerCase().includes(filter))) : data?.rows, [data, filter]);
  const sampleLabel = sample && sample.total > sample.rows.length && " · Sample of " + count.format(sample.total) + " rows";
  const columnLabel = " · " + columns.length + (columns.length === 1 ? " column" : " columns");
  if (!primary) return <div className="read-table nb-grid">
    {children}
    {data && <ResultRows name={name} data={data} full={false} />}
    {open && sample ? <ResultFooter name={name} status={status ?? { state: "Current" }}
      rows={count.format(sample.rows.length) + (sample.rows.length === 1 ? " row" : " rows") + (sampleLabel || "")}
      columns={columns.length} open={() => open(name)} /> : <div className="nb-footer nd-table-footer">
      {actions && <span className="nd-table-name">{name}</span>}
      {sample && <span>{count.format(sample.rows.length)} {sample.rows.length === 1 ? "row" : "rows"}{sampleLabel}{columnLabel}</span>}
      {actions}
    </div>}
  </div>;
  const start = rows && rows.length > offset ? offset : 0;
  const end = Math.min(start + pageSize, rows?.length ?? 0);
  return <div className="release-table read-table" id="published-table">
    <header className="table-heading">
      <h3>{name}</h3>
      {provenance && <div className="table-provenance">{provenance}</div>}
    </header>
    <div className="table-toolbar">
      <div className="table-search">
        <Icon shape={Search} />
        <input ref={search} type="search" aria-label="Search rows" placeholder="Search all columns" disabled={!sample}
          value={query} onChange={e => { setQuery(e.target.value); setOffset(0); }} />
        {query && <button type="button" aria-label="Clear search" onClick={() => {
          setQuery(""); setOffset(0);
          search.current?.focus();
        }}><Icon shape={X} /></button>}
      </div>
      {actions}
    </div>
    {children}
    {sample && rows && <>
      <div className="table-scroll" tabIndex={0}>
        <table aria-label={name + " results"}>
          <thead><tr>{columns.map(key => <th scope="col" key={key}>{key}</th>)}</tr></thead>
          <tbody>{rows.slice(start, end).map((row, i) => <tr key={i}>
            {columns.map(key => <td key={key} title={cell(row[key])}>{cell(row[key])}</td>)}
          </tr>)}</tbody>
        </table>
        {filter && !rows.length && <p className="no-rows">No rows match your search.</p>}
      </div>
      <div className="row counts">
        <span aria-live="polite">
          {rows.length > pageSize && count.format(start + 1) + "–" + count.format(end) + " of "}
          {count.format(rows.length)} {filter ? rows.length === 1 ? "match" : "matches" : rows.length === 1 ? "row" : "rows"}
          {sampleLabel}{columnLabel}
        </span>
        {rows.length > pageSize && <div className="pagination">
          <button disabled={!start} onClick={() => setOffset(start - pageSize)}>Previous</button>
          <button disabled={end >= rows.length} onClick={() => setOffset(end)}>Next</button>
        </div>}
      </div>
    </>}
  </div>;
}
