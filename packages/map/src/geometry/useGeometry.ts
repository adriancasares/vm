import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ShapeSource } from './source.ts';
import type { Geometry, Level } from './types.ts';

export const ShapeSourceContext = createContext<ShapeSource | null>(null);

export function useShapeSource(source?: ShapeSource): ShapeSource {
  const fromContext = useContext(ShapeSourceContext);
  const resolved = source ?? fromContext;
  if (!resolved) throw new Error('No shape source: pass `shapes` to <Map> or wrap in <ShapeSourceContext>.');
  return resolved;
}

export interface GeometryState {
  geometry: Geometry | undefined;
  error: Error | undefined;
  retry: () => void;
}

/**
 * Geometry for a level, national or one state's detail. Retains it in the shared
 * cache while mounted. Already-cached geometry is returned on the first render.
 */
export function useGeometry(level: Level, options: { state?: string; source?: ShapeSource; enabled?: boolean } = {}): GeometryState {
  const { state, enabled = true } = options;
  const source = useShapeSource(options.source);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; geometry?: Geometry; error?: Error }>();
  const key = `${level}/${state ?? ''}/${attempt}`;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const release = source.retain(level, state);
    source.load(level, state).then(
      geometry => { if (active) setResult({ key, geometry }); },
      error => { if (active) setResult({ key, error: error instanceof Error ? error : new Error(String(error)) }); },
    );
    return () => { active = false; release(); };
  }, [source, level, state, key, enabled]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const current = result?.key === key ? result : undefined;
  return {
    geometry: enabled ? current?.geometry ?? source.peek(level, state) : undefined,
    error: enabled ? current?.error : undefined,
    retry,
  };
}
