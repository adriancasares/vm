import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from 'react';
import { fitBounds, focusFrame, prefersReducedMotion, unproject, type Camera, type Size } from './camera.ts';
import type { Bounds } from './geometry/types.ts';
import type { FrameStore } from './scene/frames.ts';

export interface MapView {
  /** Visible projected meters, including the margins around fitted content. */
  bounds: Bounds;
  /** Log2 magnification relative to national fit. */
  zoom: number;
}

export interface MapNavigation {
  /** Omit bounds to return to the national view. */
  fit(bounds?: Bounds): void;
  /** One step doubles the scale. */
  zoomBy(steps: number): void;
}

type Pixel = [number, number];

/** The box around everything visible, which is larger than the viewport on a tilted map. */
export function viewport({ target: [x, y], zoom, tilt = 0 }: Camera, { width, height }: Size): Bounds {
  const half = 0.5 / 2 ** zoom;
  const cos = Math.abs(Math.cos(tilt * Math.PI / 180)) * half, sin = Math.abs(Math.sin(tilt * Math.PI / 180)) * half;
  const w = width * cos + height * sin, h = width * sin + height * cos;
  return [x - w, y - h, x + w, y + h];
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Keep the projected point under 'from' pinned to 'to' through pan and pinch.
 * Both pixel positions are relative to the viewport center with y down. */
export function gesture(camera: Camera, from: Pixel, to: Pixel, delta: number, world: Bounds, min: number): Camera {
  const zoom = clamp(camera.zoom + delta, min, min + 10);
  const [x, y] = camera.target;
  const before = unproject(camera, from), after = unproject({ ...camera, zoom }, to);
  const [left, bottom, right, top] = world;
  // At national fit there's nowhere left to pan.
  const inset = 2 ** (min - zoom) / 2;
  const dx = (right - left) * inset, dy = (top - bottom) * inset;
  return { ...camera, zoom, target: [
    clamp(x + before[0] - after[0], left + dx, right - dx),
    clamp(y + before[1] - after[1], bottom + dy, top - dy), 0,
  ] };
}

/** Start fetching a little ahead of the viewport. Keep the key stable while moving within a state. */
export function nearbyStates(bounds: Bounds, states: Record<string, Bounds>) {
  const [x0, y0, x1, y1] = bounds;
  const dx = (x1 - x0) * 0.12, dy = (y1 - y0) * 0.12;
  return Object.keys(states).filter(id => {
    const [l, b, r, t] = states[id];
    return l <= x1 + dx && r >= x0 - dx && b <= y1 + dy && t >= y0 - dy;
  }).join(',');
}

function fingers(points: Map<number, Pixel>): [Pixel, number] {
  const [[x, y], second] = points.values();
  if (!second) return [[x, y], 1];
  return [[(x + second[0]) / 2, (y + second[1]) / 2], Math.max(1, Math.hypot(x - second[0], y - second[1]))];
}

const GLIDE = 410;

interface Options {
  /** Projected extent of the shapes. Undefined while loading or when navigation is fixed. */
  world: Bounds | undefined;
  size: Size | undefined;
  padding: number;
  initial: Bounds | undefined;
  tilt: number;
}

/**
 * Turns input into camera frames. Continuous input is applied directly, once per
 * display frame. Only deliberate jumps ease. Nothing here renders React.
 */
export function useFreeNavigation(host: RefObject<HTMLDivElement | null>, store: FrameStore,
  { world, size, padding, initial, tilt }: Options, ref: Ref<MapNavigation> | undefined) {
  const controls = useRef<MapNavigation & { turn(tilt: number): void }>(null);
  const dragging = useRef(false);
  const fitted = useRef(initial);
  const moved = useRef(false);
  const angle = useRef(tilt);
  useImperativeHandle(ref, () => ({
    fit: bounds => controls.current?.fit(bounds),
    zoomBy: steps => controls.current?.zoomBy(steps),
  }), []);

  useLayoutEffect(() => {
    const el = host.current;
    if (!world) {
      moved.current = false;
      return;
    }
    if (!el || !size?.width || !size.height) return;
    const min = fitBounds(world, size.width, size.height, padding).zoom;
    const center: Pixel = [0, 0];
    const bound = (c: Camera) => gesture(c, center, center, 0, world, min);
    const fit = (b: Bounds) => bound(fitBounds(b, size.width, size.height, padding, angle.current));
    const kept = store.get()?.camera;
    // The camera on screen, and the one the latest input asks for.
    let drawn = moved.current && kept ? { ...bound(kept), tilt: angle.current || undefined } : fit(fitted.current ?? world);
    let goal = drawn;
    let request = 0;
    let glide: { from: Camera; start: number; duration: number } | undefined;
    const draw = (camera: Camera) => {
      drawn = camera;
      store.set({ camera, end: camera, progress: 1 });
    };
    draw(drawn);

    const frame = (time: number) => {
      request = 0;
      const t = glide ? (time - glide.start) / glide.duration : 1;
      draw(focusFrame(glide?.from ?? drawn, goal, t));
      if (t < 1) request = requestAnimationFrame(frame);
      else glide = undefined;
    };
    const move = (next: Camera, duration = 0) => {
      goal = next;
      glide = duration && !prefersReducedMotion() ? { from: drawn, start: performance.now(), duration } : undefined;
      request ||= requestAnimationFrame(frame);
    };
    const input = (from: Pixel, to: Pixel, delta: number) => {
      // Take over from a jump where it is on screen, not where it was going.
      if (glide) goal = drawn;
      moved.current = true;
      move(gesture(goal, from, to, delta, world, min));
    };
    controls.current = {
      fit: b => {
        fitted.current = b;
        moved.current = false;
        const next = fit(b ?? world);
        const distance = Math.hypot(drawn.target[0] - next.target[0], drawn.target[1] - next.target[1]);
        // Jump across the country instead of racing through intervening metros.
        move(next, distance * 2 ** Math.min(drawn.zoom, next.zoom) > size.width * 2 ? 0 : GLIDE);
      },
      zoomBy: step => {
        moved.current = true;
        move(gesture(goal, center, center, step, world, min), 195);
      },
      turn: tilt => move({ ...goal, tilt: tilt || undefined }, GLIDE),
    };
    const pixel = (e: MouseEvent): Pixel => {
      const rect = el.getBoundingClientRect();
      return [e.clientX - rect.left - size.width / 2, e.clientY - rect.top - size.height / 2];
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.height : 1);
      const point = pixel(e);
      input(point, point, clamp(-pixels / (e.ctrlKey ? 65 : 320), -1, 1));
    };

    const pointers = new Map<number, Pixel>();
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      if (!pointers.size) dragging.current = false;
      pointers.set(e.pointerId, pixel(e));
      if (pointers.size === 2) dragging.current = true;
      // Catch a map that is still gliding.
      if (glide) move(drawn);
    };
    const drag = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const next = pixel(e);
      if (!dragging.current && Math.hypot(next[0] - prev[0], next[1] - prev[1]) < 4) return;
      dragging.current = true;
      if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
      const [a, before] = fingers(pointers);
      pointers.set(e.pointerId, next);
      const [b, after] = fingers(pointers);
      input(a, b, Math.log2(after / before));
    };
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId); };
    const suppressClick = (e: MouseEvent) => {
      if (dragging.current && e.detail) e.stopPropagation();
    };
    // Picking under a moving map is wasted work and flickers between units.
    const suppressHover = (e: MouseEvent) => {
      if (pointers.size && dragging.current) e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      if (e.target !== el || e.ctrlKey || e.metaKey || e.altKey) return;
      const arrows: Record<string, Pixel> = { ArrowUp: [0, 80], ArrowDown: [0, -80], ArrowLeft: [80, 0], ArrowRight: [-80, 0] };
      if (Object.hasOwn(arrows, e.key)) input(center, arrows[e.key], 0);
      else if (e.key === '+' || e.key === '=') controls.current?.zoomBy(1);
      else if (e.key === '-') controls.current?.zoomBy(-1);
      else if (e.key === 'Home') controls.current?.fit();
      else return;
      e.preventDefault();
    };
    const controller = new AbortController();
    const { signal } = controller;
    el.addEventListener('wheel', wheel, { passive: false, signal });
    el.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointermove', drag, { signal });
    window.addEventListener('pointerup', up, { signal });
    window.addEventListener('pointercancel', up, { signal });
    el.addEventListener('click', suppressClick, { capture: true, signal });
    el.addEventListener('mousemove', suppressHover, { capture: true, signal });
    el.addEventListener('keydown', key, { signal });
    return () => {
      cancelAnimationFrame(request);
      controller.abort();
      controls.current = null;
      dragging.current = false;
    };
  }, [host, store, world, size, padding]);

  useLayoutEffect(() => {
    if (angle.current === tilt) return;
    angle.current = tilt;
    controls.current?.turn(tilt);
  }, [tilt]);
  return dragging;
}
