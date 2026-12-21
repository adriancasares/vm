import type { Geometry, ShapeKind } from './types.ts';

/** Main thread → geometry worker. `url` must be absolute; the worker fetches and parses it. */
export interface LoadRequest {
  id: number;
  url: string;
  object: string;
  level: ShapeKind;
}

export type LoadResponse = { id: number; geometry: Geometry } | { id: number; error: string };
