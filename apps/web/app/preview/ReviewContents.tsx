import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileCode, FileText, FileX2, Info, Table2 } from "lucide";
import { bytes, type Reviewed } from "./inventory";
import { Icon } from "../notebook/Icon";
import { ResultRows } from "../notebook/ResultRows";

type Entry = Reviewed["entries"][number];

function HoverPreview({ trigger, label, children }: { trigger: ReactNode; label?: string; children: ReactNode }) {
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
      if (e.pointerType !== "mouse") return;
      window.clearTimeout(timer.current);
      // Leave time to cross the gap between the row and its preview.
      timer.current = window.setTimeout(() => preview.current?.hidePopover(), 150);
    }}
    onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) {
        window.clearTimeout(timer.current);
        preview.current?.hidePopover();
      }
    }}>
    <button type="button" onClick={show} onFocus={show} aria-expanded={open} aria-label={label}>
      {trigger}
    </button>
    <div className="pub-preview" ref={preview} popover="auto" onToggle={e => setOpen(e.newState === "open")}>
      {open && children}
    </div>
  </div>;
}

function FileRow({ entry, plan, status }: { entry: Entry; plan: Reviewed["plan"]; status: string }) {
  const { name, kind } = entry;
  const sample = kind === "tables" && plan.samples?.[name];
  return <HoverPreview trigger={<>
    <Icon shape={kind === "tables" ? Table2 : name.endsWith(".md") ? FileText : FileCode} />
    <span>{name}</span><small>{bytes(entry.bytes)}</small><em data-status={status}>{status}</em>
  </>}>
    <div><strong>{name}</strong>{sample && <small>Showing {sample.rows.length} of {sample.total.toLocaleString()} rows</small>}</div>
    {kind === "files" ? <pre tabIndex={0}>{plan.source.files[name]}</pre>
      : sample ? <ResultRows name={name} full={false}
        data={{ ...sample, columns: sample.columns ?? Object.keys(sample.rows[0] ?? {}) }} />
      : <p>Preview unavailable. This page will include all rows.</p>}
  </HoverPreview>;
}

function FileList({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setMore(!entry.isIntersecting), { root: list.current });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);

  return <div className="pub-file-box">
    <div className="pub-files" role="group" aria-label="Files and tables" ref={list}>
      {children}
      <div ref={end} />
    </div>
    {more && <span className="pub-more" aria-hidden="true"><Icon shape={ChevronDown} /></span>}
  </div>;
}

export function ReviewContents({ value, unavailable, children }: {
  value?: Reviewed; unavailable: boolean; children: ReactNode;
}) {
  if (!value) return children;
  const { entries, total, removed, plan } = value;
  const changed = entries.filter(e => e.change !== "Unchanged");
  const count = changed.length + removed.length;
  const excluded = [...new Set(plan.excluded)].filter(name => !removed.includes(name));

  const size = bytes(total);
  const summary = unavailable ? "You’ll publish a " + size + " page. File comparison unavailable."
    : !count ? "You’ll publish a " + size + " page with no file changes."
    : "You’ll make " + count + (count === 1 ? " file change" : " file changes") + " and publish a " + size + " page.";

  return <>
    <div className="pub-included">
      <p>{summary}</p>
      {!!plan.warnings.length && <HoverPreview label="Sharing details" trigger={<Icon shape={Info} />}>
        {plan.warnings.map(message => <p key={message}>{message}</p>)}
      </HoverPreview>}
    </div>
    {children}
    <FileList>
      {changed.map(entry => <FileRow key={entry.kind + entry.name} entry={entry} plan={plan}
        status={unavailable ? "Included" : entry.change} />)}
      {removed.map((name, i) => <div key={i} className="pub-missing">
        <Icon shape={FileX2} /><span>{name}</span><em data-status="Deleted">Deleted from this page</em>
      </div>)}
      {entries.filter(e => e.change === "Unchanged").map(entry =>
        <FileRow key={entry.kind + entry.name} entry={entry} plan={plan} status={entry.change} />)}
      {excluded.map(name => <div key={name} className="pub-missing">
        <Icon shape={FileX2} /><span>{name}</span><em>Excluded</em>
      </div>)}
    </FileList>
  </>;
}
