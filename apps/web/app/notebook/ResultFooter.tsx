export function ResultFooter({ name, rows, columns, time, input, open }: {
  name: string; rows?: string; columns?: number; time?: string; input?: string; open: () => void;
}) {
  return <button type="button" className="nb-footer nd-table-footer"
    aria-label={"Open results for " + name + " in side panel"} onClick={open}>
    <span className="nd-table-name">{name}</span>
    <span className="nd-stats" aria-live="polite">
      {rows === undefined ? <>
        <span>Artifact</span>
        {input && <span>From {input}</span>}
      </> : <>
        <span>{rows}</span>
        <span>{columns} {columns === 1 ? "col" : "cols"}</span>
        {time && <span>{time}</span>}
      </>}
    </span>
    <span className="nd-open">Open results</span>
  </button>;
}
