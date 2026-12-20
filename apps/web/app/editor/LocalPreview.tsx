import { DatasetPicker } from "./DatasetPicker";
import type { CompileResult } from "@models/compile";
import type { ParamSchema, ParamValue } from "@models/protocol";
import { useEffect, useRef, useState } from "react";
import { Controls } from "./Controls";
import { playground, type Status } from "./preview";

export default function LocalPreview({ result, src, signedIn }: { result: CompileResult; src: string; signedIn: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<ReturnType<typeof playground>>(null);
  const [status, setStatus] = useState<Status>("Loading");
  const [error, setError] = useState<string>();
  const [params, setParams] = useState<ParamSchema[]>([]);
  const [values, setValues] = useState<Record<string, ParamValue>>({});

  useEffect(() => {
    const session = playground(stage.current!, (state, message) => {
      setStatus(state);
      setError(message);
    }, (schema, next) => {
      setParams(schema);
      setValues(next);
    }, src);
    player.current = session;
    void session.run(result);
    return () => session.destroy();
  }, [result, src]);

  return <>
    {signedIn && result.ok && result.usedExports.includes("@models/data/selectedTable") &&
      <DatasetPicker onSelect={id => player.current?.selectInput(id, result)} />}
    {status === "Error" ? <p className="error" role="alert">{error}</p>
      : status !== "Live" && <p role="status">Loading preview…</p>}
    <div className="local-preview" ref={stage} />
    <Controls params={params} values={values} onChange={(name, value) => player.current?.set(name, value)} />
  </>;
}
