import type { ModelsHost, ParamSchema, ParamValue } from "@models/protocol";
import { ParamHostContext } from "@models/ui";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Controls } from "../editor/Controls";
import { playground, type Status } from "../editor/preview";
import type { examples } from "./catalog";

const SourcePane = lazy(() => import("./SourcePane"));
type Parameters = { params: ParamSchema[]; values: Record<string, ParamValue> };

// The checked-in example and its settings popover share one local parameter store.
function localHost(render: (state: Parameters) => void) {
  const declarations = new Set<ParamSchema>();
  const listeners = new Set<() => void>();
  let values: Parameters["values"] = {};
  const refresh = () => render({ params: [...declarations], values });
  const host: Pick<ModelsHost, "register" | "get" | "set" | "subscribe"> = {
    register(schema) {
      declarations.add(schema);
      refresh();
      return () => { declarations.delete(schema); refresh(); };
    },
    get: name => values[name],
    set(name, value) {
      values = { ...values, [name]: value };
      listeners.forEach(notify => notify());
      refresh();
    },
    subscribe(_, notify) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
  };
  return { ...host, snapshot: () => values };
}

export function ExampleCard({ example, hidden, active, pane, frameSrc, onEdit }: {
  example: typeof examples[number];
  hidden: boolean;
  active: boolean;
  pane: HTMLElement | null;
  frameSrc: string | null;
  onEdit: () => void;
}) {
  const { name, Preview, description, group, source } = example;
  const settings = "settings-" + name;
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const [local, setLocal] = useState<Parameters>({ params: [], values: {} });
  const [host] = useState(() => localHost(setLocal));
  const [sandbox, setSandbox] = useState<Parameters>();
  const [status, setStatus] = useState<Status>("Live");
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState(source);

  useEffect(() => () => player.current?.destroy(), []);

  // Keep the original visible until the first successful sandbox render.
  const edit = useCallback((text: string) => {
    if (!frameSrc) return;
    setDraft(text);
    if (text === source) {
      player.current?.destroy();
      player.current = null;
      setSandbox(undefined);
      setStatus("Live");
      setError(undefined);
      return;
    }
    player.current ??= playground(stage.current!, (next, message) => {
      setStatus(next);
      setError(message);
    }, (params, values) => setSandbox({ params, values }), frameSrc, name + ".tsx", host.snapshot());
    player.current.edit(text, true);
  }, [frameSrc, name, source, host]);

  return <article className="component-card" hidden={hidden} data-active={active} aria-label={name}>
    <div className="component-sample">
      <div hidden={!!sandbox}>
        <ParamHostContext.Provider value={host}><Preview /></ParamHostContext.Provider>
      </div>
      <div className="component-stage" ref={stage} />
    </div>
    <div className="component-caption">
      <h2>{name}</h2>
      <span>{group}</span>
      <button className="component-adjust" popoverTarget={settings} aria-haspopup="dialog"
        aria-label={"Adjust " + name} title="Parameters and code">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M2 5h3m4 0h9M2 15h9m4 0h3" />
          <circle cx="7" cy="5" r="2" /><circle cx="13" cy="15" r="2" />
        </svg>
      </button>
      <p className="muted">{description}</p>
    </div>
    <div className="component-settings" id={settings} popover="auto" role="dialog" aria-label={name + " settings"}>
      <div className="row">
        <strong>{name}</strong>
        <button popoverTarget={settings} popoverTargetAction="hide" aria-label="Close settings">×</button>
      </div>
      <Controls {...(sandbox ?? local)} onChange={(key, value) => {
        if (sandbox) player.current?.set(key, value);
        else host.set(key, value);
      }} />
      {frameSrc && <button popoverTarget={settings} popoverTargetAction="hide" onClick={onEdit}>
        <b aria-hidden="true">&lt;/&gt;</b> {active ? "Close code" : "Edit code"}
      </button>}
    </div>
    {active && pane && createPortal(
      <Suspense fallback={<p>Loading editor…</p>}>
        <SourcePane draft={draft} original={source} status={status} error={error} onChange={edit} />
      </Suspense>, pane)}
  </article>;
}
