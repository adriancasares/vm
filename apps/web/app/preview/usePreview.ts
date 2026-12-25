import { useEffect, useRef, useState } from "react";
import type { NotebookRevision } from "@models/protocol";
import { PairingRequired, preview, type Preview } from "./client";

export function usePreview(path?: string) {
  const [needsPairing, setNeedsPairing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const current = useRef<AbortController | null>(null);
  function resume() {
    current.current?.abort();
    setAttempt(previous => previous + 1);
  }
  const [value, setValue] = useState<Preview>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    current.current = controller;
    let timer: number, since = "";
    async function poll() {
      let delay = document.hidden ? 5000 : 1200;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
        const result = await preview(path!, since, signal);
        if (controller.signal.aborted) return;
        if (result?.error) throw Error(result.error);
        if (result) {
          since = result.id;
          // Older daemons resend a table when any notebook text changes.
          // A new table reference restarts the sandbox, losing its controls.
          setValue(previous => previous?.table && result.table &&
            JSON.stringify(previous.table) === JSON.stringify(result.table)
            ? { ...result, table: previous.table } : result);
        }
        setNeedsPairing(false);
        setError("");
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof PairingRequired) {
          setNeedsPairing(true);
          window.addEventListener("storage", stored, { signal: controller.signal });
          window.addEventListener("hashchange", resume, { signal: controller.signal });
          return;
        }
        setNeedsPairing(false);
        setError((e as Error).message);
        delay = 4000;
      }
      timer = window.setTimeout(poll, delay);
    }
    function stored(event: StorageEvent) {
      if (event.key === "models:preview:" + path && event.newValue) resume();
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, attempt]);
  // Cancel pre-save reads so an old response cannot undo an acknowledged save.
  function saved(next: NotebookRevision) {
    resume();
    setValue(previous => previous && { ...previous, editable: next });
  }
  return { value, error, needsPairing, resume, saved };
}
