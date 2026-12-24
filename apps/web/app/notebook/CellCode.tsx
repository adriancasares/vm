import { useId, useRef, useState, type ReactNode } from "react";
import type { BlockAction } from "@models/notebook-editor";
import { ChartNoAxesCombined, Check, ChevronDown, ChevronRight, Copy, Ellipsis, Eye, EyeOff, FileCode, PanelRightOpen } from "lucide";
import { Icon } from "./Icon";
import CodeSurface from "./CodeSurface";

interface Source {
  name: string;
  language: string;
  code?: string;
  file?: string;
  published?: string;
}

interface Editor extends Source {
  readOnly?: false;
  run?: () => void;
  running: boolean;
  active: boolean;
  deactivate: () => void;
  change: (code: string) => void;
  openFile: (path: string) => void;
  inspect: (key: string) => void;
  actions: BlockAction[];
  renderOutput: (menu: HTMLElement, play: HTMLElement, open: (key: string) => void) => ReactNode;
  children: ReactNode;
}

interface Reader extends Source {
  readOnly: true;
  inspect?: (key: string) => void;
  openFile?: (path: string) => void;
  toolbar?: ReactNode;
  children?: ReactNode;
}

export default function CellCode(props: Editor | Reader) {
  const { code, file, published, name, language, children, inspect, openFile } = props;
  const editor = props.readOnly ? undefined : props;
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const [outputMenu, setOutputMenu] = useState<HTMLDivElement | null>(null);
  const [play, setPlay] = useState<HTMLSpanElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lang = language === "sql" ? "SQL" : language === "python" ? "Python" : language === "tsx" ? "TSX" : "Artifact";
  const [pinned, setPinned] = useState(false);
  const expanded = !!editor?.active || pinned;
  const long = !collapsed && code !== undefined && code.trimEnd().split("\n", 5).length > 4;
  const compute = language === "sql" || language === "python";
  const outputLabel = compute ? "Open results" : "Show artifact";
  const outputIcon = compute ? PanelRightOpen : ChartNoAxesCombined;
  const visibility = collapsed ? "Show code" : "Hide code";

  function close() { popover.current?.hidePopover(); }
  function open(key: string) { close(); inspect?.(key); }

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
          if (editor?.active) editor.deactivate();
          setPinned(!expanded);
        }}>
        {label}
      </button> : <div className="nd-eyebrow">{label}</div>}
      <div className="nd-rail">
        {props.readOnly ? props.toolbar : <span ref={setPlay} />}
        <button type="button" data-block-menu="" popoverTarget={id} aria-haspopup="dialog" aria-label={"Details for " + name}
          title="Block options"><Icon shape={Ellipsis} /></button>
      </div>
      <div className="nd-settings" id={id} ref={popover} popover="auto" role="dialog" aria-label={name + " options"}>
        <div className="nd-summary"><strong>{name}</strong><span>{lang}</span></div>
        {file && (openFile ? <button type="button" onClick={() => { close(); openFile(file); }}>
          <Icon shape={FileCode} />Open {file}
        </button> : <code>{file}</code>)}
        {published && <code>{published}</code>}
        {inspect && <button type="button" onClick={() => open(name)}>
          <Icon shape={outputIcon} />{outputLabel}
        </button>}
        {code !== undefined && <>
          <button type="button" aria-label={"Copy code for " + name} onClick={copy}>
            <Icon shape={copied ? Check : Copy} />{copied ? "Copied" : "Copy code"}
          </button>
          <button type="button" aria-label={visibility + " for " + name}
            onClick={() => { close(); setCollapsed(!collapsed); }}>
            <Icon shape={collapsed ? Eye : EyeOff} />{visibility}
          </button>
        </>}
        {editor && <div className="nd-output-menu" ref={setOutputMenu} />}
        {children}
        {editor && <div className="nd-block-actions">
          {editor.actions.map(([label, icon, action]) => <button key={label} type="button" title={label} aria-label={label}
            onClick={() => { close(); action(); }}><Icon shape={icon} /></button>)}
        </div>}
      </div>
      {(collapsed || published) && <span className="nd-placeholder">{published ? "Published artifact" : "Code hidden"}</span>}
      {code !== undefined && <div hidden={collapsed} className={long && !expanded ? "nd-fade" : undefined}>
        <CodeSurface label={name + " code"} code={code} language={language} change={editor?.change}
          run={editor?.run ?? (() => open(name))} running={editor?.running} />
      </div>}
    </div>
    {editor && <div className="nd-result">{outputMenu && play && editor.renderOutput(outputMenu, play, open)}</div>}
  </>;
}
