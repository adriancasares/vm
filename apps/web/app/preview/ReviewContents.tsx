import { useState } from "react";
import { FileCode, Table2, FileText } from "lucide";
import { bytes, type Reviewed } from "./inventory";
import { Icon } from "../notebook/Icon";
import { ResultRows } from "../notebook/ResultRows";

export function ReviewContents({ value, updating, comparable }: { value: Reviewed; updating: boolean; comparable: boolean }) {
  const { entries, total, removed, plan } = value;
  const [index, setIndex] = useState(0);
  const active = entries[index] ?? entries[0];
  const sample = active.kind === "tables" && plan.samples?.[active.name];
  const unchanged = comparable && !removed.length && entries.every(e => !e.change);
  return <>
    <div className="pub-included">
      <h3>Included <span>{entries.length} · {bytes(total)}</span></h3>
      {unchanged && <small>Files and data unchanged</small>}
      {updating && !comparable && <small>Comparison unavailable</small>}
    </div>
    <div className="pub-inventory">
      <div className="pub-files" aria-label="Included files and tables" role="group">
        {entries.map(({ name, bytes: size, kind, change }, i) => (
          <button key={kind + name} type="button" aria-current={i === index || undefined}
            onPointerEnter={e => { if (e.pointerType === "mouse") setIndex(i); }}
            onFocus={() => setIndex(i)} onClick={() => setIndex(i)}>
            <Icon shape={kind === "tables" ? Table2 : name.endsWith(".md") ? FileText : FileCode} />
            <span>{name}</span>{change && <em>{change}</em>}<small>{bytes(size)}</small>
          </button>
        ))}
      </div>
      <div className="pub-preview" key={active.kind + active.name}>
        <div><strong>{active.name}</strong>{sample && <small>Showing {sample.rows.length} of {sample.total.toLocaleString()} rows</small>}</div>
        {active.kind === "files" ? <pre tabIndex={0}>{plan.source.files[active.name]}</pre>
          : sample ? <ResultRows name={active.name} full={false}
            data={{ ...sample, columns: sample.columns ?? Object.keys(sample.rows[0] ?? {}) }} />
          : <p>Preview unavailable. This page will include all rows.</p>}
      </div>
    </div>
    {!!removed.length && <p className="pub-hint"><b>Removed</b> {removed.join(", ")}</p>}
    {!!plan.excluded.length && <p className="pub-hint"><b>Excluded</b> {plan.excluded.join(", ")}</p>}
    {plan.warnings.map(message => <p key={message} className="pub-hint">{message}</p>)}
  </>;
}
