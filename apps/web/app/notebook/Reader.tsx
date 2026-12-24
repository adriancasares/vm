import { lazy, Suspense, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Database, Globe } from "lucide";
import { ReaderContext } from "./ReaderWorkspace";
import { PlayButton } from "./PlayButton";
import { ResultFooter } from "./ResultFooter";
import { Icon } from "./Icon";
import { hostedInput } from "./plan";
import "./rich.css";
import "./reader.css";

const CellCode = lazy(() => import("./CellCode"));

export function Reader({ children }: { children: ReactNode }) {
  return <div className="nd notebook-reader">
    <div className="notebook-editor"><div className="tiptap">{children}</div></div>
  </div>;
}

export function ReadCode({ name, language, code, file, published, toolbar, options, children }: {
  name: string; language: string; code?: string; file?: string; published?: string;
  toolbar?: ReactNode; options?: ReactNode; children?: ReactNode;
}) {
  const workspace = useContext(ReaderContext);
  const viewer = workspace?.viewer;
  const step = workspace?.steps.find(step => step.id === name);
  const current = viewer?.right.active;
  const selected = current?.kind === "result" ? current.value.split(".")[0] === name
    : current?.kind === "file" && (current.sourceBlock ? current.sourceBlock === name : current.value === file);
  const shown = viewer && [...viewer.left.tabs, ...viewer.right.tabs].some(tab => tab.kind === "result" && tab.value === name);
  // CodeMirror needs the browser. Keep results (especially live frames) mounted
  // independently of the editor chunk and the source's fold state.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const fallback = <div className="nd-source">
    <div className="nd-eyebrow">{language} {name}</div>
    {code !== undefined && <pre className="nd-fade">{code}</pre>}
  </div>;
  return <section id={"block-" + name} className="cell nd-cell" aria-label={name} aria-current={selected || undefined}>
    <Suspense fallback={fallback}>
      {mounted ? <CellCode readOnly name={name} language={language} code={code} file={file}
        published={published} inspect={step && viewer?.inspect}
        openFile={viewer && file && Object.hasOwn(workspace.source.files, file) ? path => viewer.openFile(path, name) : undefined}
        toolbar={<>
          {step?.preview && viewer && <PlayButton action="Show" name={name} onClick={() => viewer.inspect(name)} />}
          {toolbar}
        </>}>{options}</CellCode> : fallback}
    </Suspense>
    <div className="nd-result">
      {children}
      {step?.preview && workspace && <ResultFooter name={name} input={step.inputs[0]}
        status={{ state: shown ? workspace.states[name] ?? "Loading" : "Not shown" }}
        open={() => workspace.viewer.inspect(name)} />}
    </div>
  </section>;
}

export function ReadInput({ name, reference, domain, toolbar, initialOpen, status, children }: {
  name: string; reference?: string; domain?: string; toolbar?: ReactNode; initialOpen?: boolean; status?: string; children?: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(!!initialOpen);
  const hosted = reference ? hostedInput(reference) : undefined;
  const label = domain ? "Allowed domain" : hosted?.kind === "frozen" ? "Frozen table"
    : hosted?.kind === "datasets" ? "Published dataset" : "Source";
  const heading = <><span className="nd-language">input</span><span className="nd-identity">{name}</span></>;
  return <section id={"block-" + name} className="cell nd-cell nd-binding" aria-label={"Input " + name}>
    <div className="nd-source">
      {children ? <button className="nd-eyebrow" type="button" aria-controls={id} aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        {heading}<Icon shape={expanded ? ChevronDown : ChevronRight} />
      </button> : <div className="nd-eyebrow">{heading}</div>}
      {toolbar && <div className="nd-rail">{toolbar}</div>}
      <div className="nd-input-summary">
        <Icon shape={domain ? Globe : Database} />
        <span><span className="muted">{label} · </span>
          {domain ?? (hosted?.kind === "frozen" ? "Saved snapshot" : reference ?? "Unconfigured")}
          {status && <span className="muted"> · {status === "uncomputed" ? "Not run" : status}</span>}
        </span>
      </div>
    </div>
    {children && <div className="nd-result" id={id} hidden={!expanded}>{expanded && children}</div>}
  </section>;
}
