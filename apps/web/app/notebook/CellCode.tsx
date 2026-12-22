import { useId, useRef, useState, type ReactNode } from "react";
import type { BlockAction } from "@models/notebook-editor";
import { ChartNoAxesCombined, Check, ChevronDown, ChevronRight, Copy, Ellipsis, Eye, EyeOff, FileCode, PanelRightOpen, Play } from "lucide";
import { Icon } from "./Icon";
import CodeSurface from "./CodeSurface";

interface Props {
  name: string;
  language: string;
  code?: string;
  file?: string;
  published?: string;
  run?: () => void;
  running: boolean;
  busy: boolean;
  active: boolean;
  deactivate: () => void;
  change: (code: string) => void;
  openFile: (path: string) => void;
  inspect: (key: string) => void;
  actions: BlockAction[];
  renderOutput: (menu: HTMLElement, status: HTMLElement, open: (key: string) => void) => ReactNode;
  children: ReactNode;
}

export default function CellCode({ code, file, published, change, name, language, run, running, busy,
  active, deactivate, openFile, inspect, actions, renderOutput, children }: Props) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const [outputMenu, setOutputMenu] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<HTMLSpanElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lang = language === "sql" ? "SQL" : language === "python" ? "Python" : language === "tsx" ? "TSX" : "Artifact";
  const [pinned, setPinned] = useState(false);
  const expanded = active || pinned;
  const long = !collapsed && code !== undefined && code.trimEnd().split("\n", 5).length > 4;
  const outputLabel = run ? "Open results" : "Show artifact";
  const outputIcon = run ? PanelRightOpen : ChartNoAxesCombined;
  const visibility = collapsed ? "Show code" : "Hide code";

  function close() { popover.current?.hidePopover(); }
  function open(key: string) { close(); inspect(key); }

  async function copy() {
    if (code === undefined) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch { window.prompt("Copy code", code); }
  }

  const label = <>
    <span className="nd-language">{language}</span>
    <span className="nd-identity">{name}</span>
    {long && <Icon shape={expanded ? ChevronDown : ChevronRight} />}
  </>;
  return <>
    <div className="nd-source" data-drag-label={lang + " · " + name}>
      {long ? <button type="button" className="nd-eyebrow" aria-expanded={expanded}
        aria-label={(expanded ? "Collapse" : "Expand") + " code for " + name}
        title={expanded ? "Collapse code" : "Expand and keep open"}
        onClick={() => {
          if (active) deactivate();
          setPinned(!expanded);
        }}>
        {label}
      </button> : <div className="nd-eyebrow">{label}</div>}
      <span className="nd-state" ref={setStatus} />
      <div className="nd-rail">
        {run && <button type="button" className="nd-rerun" disabled={running} aria-label={busy ? name + " is running" : "Run " + name}
          title="Run (⌘/Ctrl + Enter)" onClick={run}>
          {busy ? <span className="nb-spin" aria-hidden="true" /> : <Icon shape={Play} />}
        </button>}
        <button type="button" data-block-menu="" popoverTarget={id} aria-haspopup="dialog" aria-label={"Details for " + name}
          title="Block options"><Icon shape={Ellipsis} /></button>
      </div>
      <div className="nd-settings" id={id} ref={popover} popover="auto" role="dialog" aria-label={name + " options"}>
        <div className="nd-summary"><strong>{name}</strong><span>{lang}</span></div>
        {file && <button type="button" onClick={() => { close(); openFile(file); }}>
          <Icon shape={FileCode} />Open {file}
        </button>}
        {published && <code>{published}</code>}
        <button type="button" onClick={() => open(name)}>
          <Icon shape={outputIcon} />{outputLabel}
        </button>
        {code !== undefined && <>
          <button type="button" aria-label={"Copy code for " + name} onClick={copy}>
            <Icon shape={copied ? Check : Copy} />{copied ? "Copied" : "Copy code"}
          </button>
          <button type="button" aria-label={visibility + " for " + name}
            onClick={() => { close(); setCollapsed(!collapsed); }}>
            <Icon shape={collapsed ? Eye : EyeOff} />{visibility}
          </button>
        </>}
        <div className="nd-output-menu" ref={setOutputMenu} />
        {children}
        <div className="nd-block-actions">
          {actions.map(([label, icon, action]) => <button key={label} type="button" title={label} aria-label={label}
            onClick={() => { close(); action(); }}><Icon shape={icon} /></button>)}
        </div>
      </div>
      {(collapsed || published) && <span className="nd-placeholder">{published ? "Published artifact" : "Code hidden"}</span>}
      {code !== undefined && <div hidden={collapsed} className={long && !expanded ? "nd-fade" : undefined}>
        <CodeSurface label={name + " code"} code={code} language={language} change={change}
          run={run ?? (() => open(name))} running={running} />
      </div>}
    </div>
    <div className="nd-result">{outputMenu && status && renderOutput(outputMenu, status, open)}</div>
  </>;
}
