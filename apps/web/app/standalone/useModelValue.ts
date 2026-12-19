import { useLayoutEffect, useRef, useState } from "react";

/** Keep the control live. Sample its latest value at most every 100ms while
 * on SVG, including a trailing update when input stops. Bypass on handoff. */
export function useModelValue<T>(input: T, realtime: boolean) {
  const [sample, setSample] = useState(() => input);
  const latest = useRef(input);
  const waiting = !realtime && !Object.is(input, sample);
  useLayoutEffect(() => { latest.current = input; }, [input]);
  useLayoutEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSample(() => latest.current), 100);
    return () => clearTimeout(timer);
  }, [waiting]);
  return realtime ? input : sample;
}
