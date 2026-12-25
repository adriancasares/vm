import { describe, expect, it } from 'vitest';
import { fitBounds, focusFrame, projectedTransform, type Camera } from '../src/camera.ts';

describe('state focus animation', () => {
  const national = fitBounds([-2000000, -1300000, 2000000, 1300000], 800, 520, 0);
  const state = fitBounds([1700000, 900000, 1900000, 1260000], 800, 520, 0);

  // Offset from the canvas center in pixels, with north pointing up.
  function offset(camera: Camera) {
    return [
      (state.target[0] - camera.target[0]) * 2 ** camera.zoom,
      (camera.target[1] - state.target[1]) * 2 ** camera.zoom,
    ];
  }

  it('centers a state from its original screen position while it grows', () => {
    expect(focusFrame(national, state, 0)).toEqual(national);
    expect(focusFrame(national, state, 1)).toEqual(state);
    let previous = national;
    for (let frame = 1; frame <= 60; frame++) {
      const next = focusFrame(national, state, frame / 60);
      const [x, y] = offset(next);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(offset(previous)[0]);
      expect(y).toBeLessThanOrEqual(0);
      expect(y).toBeGreaterThan(offset(previous)[1]);
      expect(next.zoom).toBeGreaterThan(previous.zoom);
      previous = next;
    }
    const halfway = focusFrame(national, state, 0.5);
    expect(halfway.zoom).toBeCloseTo((national.zoom + state.zoom) / 2);
    offset(halfway).forEach((px, axis) => expect(px).toBeCloseTo(offset(national)[axis] / 2));
  });

  it('centers projected overlays with the same scale and north-up orientation as the map', () => {
    const camera = fitBounds([100, -300, 300, -100], 800, 400, 0);
    expect(projectedTransform(camera, { width: 800, height: 400 }))
      .toBe('translate(400 200) scale(2 -2) translate(-200 200)');
  });

  it('retraces the same screen path on zoom-out', () => {
    for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const inward = focusFrame(national, state, t);
      const outward = focusFrame(state, national, 1 - t);
      expect(outward.zoom).toBeCloseTo(inward.zoom);
      offset(outward).forEach((px, axis) => expect(px).toBeCloseTo(offset(inward)[axis]));
    }
  });
});
