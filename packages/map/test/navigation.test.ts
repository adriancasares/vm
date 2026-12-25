import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitBounds, projector, type Camera } from '../src/camera.ts';
import type { Bounds } from '../src/geometry/types.ts';
import { FrameStore } from '../src/scene/frames.ts';
import { gesture, nearbyStates, viewport } from '../src/navigation.ts';

const world: Bounds = [-400, -200, 400, 200];
const start: Camera = { target: [0, 0, 0], zoom: 2 };

describe('free navigation', () => {
  it('anchors a wheel zoom to the pointer in north-up projected coordinates', () => {
    const next = gesture(start, [100, 40], [100, 40], 1, world, 0);
    expect(next).toEqual({ target: [12.5, -5, 0], zoom: 3 });
    expect(gesture(next, [100, 40], [100, 40], -1, world, 0)).toEqual(start);
  });

  it('combines translation and scale around the moving pinch midpoint', () => {
    const next = gesture(start, [20, -40], [80, 40], 1, world, 0);
    expect(next.target).toEqual([-5, 15, 0]);
    expect(viewport(next, { width: 800, height: 400 })).toEqual([-55, -10, 45, 40]);
  });

  it('bounds panning, caps zoom, and returns to national fit on zoom-out', () => {
    const edge = gesture(start, [0, 0], [5000, -5000], 0, world, 0);
    expect(edge.target).toEqual([-300, -150, 0]);
    expect(gesture(edge, [0, 0], [0, 0], 20, world, 0).zoom).toBe(10);
    expect(gesture(edge, [40, 20], [40, 20], -20, world, 0)).toEqual(fitBounds(world, 800, 400, 0));
  });

  it('keeps the point under the pointer on a tilted map, and widens what counts as visible', () => {
    const size = { width: 800, height: 400 };
    const tilted: Camera = { target: [20, -10, 0], zoom: 3, tilt: 13 };
    const [x, y] = [35, 4];
    const [px, py] = projector(tilted, size)(x, y);
    const next = gesture(tilted, [px - 400, py - 200], [px - 370, py - 210], 0.5, world, 0);
    const [qx, qy] = projector(next, size)(x, y);
    expect(qx).toBeCloseTo(px + 30);
    expect(qy).toBeCloseTo(py - 10);
    expect(next.tilt).toBe(13);
    const flat = viewport({ ...tilted, tilt: 0 }, size), box = viewport(tilted, size);
    expect(box[2] - box[0]).toBeGreaterThan(flat[2] - flat[0]);
    expect(box[3] - box[1]).toBeGreaterThan(flat[3] - flat[1]);
  });

  it('preloads across a state line and drops states left behind', () => {
    const states: Record<string, Bounds> = { '17': [100, 0, 200, 100], '29': [0, 0, 100, 100] };
    expect(nearbyStates([50, 10, 96, 80], states)).toBe('17,29');
    expect(nearbyStates([120, 10, 150, 80], states)).toBe('17');
    expect(nearbyStates([250, 10, 280, 80], states)).toBe('');
  });
});

describe('frame store', () => {
  /** One display frame every `ms`, shared by everything that asks for one. */
  function display(ms: number) {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => setTimeout(draw, ms - Date.now() % ms));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  }
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('does not mistake slow frames for the end of a gesture', () => {
    display(140);
    const store = new FrameStore();
    const rested = vi.fn();
    store.onRest(rested);
    let moves = 0;
    const move = () => {
      store.set({ camera: { ...start, zoom: moves }, end: start, progress: 1 });
      if (++moves < 20) requestAnimationFrame(move);
    };
    requestAnimationFrame(move);
    while (moves < 20) vi.advanceTimersByTime(10);
    expect(rested).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(rested).toHaveBeenCalledTimes(1);
  });

  it('draws every frame but reports rest once, after the last one', () => {
    display(16);
    const store = new FrameStore();
    const drawn = vi.fn(), rested = vi.fn();
    store.subscribe(drawn);
    store.onRest(rested);
    for (let i = 0; i < 5; i++) {
      store.set({ camera: { ...start, zoom: i }, end: start, progress: 1 });
      vi.advanceTimersByTime(16);
    }
    expect(drawn).toHaveBeenCalledTimes(5);
    expect(rested).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(rested).toHaveBeenCalledTimes(1);
    store.set({ camera: start, end: start, progress: 1 });
    store.dispose();
    vi.advanceTimersByTime(200);
    expect(rested).toHaveBeenCalledTimes(1);
  });
});
