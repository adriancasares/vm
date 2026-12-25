import { describe, expect, it } from 'vitest';
import { fitBounds, focusFrame, northTilt, projectedTransform, projector, turned, unproject, type Camera } from '../src/camera.ts';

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

describe('tilt', () => {
  const size = { width: 800, height: 400 };
  const camera: Camera = { target: [1_827_000, 571_000, 0], zoom: -7, tilt: 13 };

  it('points north up where the projection leans', () => {
    // Bearings of north from the Albers projection at each city.
    expect(northTilt([1_827_122, 571_046])).toBeCloseTo(13.26, 1);
    expect(northTilt([-2_019_412, -148_842])).toBeCloseTo(-13.41, 1);
    expect(northTilt([-1_968_026, 1_401_623])).toBeCloseTo(-15.87, 1);
    expect(northTilt([1_593_107, -1_171_556])).toBeCloseTo(9.53, 1);
    expect(northTilt([1_800_000, 550_000, 1_854_244, 592_092])).toBeCloseTo(13.26, 1);
    // Insets have their own projections.
    expect(northTilt([-1_845_952, -1_045_067])).toBe(0);
    expect(northTilt([-1_000_000, -1_200_000])).toBe(0);
  });

  it('turns clockwise around the center and back', () => {
    const north = projector(camera, size)(camera.target[0], camera.target[1] + 10_000);
    expect(north[0]).toBeGreaterThan(400);
    expect(north[1]).toBeLessThan(200);
    const [dx, dy] = unproject(camera, [north[0] - 400, north[1] - 200]);
    expect(dx).toBeCloseTo(0);
    expect(dy).toBeCloseTo(10_000);
    expect(projectedTransform(camera, size)).toContain('rotate(13)');
  });

  it('gives WebGL the same picture by turning the shapes', () => {
    const { camera: flat, matrix } = turned(camera);
    const m = matrix!, [x, y] = [1_840_000, 560_000];
    const there = projector(flat, size)(m[0] * x + m[4] * y, m[1] * x + m[5] * y);
    projector(camera, size)(x, y).forEach((px, axis) => expect(there[axis]).toBeCloseTo(px, 4));
    expect(turned({ ...camera, tilt: 0 }).matrix).toBeUndefined();
  });

  it('keeps every corner of a turned box in view', () => {
    const at = projector(fitBounds([0, 0, 1000, 400], 800, 400, 20, 30), size);
    for (const [x, y] of [[0, 0], [1000, 0], [0, 400], [1000, 400]]) {
      const [px, py] = at(x, y);
      expect(px).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(px).toBeLessThanOrEqual(780 + 1e-6);
      expect(py).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(py).toBeLessThanOrEqual(380 + 1e-6);
    }
  });
});
