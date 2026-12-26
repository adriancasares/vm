import { useCallback, useRef, useState } from "react";

export type View = { kind: "file" | "link" | "graph" | "result"; value: string; sourceBlock?: string };

export function useViewer(initialResult?: string) {
  const pendingResult = useRef<{ id: string; target?: string }>(undefined);
  // Keep the result mounted while a file, graph or link temporarily covers it.
  const [result, setResult] = useState<View | undefined>(() =>
    initialResult ? { kind: "result", value: initialResult } : undefined);
  const [detail, setDetail] = useState<View>();
  const dismiss = useCallback(() => { setDetail(undefined); setResult(undefined); }, []);
  return {
    result, detail, active: detail ?? result, pendingResult, dismiss,
    inspect(value: string) { setDetail(undefined); setResult({ kind: "result", value }); },
    open(kind: "graph" | "link", value: string) { setDetail({ kind, value }); },
    openFile(value: string, sourceBlock?: string) { setDetail({ kind: "file", value, sourceBlock }); },
    back() { setDetail(undefined); },
    clearResults() { setResult(undefined); },
    clear() { pendingResult.current = undefined; dismiss(); },
  };
}

export type Viewer = ReturnType<typeof useViewer>;
