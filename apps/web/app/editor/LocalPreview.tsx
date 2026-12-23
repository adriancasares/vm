import type { CompileResult } from "@models/compile";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Controls } from "./Controls";
import { DatasetPicker } from "./DatasetPicker";
import { playground, type PreviewInput, type Status } from "./preview";

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 500);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? <p role="status">Loading preview…</p> : null;
}

export default function LocalPreview({ result: input, src, signedIn, runInput, onStatus }: {
  result: CompileResult | string;
  src: string;
  signedIn: boolean;
  runInput?: PreviewInput;
  onStatus?: (state: Status) => void;
}) {
  const report = useEffectEvent((state: Status) => onStatus?.(state));
  const [loaded, setLoaded] = useState<CompileResult>();
  const result = typeof input === "string" ? loaded : input;
  const stage = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLIFrameElement>(null);
  // A bound table needs a one-use ticket in the frame URL before boot.
  // Wait for that URL instead of preloading a second, unticketed frame.
  const [initial, setInitial] = useState(!runInput && (result?.ok ?? true));
  const player = useRef<ReturnType<typeof playground>>(null);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [params, setParams] = useState<ParamSchema[]>([]);
  const [values, setValues] = useState<Record<string, ParamValue>>({});

  // The public viewer mounts one keyed preview per release. Start its sandbox
  // in the server-rendered HTML while the browser retrieves the module.
  useEffect(() => {
    if (typeof input !== "string") return;
    const controller = new AbortController();
    async function load(url: string) {
      // Let Strict Mode dispose its first effect before starting the request.
      await Promise.resolve();
      if (controller.signal.aborted) return;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error();
      const compiled = await response.json() as CompileResult;
      if (!controller.signal.aborted) setLoaded(compiled);
    }
    void load(input).catch(() => {
      if (controller.signal.aborted) return;
      setInitial(false);
      setError("Couldn’t load this release. Reload the page to try again.");
      setStatus("Error");
    });
    return () => controller.abort();
  }, [input]);

  useEffect(() => {
    if (status === "Live") return player.current?.shown();
  }, [status]);

  useEffect(() => {
    if (!result) return;
    if (!result.ok) setInitial(false);
    const session = playground(stage.current!, (state, message) => {
      setStatus(state);
      report(state);
      setError(message);
    }, (schema, next) => {
      setParams(schema);
      setValues(next);
    }, src, "model.tsx", {}, runInput);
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
  }, [result, src, runInput]);

  const loading = status !== "Live" && status !== "Error";
  return <>
    {signedIn && result?.ok && result.usedExports.includes("@models/data/selectedTable") &&
      <DatasetPicker onSelect={id => player.current?.selectInput(id, result)} />}
    <div className="local-preview" ref={stage} aria-busy={loading}>
      {initial && <iframe ref={first} title="Model preview" sandbox="allow-scripts" referrerPolicy="no-referrer"
        loading="eager" src={src} style={{ visibility: status === "Live" ? "visible" : "hidden" }} />}
      {loading && <Loading />}
      {status === "Error" && <p className="error" role="alert">{error}</p>}
    </div>
    {loading && !params.length && result?.ok && result.usedExports.includes("@models/ui/useParam") &&
      <div className="controls" aria-hidden="true" />}
    <Controls params={params} values={values} onChange={(name, value) => player.current?.set(name, value)} />
  </>;
}
