import { ChevronRight, FileCode, Table2, FileText } from "lucide";
import { bytes, type Reviewed } from "./inventory";
import { Icon } from "../notebook/Icon";
import { ReadTable } from "./ReadTable";

export function ReviewContents({ value, version, comparable }: { value: Reviewed; version?: number; comparable: boolean }) {
  const { entries, total, removed, plan } = value;
  const changes = entries.filter(e => e.change).length + removed.length;
  return <>
    <div className="pub-included"><h3>Included <span>{entries.length}</span></h3><strong>{bytes(total)}</strong></div>
    {version && <p className="pub-hint">{!comparable ? "No comparison available for this earlier release."
      : (changes ? changes + (changes === 1 ? " content change" : " content changes") : "No file or table changes") + " since v" + version}</p>}
    <div className="pub-inventory">
      {entries.map(({ name, bytes: size, kind, change }) => {
        const table = kind === "tables";
        const sample = table && plan.samples?.[name];
        return <details key={kind + name}>
          <summary>
            <Icon shape={ChevronRight} /><Icon shape={table ? Table2 : name.endsWith(".md") ? FileText : FileCode} />
            <span>{name}{table && <small> · Arrow{sample && " · " + sample.total.toLocaleString() + " rows"}</small>}</span>
            {change && <em>{change}</em>}<small>{bytes(size)}</small>
          </summary>
          {!table ? <pre tabIndex={0}>{plan.source.files[name]}</pre>
            : sample ? <ReadTable name={name} primary={false} sample={sample} />
            : <p>Preview unavailable. All rows of this table will be included.</p>}
        </details>;
      })}
    </div>
    {!!removed.length && <details className="pub-list"><summary>Removed since v{version} ({removed.length})</summary>
      <ul>{removed.map((name, i) => <li key={i}>{name}</li>)}</ul></details>}
    {!!plan.excluded.length && <details className="pub-list"><summary>Excluded ({plan.excluded.length})</summary>
      <ul>{plan.excluded.map((name, i) => <li key={i}>{name}</li>)}</ul></details>}
    {plan.warnings.map(message => <p key={message} className="pub-hint">{message}</p>)}
  </>;
}
