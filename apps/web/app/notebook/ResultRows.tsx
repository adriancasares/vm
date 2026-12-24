import { memo } from "react";
import type { LocalPreviewTable } from "@models/protocol";
import "./rows.css";

const count = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

export const ResultRows = memo(function ResultRows({ data, name, full }: {
  data: Required<LocalPreviewTable>; name: string; full: boolean;
}) {
  const fields = data.columns.map(key => ({
    key,
    fractional: !full && data.rows.some(row => typeof row[key] === "number" && !Number.isInteger(row[key])),
  }));
  return <div className="nb-table" tabIndex={0}>
    <table aria-label={name + " results"}>
      <thead><tr>{fields.map(({ key }) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
      <tbody>{data.rows.map((row, i) => <tr key={i}>{fields.map(({ key, fractional }) => {
        const value = row[key];
        const exact = value !== null && typeof value === "object" ? JSON.stringify(value) : String(value ?? "Missing value");
        const text = !full && typeof value === "number"
          ? (fractional ? decimal : count).format(value) : value == null ? "—" : exact;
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
