import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { fitBounds, focusFrame, prefersReducedMotion, type Camera } from './camera.ts';
import type { Bounds } from './geometry/types.ts';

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

interface Size { width: number; height: number }
type Pixel = [number, number];

export function viewport(camera: Camera, size: Size): Bounds {
  const [x, y] = camera.target;
  const half = 0.5 / 2 ** camera.zoom;
  return [x - size.width * half, y - size.height * half, x + size.width * half, y + size.height * half];
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Keep the projected point under 'from' pinned to 'to' through pan and pinch.
 * Both pixel positions are relative to the viewport center with y down. */
export function gesture(camera: Camera, from: Pixel, to: Pixel, delta: number, world: Bounds, min: number): Camera {
  const zoom = clamp(camera.zoom + delta, min, min + 10);
  const [x, y] = camera.target;
  const before = 2 ** -camera.zoom, after = 2 ** -zoom;
  const [left, bottom, right, top] = world;
  // At national fit there's nowhere left to pan.
  const inset = 2 ** (min - zoom) / 2;
  const dx = (right - left) * inset, dy = (top - bottom) * inset;
  return { zoom, target: [
    clamp(x + from[0] * before - to[0] * after, left + dx, right - dx),
    clamp(y - from[1] * before + to[1] * after, bottom + dy, top - dy), 0,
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

export function useFreeNavigation(host: RefObject<HTMLDivElement | null>, world: Bounds | undefined,
  size: Size | undefined, padding: number, initial: Bounds | undefined, ref: Ref<MapNavigation> | undefined,
  onViewChange: ((view: MapView) => void) | undefined) {
  const [camera, setCamera] = useState<Camera>();
  const current = useRef<Camera | undefined>(undefined);
  const controls = useRef<MapNavigation | null>(null);
  const dragging = useRef(false);
  const fitted = useRef(initial);
  const moved = useRef(false);
  const notify = useRef(onViewChange);
  notify.current = onViewChange;
  useImperativeHandle(ref, () => ({
    fit: bounds => controls.current?.fit(bounds),
    zoomBy: steps => controls.current?.zoomBy(steps),
  }), []);

  useLayoutEffect(() => {
    const el = host.current;
    if (!world) {
      current.current = undefined;
      moved.current = false;
      setCamera(undefined);
      return;
    }
    if (!el || !size?.width || !size.height) return;
    const fit = (b: Bounds) => fitBounds(b, size.width, size.height, padding);
    const min = fit(world).zoom;
    const center: Pixel = [0, 0];
    const bound = (c: Camera) => gesture(c, center, center, 0, world, min);
    let drawn = bound(moved.current && current.current ? current.current : fit(fitted.current ?? world));
    let goal = drawn;
    let request = 0;
    const draw = (next: Camera) => {
      current.current = drawn = next;
      setCamera(next);
    };
    draw(drawn);

    const move = (next: Camera, duration = 0) => {
      cancelAnimationFrame(request);
      goal = next;
      moved.current = true;
      if (!duration || prefersReducedMotion()) return draw(next);
      const from = drawn, start = performance.now();
      const tick = (time: number) => {
        const t = (time - start) / duration;
        draw(focusFrame(from, next, t));
        if (t < 1) request = requestAnimationFrame(tick);
      };
      request = requestAnimationFrame(tick);
    };
    const zoomAt = (step: number, point: Pixel, duration: number) => {
      // Accumulate wheel deltas without making a trackpad wait for the last animation.
      move(gesture(drawn, point, point, goal.zoom - drawn.zoom + step, world, min), duration);
    };
    controls.current = {
      fit: b => {
        fitted.current = b;
        const next = bound(fit(b ?? world));
        const distance = Math.hypot(drawn.target[0] - next.target[0], drawn.target[1] - next.target[1]);
        // Jump across the country instead of racing through intervening metros.
        move(next, distance * 2 ** Math.min(drawn.zoom, next.zoom) > size.width * 2 ? 0 : 410);
        moved.current = false;
      },
      zoomBy: step => zoomAt(step, center, 195),
    };
    const pixel = (e: MouseEvent): Pixel => {
      const rect = el.getBoundingClientRect();
      return [e.clientX - rect.left - size.width / 2, e.clientY - rect.top - size.height / 2];
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.height : 1);
      zoomAt(clamp(-pixels / (e.ctrlKey ? 65 : 320), -1, 1), pixel(e), Math.abs(pixels) < 40 ? 0 : 130);
    };

    const pointers = new Map<number, Pixel>();
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      if (!pointers.size) dragging.current = false;
      pointers.set(e.pointerId, pixel(e));
      if (pointers.size === 2) dragging.current = true;
      cancelAnimationFrame(request);
      goal = drawn;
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
      move(gesture(drawn, a, b, Math.log2(after / before), world, min));
    };
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId); };
    const suppressClick = (e: MouseEvent) => {
      if (dragging.current && e.detail) e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      if (e.target !== el || e.ctrlKey || e.metaKey || e.altKey) return;
      const arrows: Record<string, Pixel> = { ArrowUp: [0, 80], ArrowDown: [0, -80], ArrowLeft: [80, 0], ArrowRight: [-80, 0] };
      if (Object.hasOwn(arrows, e.key)) move(gesture(drawn, center, arrows[e.key], 0, world, min));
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
    el.addEventListener('keydown', key, { signal });
    return () => {
      cancelAnimationFrame(request);
      controller.abort();
      controls.current = null;
      dragging.current = false;
    };
  }, [host, world, size, padding]);

  useLayoutEffect(() => {
    if (camera && world && size) notify.current?.({
      bounds: viewport(camera, size), zoom: camera.zoom - fitBounds(world, size.width, size.height, padding).zoom,
    });
  }, [camera, world, size, padding]);
  return { camera, dragging };
}
