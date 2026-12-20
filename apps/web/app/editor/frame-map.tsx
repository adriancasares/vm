// The sandbox map entry keeps the SDK callbacks available to the model while
// tracking the first fitted WebGL or SVG draw for the initial reveal.
export * from "@models/map";
import { Map as SdkMap, type MapProps } from "@models/map";
import { useCallback, useLayoutEffect, useRef } from "react";
import { trackMap } from "./first-paint";

export function Map({ onFirstDraw, onRenderError, ...props }: MapProps) {
  const finish = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    finish.current = trackMap();
    return () => finish.current?.();
  }, []);
  const drawn = useCallback(() => {
    finish.current?.();
    onFirstDraw?.();
  }, [onFirstDraw]);
  const failed = useCallback((error: Error) => {
    finish.current?.();
    onRenderError?.(error);
  }, [onRenderError]);
  return <SdkMap {...props} onFirstDraw={drawn} onRenderError={failed} />;
}
