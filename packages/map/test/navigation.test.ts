import { describe, expect, it } from 'vitest';
import { fitBounds, type Camera } from '../src/camera.ts';
import type { Bounds } from '../src/geometry/types.ts';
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

  it('preloads across a state line and drops states left behind', () => {
    const states: Record<string, Bounds> = { '17': [100, 0, 200, 100], '29': [0, 0, 100, 100] };
    expect(nearbyStates([50, 10, 96, 80], states)).toBe('17,29');
    expect(nearbyStates([120, 10, 150, 80], states)).toBe('17');
    expect(nearbyStates([250, 10, 280, 80], states)).toBe('');
  });
});
