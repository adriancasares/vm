import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { Camera, Size } from '../camera.ts';
import { stateFips } from '../ids.ts';
import { viewport } from '../navigation.ts';
import type { FrameStore } from '../scene/frames.ts';
import type { Label } from '../scene/LabelOverlay.tsx';
import type { CitiesRegistration, MetroRegistration } from '../scene/registry.ts';
import type { MetroArea, MetroPlace, MetroShapes } from './data.ts';
import type { MetroSource } from './source.ts';

/** An area near the viewport whose detail has loaded. */
export interface Metro {
  area: MetroArea;
  shapes: MetroShapes;
}

const pixelsPerKm = (camera: Camera) => 1000 * 2 ** camera.zoom;

// Detail fades in between these scales. The wider one shows about 500 km across
// a 900-pixel map. Loading starts sooner, so it is usually ready by then.
const [LOAD, FADE_IN, FULL] = [1.2, 1.8, 3.5];
const NEIGHBORHOODS = 10;
/** Pixels a name needs between itself and the nearest place that outranks it. */
const ROOM = { minimal: 120, balanced: 72, detailed: 45 };
/** The most areas to hold at once. Only the Northeast comes close. */
const MOST = 40;
/** One area on its own has room for more names. */
const ALONE = 0.65;
const RETRY = 5000;
/** Areas that arrive within this many ms appear together, since each update redraws the map. */
const TOGETHER = 100;

/** One area at a time stays readable from farther out: about 1,000 km across a 900-pixel map. */
const HOVER = 0.9;

/** In steps, so a zoom doesn't restyle layers on every frame. */
export function metroOpacity(camera: Camera, show: MetroRegistration['show']) {
  const [from, to] = show === 'hover' ? [HOVER * 0.8, HOVER] : [FADE_IN, FULL];
  return Math.round(20 * Math.max(0, Math.min(1, (pixelsPerKm(camera) - from) / (to - from)))) / 20;
}

/** Areas in and around the viewport, nearest first when there are too many. In the index's order. */
export function nearbyMetros(areas: readonly MetroArea[], camera: Camera, size: Size): MetroArea[] {
  if (pixelsPerKm(camera) < LOAD) return [];
  const [x0, y0, x1, y1] = viewport(camera, size);
  const dx = (x1 - x0) * 0.35, dy = (y1 - y0) * 0.35;
  const near = areas.filter(({ bounds: [l, b, r, t] }) => l <= x1 + dx && r >= x0 - dx && b <= y1 + dy && t >= y0 - dy);
  if (near.length <= MOST) return near;
  const away = ({ bounds: [l, b, r, t] }: MetroArea) => Math.hypot(
    Math.max(l - camera.target[0], 0, camera.target[0] - r), Math.max(b - camera.target[1], 0, camera.target[1] - t));
  const chosen = new Set([...near].sort((a, b) => away(a) - away(b)).slice(0, MOST));
  return near.filter(a => chosen.has(a));
}

/**
 * Loads detail around the viewport and drops it once it is left behind. The map
 * never waits for it. Failures are quiet and tried again when the camera rests.
 * With `pick`, loads those areas instead of what is near.
 */
