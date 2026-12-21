import type { CompileResult } from "@models/compile";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { useEffect, useRef, useState } from "react";
import { Controls } from "./Controls";
import { DatasetPicker } from "./DatasetPicker";
import { playground, type Status } from "./preview";

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 500);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? <p role="status">Loading preview…</p> : null;
}

export default function LocalPreview({ result, src, signedIn }: { result: CompileResult; src: string; signedIn: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLIFrameElement>(null);
  const [initial, setInitial] = useState(result.ok);
  const player = useRef<ReturnType<typeof playground>>(null);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [params, setParams] = useState<ParamSchema[]>([]);
  const [values, setValues] = useState<Record<string, ParamValue>>({});

  useEffect(() => {
    if (status === "Live") return player.current?.shown();
  }, [status]);

  useEffect(() => {
    const session = playground(stage.current!, (state, message) => {
      setStatus(state);
      setError(message);
    }, (schema, next) => {
      setParams(schema);
      setValues(next);
    }, src);
    player.current = session;
    // A discarded Strict Mode effect must not claim the sandbox's one-shot port.
    queueMicrotask(() => {
      if (player.current !== session) return;
      const element = first.current;
      first.current = null;
      void session.run(result, element ? { element, remove: () => setInitial(false) } : undefined);
    });
    return () => {
      player.current = null;
      session.destroy();
    };
  }, [result, src]);

  const loading = status !== "Live" && status !== "Error";
  return <>
    {signedIn && result.ok && result.usedExports.includes("@models/data/selectedTable") &&
      <DatasetPicker onSelect={id => player.current?.selectInput(id, result)} />}
    <div className="local-preview" ref={stage} aria-busy={loading}>
      {initial && <iframe ref={first} title="Model preview" sandbox="allow-scripts" referrerPolicy="no-referrer"
        loading="eager" src={src} style={{ visibility: status === "Live" ? "visible" : "hidden" }} />}
      {loading && <Loading />}
      {status === "Error" && <p className="error" role="alert">{error}</p>}
    </div>
    {loading && !params.length && result.ok && result.usedExports.includes("@models/ui/useParam") &&
      <div className="controls" aria-hidden="true" />}
    <Controls params={params} values={values} onChange={(name, value) => player.current?.set(name, value)} />
  </>;
}
