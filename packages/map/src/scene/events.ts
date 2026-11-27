import type { Level } from '../geometry/types.ts';

/** A unit under the pointer. */
export interface MapUnit {
  /** Geometry id: state FIPS (`'48'`), CD (`'4807'`), or county FIPS (`'48201'`). */
  id: string;
  level: Level;
  name: string;
  /** State FIPS. */
  state: string;
  /** The value drawn for this unit by the topmost fill, if it has one. */
  value?: number;
}

export interface MapEvent {
  unit: MapUnit;
  /** Pointer position in pixels, relative to the map. */
  x: number;
  y: number;
  /** Keep the event from reaching handlers further out (the map's, after a region's). */
  stopPropagation(): void;
  /** On click: skip the map's default of focusing the clicked state. */
  preventDefault(): void;
}

export function createEvent(unit: MapUnit, x: number, y: number) {
  const flags = { stopped: false, prevented: false };
  const event: MapEvent = {
    unit, x, y,
    stopPropagation: () => { flags.stopped = true; },
    preventDefault: () => { flags.prevented = true; },
  };
  return { event, flags };
}