export function useMetros(source: MetroSource | undefined, store: FrameStore, size: Size | undefined, reg: MetroRegistration | undefined,
  pick?: readonly string[]): { areas: readonly MetroArea[]; metros: Metro[] } {
  const wanted = Boolean(reg && source);
  const [loaded, bump] = useReducer((n: number) => n + 1, 0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const arrived = () => { timer.current ??= setTimeout(() => { timer.current = undefined; bump(); }, pick ? 0 : TOGETHER); };
  useEffect(() => () => { clearTimeout(timer.current); timer.current = undefined; }, []);
  const [attempt, setAttempt] = useState(0);
  const failed = useRef(new Map<string, number>());
  const index = wanted ? source!.peekIndex() : undefined;

  useEffect(() => {
    if (!wanted || source!.peekIndex()) return;
    let active = true;
    source!.index().then(() => { if (active) bump(); }, () => { failed.current.set('', Date.now()); });
    return () => { active = false; };
  }, [source, wanted, attempt]);

  const areas = useMemo(() => {
    const only = reg?.only && new Set(reg.only);
    return index?.metros.filter(m => !only || only.has(m.id)) ?? [];
  }, [index, reg?.only?.join()]);
  const key = useSyncExternalStore(store.subscribe, () => {
    if (pick) return pick.join();
    const camera = store.get()?.camera;
    return camera && size && areas.length ? nearbyMetros(areas, camera, size).map(a => a.id).join() : '';
  }, () => '');

  const held = useRef(new Map<string, { release: () => void; controller: AbortController }>());
  useEffect(() => {
    if (!source) return;
    const near = new Set(key ? key.split(',') : []);
    for (const id of near) {
      if (!held.current.has(id)) held.current.set(id, { release: source.retain(id), controller: new AbortController() });
      if (source.peek(id)) continue;
      const { signal } = held.current.get(id)!.controller;
      source.load(id, signal).then(() => { failed.current.delete(id); if (!signal.aborted) arrived(); },
        () => { if (!signal.aborted) failed.current.set(id, Date.now()); });
    }
    for (const [id, { release, controller }] of held.current) if (!near.has(id)) {
      controller.abort();
      release();
      held.current.delete(id);
    }
  }, [source, key, attempt]);
  useEffect(() => () => {
    for (const { release, controller } of held.current.values()) { controller.abort(); release(); }
    held.current.clear();
  }, [source]);
  useEffect(() => store.onRest(() => {
    const now = Date.now();
    let again = false;
    for (const [id, at] of failed.current) if (now - at > RETRY) { failed.current.delete(id); again = true; }
    if (again) setAttempt(n => n + 1);
  }), [store]);

  const metros = useMemo(() => {
    const near = new Set(key ? key.split(',') : []);
    return areas.flatMap(area => {
      const shapes = near.has(area.id) ? source?.peek(area.id) : undefined;
      return shapes ? [{ area, shapes }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, key, source, loaded]);
  return { areas, metros };
}

/**
 * Main cities, then places from the widest spacing down, then neighborhoods.
 * Placement skips what doesn't fit. When detail shows on hover, every area in
 * `areas` keeps its name, which is what the pointer looks for.
 */
export function metroLabels(metros: readonly Metro[], reg: MetroRegistration, areas: readonly MetroArea[] = metros.map(m => m.area)): Label[] {
  const hover = reg.show === 'hover';
  const room = ROOM[reg.density] * (hover ? ALONE : 1);
  const style = (part: string, fontSize: number, color = reg.color): CitiesRegistration => ({
    kind: 'cities', key: `${reg.key}-${part}`, scope: reg.scope, order: reg.order, cities: [], national: true, minZoom: -Infinity,
    color, halo: reg.halo, fontSize,
  });
  const label = (style: CitiesRegistration, p: Omit<MetroPlace, 'spacing'>, minScale: number, key: string): Label =>
    ({ reg: style, key, text: p.name, x: p.x, y: p.y, width: 0, minScale });
  const city = (p: { state: string; name: string }) => `city/${stateFips(p.state)}/${p.name}`;
  const labels: Label[] = [];

  const center = style('center', reg.fontSize + 3);
  const shown = new Set(hover ? metros.map(m => m.area.id) : []);
  // The area on show comes first, so its name never makes way for a neighbor's.
  for (const { id, center: [name, state, x, y] } of [...areas].sort((a, b) => Number(shown.has(b.id)) - Number(shown.has(a.id)))) {
    const p = { name, state, x, y };
    labels.push({ ...label(center, p, (hover ? HOVER : FADE_IN) / 1000, city(p)), ...(hover && { metro: id }) });
  }
  const add = (part: 'places' | 'neighborhoods', style: CitiesRegistration, least: number) => {
    const all = metros.flatMap(({ area, shapes }) => shapes[part].map(p => ({ area, p })));
    for (const { area, p } of all.sort((a, b) => b.p.spacing - a.p.spacing)) {
      // Two metros in one state can both have a Midtown.
      const key = part === 'places' ? city(p) : `${area.id}/${p.name}`;
      labels.push({ ...label(style, p, Math.max(least, room / p.spacing) / 1000, key), ...(hover && { revealed: true }) });
    }
  };
  if (reg.suburbs) add('places', style('places', reg.fontSize), hover ? HOVER : FADE_IN);
  if (reg.neighborhoods) add('neighborhoods', style('neighborhoods', reg.fontSize - 1, reg.neighborhoodColor), NEIGHBORHOODS);
  return labels;
}
