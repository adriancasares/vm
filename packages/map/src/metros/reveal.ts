import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import earcut from 'earcut';
import { prefersReducedMotion, unproject, type Size } from '../camera.ts';
import type { Lines } from '../geometry/types.ts';
import { viewport } from '../navigation.ts';
import type { FrameStore } from '../scene/frames.ts';
import type { MetroRegistration } from '../scene/registry.ts';
import { inRing, type MetroArea, type MetroShapes } from './data.ts';
import { metroOpacity, useMetros, type Metro } from './detail.ts';
import type { MetroSource } from './source.ts';

type Point = number[];

/** The smallest convex shape around a set of points, counterclockwise. */
export function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      for (let n = out.length; n > 1; n = out.length) {
        const [a, b] = [out[n - 2], out[n - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const hulls = new WeakMap<MetroShapes, Point[]>();
/** Whether a point is in or between an area's parts, which is easier to stay in than the edge itself. */
export function inside(shapes: MetroShapes, x: number, y: number) {
  let ring = hulls.get(shapes);
  if (!ring) hulls.set(shapes, (ring = hull(shapes.focus.flat(2))));
  return inRing(ring, x, y);
}

const members = new WeakMap<MetroShapes, WeakMap<object, boolean>>();
/** Whether a place is in the area itself. Remembered, since names ask on every frame. */
export function contains(shapes: MetroShapes, place: { x: number; y: number }) {
  let known = members.get(shapes);
  if (!known) members.set(shapes, (known = new WeakMap()));
  let found = known.get(place);
  if (found === undefined) known.set(place, (found = shapes.focus.flat().filter(ring => inRing(ring, place.x, place.y)).length % 2 === 1));
  return found;
}

// Projected meters, past every edge of the country. Beyond it there is only the page.
const COUNTRY: Lines[number] = [[-4e6, -3e6], [4e6, -3e6], [4e6, 3e6], [-4e6, 3e6]];
/** Everything but the area. Rings alternate between in and out. */
export const surroundings = (shapes: MetroShapes): Lines => [COUNTRY, ...shapes.focus.flat()];

export interface Mask { positions: Float64Array; triangles: Uint32Array; startIndices: Uint32Array }
const masks = new WeakMap<MetroShapes, Mask>();
/** The same shape in deck.gl's binary polygon layout. */
export function maskMesh(shapes: MetroShapes): Mask {
  let mask = masks.get(shapes);
  if (!mask) {
    // The country with the area cut out, then the gaps within the area.
    const polygons = [[COUNTRY, ...shapes.focus.map(([outer]) => outer)], ...shapes.focus.flatMap(([, ...gaps]) => gaps.map(gap => [gap]))];
    const positions: number[] = [], triangles: number[] = [], starts = [0];
    for (const [outer, ...holes] of polygons) {
      const flat = outer.flat(), cuts: number[] = [], offset = positions.length / 2;
      for (const hole of holes) { cuts.push(flat.length / 2); flat.push(...hole.flat()); }
      for (const t of earcut(flat, cuts, 2)) triangles.push(t + offset);
      for (const n of flat) positions.push(n);
      starts.push(positions.length / 2);
    }
    masks.set(shapes, (mask = { positions: new Float64Array(positions), triangles: new Uint32Array(triangles), startIndices: new Uint32Array(starts) }));
  }
  return mask;
}

// Long enough to pass over a name, or slip off an edge, without the map changing.
const [ENTER, LEAVE] = [90, 180];
const targetOf = (e: Event) => (e.target as Element | null)?.closest?.('[data-metro]')?.getAttribute('data-metro') ?? undefined;

/**
 * What metro detail to draw. With `show="hover"` that is one area: the one whose
 * name is pointed at or focused, until the pointer leaves the area. A click or tap
 * on the name holds it. `active` turns false while it fades out, until `hidden` is called.
 */
export function useReveal(host: RefObject<HTMLElement | null>, source: MetroSource | undefined, store: FrameStore,
  size: Size | undefined, reg: MetroRegistration | undefined) {
  const hover = reg?.show === 'hover';
  const [pointed, point] = useState<string>();
  const [held, hold] = useState<string>();
  // Stays until its replacement has loaded, or it has faded out.
  const [kept, keep] = useState<string>();
  const target = hover ? pointed ?? held : undefined;
  const pick = hover ? [...new Set([target, kept].filter(id => id !== undefined))] : undefined;
  const { areas, metros } = useMetros(source, store, size, reg, pick);
  if (target && kept !== target && metros.some(m => m.area.id === target)) keep(target);
  const found = hover ? metros.find(m => m.area.id === target) ?? metros.find(m => m.area.id === kept) : undefined;
  const shown = useMemo<readonly Metro[]>(() => (found ? [found] : []), [found?.area, found?.shapes]);

  const latest = useRef({ areas, pointed, held, target, shown: found });
  latest.current = { areas, pointed, held, target, shown: found };
  useEffect(() => {
    const el = host.current;
    if (!hover || !el || !size) return;
    let timer: ReturnType<typeof setTimeout> | undefined, next = latest.current.pointed;
    const want = (id: string | undefined, delay = id ? ENTER : LEAVE) => {
      if (id === next) return;
      next = id;
      clearTimeout(timer);
      timer = setTimeout(() => point(id), delay);
    };
    const clear = () => { clearTimeout(timer); next = undefined; point(undefined); hold(undefined); };
    const over = (e: MouseEvent) => {
      const { shown } = latest.current, camera = store.get()?.camera;
      if (!shown || !camera) return false;
      const rect = el.getBoundingClientRect();
      const [dx, dy] = unproject(camera, [e.clientX - rect.left - size.width / 2, e.clientY - rect.top - size.height / 2]);
      return inside(shown.shapes, camera.target[0] + dx, camera.target[1] + dy);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons) return;
      const id = targetOf(e);
      if (id) want(id);
      else {
        const { pointed, shown } = latest.current;
        want(pointed && shown?.area.id === pointed && over(e) ? pointed : undefined);
      }
    };
    const toggle = (id: string) => hold(latest.current.held === id ? undefined : id);
    const click = (e: MouseEvent) => {
      const id = targetOf(e);
      if (id) toggle(id);
      else if (latest.current.held && !over(e)) hold(undefined);
    };
    const key = (e: KeyboardEvent) => {
      const id = targetOf(e);
      if (e.key === 'Escape' && latest.current.target) clear();
      else if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(id); }
    };
    const focus = (e: FocusEvent) => { if ((e.target as Element).matches(':focus-visible')) want(targetOf(e), 0); };
    const controller = new AbortController(), { signal } = controller;
    el.addEventListener('pointermove', move, { signal });
    el.addEventListener('pointerleave', () => want(undefined), { signal });
    el.addEventListener('click', click, { signal });
    el.addEventListener('keydown', key, { signal });
    el.addEventListener('focusin', focus, { signal });
    el.addEventListener('focusout', () => want(undefined), { signal });
    // Moving on to somewhere else lets go, so nothing stays dim for an area that isn't there.
    const rest = store.onRest(() => {
      const { areas, target } = latest.current, camera = store.get()?.camera;
      const area = areas.find(a => a.id === target);
      if (!area || !camera) return;
      const [x0, y0, x1, y1] = viewport(camera, size), [l, b, r, t] = area.bounds;
      if (l > x1 || r < x0 || b > y1 || t < y0 || !metroOpacity(camera, 'hover')) clear();
    });
    return () => { clearTimeout(timer); controller.abort(); rest(); };
  }, [host, store, size, hover]);

  return {
    metros: hover ? shown : metros,
    /** Every area that can be revealed. Undefined when detail always shows. */
    areas: hover ? areas : undefined,
    active: !hover || target !== undefined,
    hidden: () => keep(undefined),
  };
}

const FADE = 160;

/** Eases to 1 while `on`, and back to 0. Calls `ended` once there. */
export function useFade(on: boolean, ended: () => void) {
  const [amount, setAmount] = useState(on ? 1 : 0);
  const now = useRef(amount);
  const end = useRef(ended);
  end.current = ended;
  useEffect(() => {
    const goal = on ? 1 : 0, from = now.current;
    const set = (value: number) => {
      now.current = value;
      setAmount(value);
      if (value === 0 && !on) end.current();
    };
    if (from === goal || prefersReducedMotion()) return set(goal);
    let start: number | undefined, request = requestAnimationFrame(function tick(time) {
      start ??= time;
      const t = Math.min(1, (time - start) / (FADE * Math.abs(goal - from)));
      set(from + (goal - from) * t);
      if (t < 1) request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [on]);
  return amount;
}
