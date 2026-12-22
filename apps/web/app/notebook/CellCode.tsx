import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, Copy, Ellipsis, PanelRightOpen, Play } from "lucide";
import { Icon } from "./Icon";
import CodeSurface from "./CodeSurface";

interface Props {
  name: string;
  language: string;
  code?: string;
  file?: string;
  published?: string;
  inputs: string[];
  run?: () => void;
  running: boolean;
  busy: boolean;
  change: (code: string) => void;
  openFile: (path: string) => void;
  openOutput: () => void;
  children: ReactNode;
}

export default function CellCode({ code, file, published, change, name, inputs, language, run, running, busy,
  openFile, openOutput, children }: Props) {
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lang = language === "sql" ? "SQL" : language === "python" ? "Python" : "Artifact";
  const preview = file && code ? code.split("\n", 4).join("\n").trimEnd() : code;
  const truncated = file && code && preview !== code.trimEnd();

  async function copy() {
    if (code === undefined) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch { window.prompt("Copy code", code); }
  }

  return <div className="nd-source" data-drag-label={lang + " · " + (file || name)}
    onKeyDown={e => {
      if (e.key === "Escape" && open) { setOpen(false); details.current?.focus(); }
    }}>
    <div className="nd-meta">
      {file ? <button type="button" className="nd-filename" onClick={() => openFile(file)}
        title={truncated ? "Preview · Open full file" : "Edit " + file} aria-label={"Open " + file}><span>{file}</span><Icon shape={ArrowUpRight} />{truncated && <small>Preview</small>}</button>
        : <span className="nd-name">{name}</span>}
      <div className="nd-rail">
        <span className="nd-deps" title={inputs.join(", ")}>{inputs.join(", ")}</span>
        <span>{lang}</span>
        {run && <button type="button" disabled={running} aria-label={busy ? name + " is running" : "Run " + name}
          title="Run (⌘/Ctrl + Enter)" onClick={run}>
          {busy ? <span className="nb-spin" aria-hidden="true" /> : <Icon shape={Play} />}
        </button>}
        <button type="button" aria-label={"Open " + name + " in side panel"} title="Open in side panel"
          onClick={openOutput}><Icon shape={PanelRightOpen} /></button>
        <button type="button" ref={details} aria-label={"Details for " + name}
          title="Block details and inputs" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon shape={Ellipsis} />
        </button>
      </div>
    </div>
    {open && <div className="nd-settings">
      <div className="nd-bar">
        <strong>{lang} · {name}</strong>
        {code !== undefined && <>
          <button type="button" aria-label={(collapsed ? "Show" : "Hide") + " code for " + name}
            onClick={() => { setCollapsed(!collapsed); setOpen(false); details.current?.focus(); }}>
            {collapsed ? "Show code" : "Hide code"}
          </button>
          <button type="button" aria-label={"Copy code for " + name} title="Copy code" onClick={copy}>
            <Icon shape={copied ? Check : Copy} />
          </button>
        </>}
      </div>
      {children}
    </div>}
    {published && <button type="button" className="nd-reference" onClick={openOutput}>
      Published artifact · {published.split("@")[0]} <Icon shape={PanelRightOpen} />
    </button>}
    {collapsed && <button className="nd-fold" type="button" aria-label={"Show code for " + name}
      onClick={() => setCollapsed(false)}><Icon shape={ChevronRight} />Show code</button>}
    {preview !== undefined && <div hidden={collapsed} className={file ? "nd-snippet" : undefined}>
      <CodeSurface label={name + " code"} code={preview} language={language} change={file ? undefined : change}
        run={run} running={running} />
    </div>}
  </div>;
}
