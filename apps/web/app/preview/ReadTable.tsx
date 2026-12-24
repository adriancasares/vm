import { useState, type ReactNode } from "react";
import type { LocalPreviewTable } from "@models/protocol";
import "./table.css";

const pageSize = 25;
const count = new Intl.NumberFormat("en-US");

function cell(value: unknown) {
  if (value == null) return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** A release or local result may contain fewer rows than its full Arrow file. */
export function ReadTable({ name, sample, primary, actions, children }: {
  name: string; sample?: LocalPreviewTable; primary: boolean; actions?: ReactNode; children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const columns = sample?.columns ?? Object.keys(sample?.rows[0] ?? {});
  const filter = query.toLowerCase();
  const rows = sample && (filter ? sample.rows.filter(row => Object.values(row).some(value =>
    cell(value).toLowerCase().includes(filter))) : sample.rows);
  const start = rows && rows.length > offset ? offset : 0;
  const end = Math.min(start + pageSize, rows?.length ?? 0);
  return <div className="release-table read-table" id={primary ? "published-table" : undefined}>
    {(actions || primary) && <div className="row"><strong>{name}</strong>
      {primary && sample && <input type="search" aria-label="Search rows" placeholder="Search rows"
        value={query} onChange={e => { setQuery(e.target.value); setOffset(0); }} />}
      {actions}
    </div>}
    {children}
    {sample && rows && <>
      <div className="table-scroll" tabIndex={0}>
        <table aria-label={name + " results"}>
          <thead><tr>{columns.map(key => <th scope="col" key={key}>{key}</th>)}</tr></thead>
          <tbody>{rows.slice(start, end).map((row, i) => <tr key={i}>
            {columns.map(key => <td key={key} title={cell(row[key])}>{cell(row[key])}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="row counts">
        <span aria-live="polite">
          {rows.length > pageSize && count.format(start + 1) + "–" + count.format(end) + " of "}
          {count.format(rows.length)} {query ? "matches" : rows.length === 1 ? "row" : "rows"}
          {sample.total > sample.rows.length && " · Sample of " + count.format(sample.total) + " rows"}
          {" · "}{columns.length} {columns.length === 1 ? "column" : "columns"}
        </span>
        {rows.length > pageSize && <div className="pagination">
          <button disabled={!start} onClick={() => setOffset(start - pageSize)}>Previous</button>
          <button disabled={end >= rows.length} onClick={() => setOffset(end)}>Next</button>
        </div>}
      </div>
    </>}
  </div>;
}
