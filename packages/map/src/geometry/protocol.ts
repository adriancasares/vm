import type { MetroShapes } from '../metros/data.ts';
import type { Geometry, ShapeKind } from './types.ts';

/** Main thread → geometry worker. `url` must be absolute; the worker fetches and parses it. */
export interface LoadRequest {
  id: number;
  url: string;
  object: string;
  level: ShapeKind;
}

/** One urban area's detail. */
export interface MetroRequest {
  id: number;
  url: string;
  metro: true;
}

export type LoadResponse = { id: number; geometry: Geometry } | { id: number; metro: MetroShapes } | { id: number; error: string };
