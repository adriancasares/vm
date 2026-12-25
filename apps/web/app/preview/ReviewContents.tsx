import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileCode, FileText, FileX2, Table2 } from "lucide";
import { bytes, type Reviewed } from "./inventory";
import { Icon } from "../notebook/Icon";
import { ResultRows } from "../notebook/ResultRows";

type Entry = Reviewed["entries"][number];

function FileRow({ entry, plan, status }: { entry: Entry; plan: Reviewed["plan"]; status: string }) {
  const { name, kind } = entry;
  const sample = kind === "tables" && plan.samples?.[name];
  const preview = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);
  const [open, setOpen] = useState(false);

  function show() {
    window.clearTimeout(timer.current);
    setOpen(true);
    preview.current!.showPopover();
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = preview.current!;
    const row = panel.parentElement!;
    function position() {
      const rect = row.getBoundingClientRect();
      const side = rect.right + 12;
      const width = panel.offsetWidth, height = panel.offsetHeight;
      const fits = side + width < window.innerWidth - 10;
      const left = fits ? side : (window.innerWidth - width) / 2;
      const top = fits ? rect.top - height / 2 : rect.top > height + 16 ? rect.top - height - 6 : rect.bottom + 6;
      panel.style.left = left + "px";
      panel.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + "px";
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(row.closest("dialog")!);
    function onScroll(event: Event) {
      if (panel.contains(event.target as Node)) return;
      if (row.contains(document.activeElement)) position();
      else panel.hidePopover();
    }
    window.addEventListener("resize", position);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return <div onPointerEnter={e => { if (e.pointerType === "mouse") show(); }}
    onPointerLeave={e => {
      if (e.pointerType === "mouse") timer.current = window.setTimeout(() => preview.current?.hidePopover(), 160);
    }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) preview.current?.hidePopover(); }}>
    <button type="button" onClick={show} onFocus={show} aria-expanded={open}>
      <Icon shape={kind === "tables" ? Table2 : name.endsWith(".md") ? FileText : FileCode} />
      <span>{name}</span><small>{bytes(entry.bytes)}</small><em data-status={status}>{status}</em>
    </button>
    <div className="pub-preview" ref={preview} popover="auto" onToggle={e => setOpen(e.newState === "open")}>
      {open && <>
        <div><strong>{name}</strong>{sample && <small>Showing {sample.rows.length} of {sample.total.toLocaleString()} rows</small>}</div>
        {kind === "files" ? <pre tabIndex={0}>{plan.source.files[name]}</pre>
          : sample ? <ResultRows name={name} full={false}
            data={{ ...sample, columns: sample.columns ?? Object.keys(sample.rows[0] ?? {}) }} />
          : <p>Preview unavailable. This page will include all rows.</p>}
      </>}
    </div>
  </div>;
}

export function ReviewContents({ value, unavailable }: { value: Reviewed; unavailable: boolean }) {
  const { entries, total, removed, plan } = value;
  const [tab, setTab] = useState(unavailable ? "All files" : "Changes");
  const all = tab === "All files";
  const changed = entries.filter(e => e.change !== "Unchanged");
  const count = changed.length + removed.length;
  const excluded = [...new Set(plan.excluded)].filter(name => !removed.includes(name));

  return <>
    <div className="pub-included">
      <div role="tablist" aria-label="Review files">
        {["Changes", "All files"].map(label =>
          <button key={label} type="button" role="tab" aria-selected={tab === label}
            aria-controls="pub-files" tabIndex={tab === label ? 0 : -1} disabled={label === "Changes" && unavailable}
            onClick={() => setTab(label)} onKeyDown={e => {
              if (unavailable || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
              e.preventDefault();
              const other = all ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
              if (other instanceof HTMLButtonElement) {
                other.focus();
                other.click();
              }
            }}>{label}</button>)}
      </div>
      <small>{entries.length} included · {bytes(total)}</small>
    </div>
    {unavailable && <p className="pub-hint">Comparison unavailable for this page.</p>}
    <div key={tab} id="pub-files" className="pub-files" role="tabpanel" aria-label={tab}>
      {!all && !count && <p>No file changes</p>}
      {changed.map(entry => <FileRow key={entry.kind + entry.name} entry={entry} plan={plan}
        status={unavailable ? "Included" : entry.change} />)}
      {removed.map((name, i) => <div key={i} className="pub-missing">
        <Icon shape={FileX2} /><span>{name}</span><em data-status="Deleted">Deleted</em>
      </div>)}
      {all && entries.filter(e => e.change === "Unchanged").map(entry =>
        <FileRow key={entry.kind + entry.name} entry={entry} plan={plan} status={entry.change} />)}
      {all && excluded.map(name => <div key={name} className="pub-missing">
        <Icon shape={FileX2} /><span>{name}</span><em>Excluded</em>
      </div>)}
    </div>
    {!!removed.length && <p className="pub-hint">Deleted items will be removed from this page only.</p>}
    {plan.warnings.map(message => <p key={message} className="pub-hint">{message}</p>)}
  </>;
}
