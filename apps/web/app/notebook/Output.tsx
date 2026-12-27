import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import type { ExecutableBlock, LocalPreviewTable, NotebookFiles } from "@models/protocol";
import { createPortal } from "react-dom";
import type { ViewerToolbar } from "./NotebookPanels";
import { ArrowLeft, Table2 } from "lucide";
import { Icon } from "./Icon";
import type { CompileResult } from "@models/compile";
import { api } from "./client";
import LocalPreview from "../editor/LocalPreview";

export interface PreviewResult { source: string; state: "Current" | "Failed" }
interface PreviewProps {
  preview?: PreviewResult;
  onPreview?: (result: PreviewResult) => void;
}

// Live artifacts only mount inside the viewer.
export function LivePreview({ frame, code, published, debounce = 250, onPreview, release, localTable }: PreviewProps & {
  frame: string; code: string; published: string; debounce?: number;
  localTable?: LocalPreviewTable;
  release?: { publication: string; version: number; table?: string };
}) {
  const [error, setError] = useState("");
  const source = published || code;
  const report = useEffectEvent((state: PreviewResult["state"]) => onPreview?.({ source, state }));
  const [compiled, setCompiled] = useState<{ source: string; result: CompileResult }>();
  const binding = useMemo(() => localTable && { localTable }, [localTable]);
  useEffect(() => {
    let active = true;
    async function load() {
      let result: CompileResult;
      if (published) {
        const match = /^([a-zA-Z0-9]{12})@([a-f0-9]{64})$/.exec(published);
        if (!match) throw Error("Use the public artifact ID followed by @ and its published revision hash.");
        result = await api<CompileResult>("artifacts/" + match[1] + "/preview/" + match[2]);
      } else {
        const { compile } = await import("@models/compile");
        result = await compile({ "model.tsx": code }, { entry: "model.tsx" });
      }
      if (!result.ok) throw Error(result.diagnostics[0].message);
      if (active) { setCompiled({ source, result }); setError(""); }
    }
    const timer = setTimeout(() => load().catch(e => {
      if (!active) return;
      setError(e.message);
      report("Failed");
    }), debounce);
    return () => { active = false; clearTimeout(timer); };
  }, [code, published, debounce]);
  const preview = compiled && <div className="nb-frame">
    <LocalPreview src={frame} result={compiled.result} runInput={release ?? binding}
      onStatus={state => {
        // A previous preview can still be live while its replacement compiles.
        if (compiled.source !== source || error) return;
        if (state === "Live") report("Current");
        if (state === "Error") report("Failed");
      }} />
  </div>;
  return <>
    {error && <p role="alert">{error}</p>}
    {preview}
  </>;
}

export function ArtifactView({ toolbar, data, children }: {
  toolbar?: ViewerToolbar; data?: ReactNode; children: ReactNode;
}) {
  const [showData, setShowData] = useState(false);
  return <>
    {showData && data}
    <div className="nb-artifact-view" hidden={!!data && showData}>{children}</div>
    {toolbar && data && createPortal(
      <div className="nb-footer" hidden={toolbar.hidden}>
        <button type="button" onClick={() => setShowData(!showData)}>
          <Icon shape={showData ? ArrowLeft : Table2} />{showData ? "Back to results" : "View data"}
        </button>
      </div>, toolbar.target)}
  </>;
}

export type OutputProps = PreviewProps & {
  source: NotebookFiles; block: ExecutableBlock;
  display: "inline" | "panel" | "graph";
  menu?: HTMLElement;
  playSlot?: HTMLElement;
  inspect?: (key: string) => void;
  selection?: string;
  shown?: boolean;
  toolbar?: ViewerToolbar;
};

