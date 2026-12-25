import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { US_CITIES } from '../src/cities.ts';
import { decodeGeometry } from '../src/geometry/decode.ts';
import { stateFips } from '../src/ids.ts';
import { METROS, metroById, metroStates, metroView } from '../src/metros/views.ts';

const shapes = '../../../apps/components/public/geo/shapes/';
const read = (file: string) => JSON.parse(readFileSync(new URL(shapes + file, import.meta.url), 'utf8'));
const states = decodeGeometry({ topology: read('national.topojson'), object: 'states', level: 'state' });

describe('metros', () => {
  it('have unique ids that never read as a state', () => {
    expect(new Set(METROS.map(m => m.id)).size).toBe(METROS.length);
    for (const m of METROS) {
      expect(m.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(stateFips(m.id)).toBeUndefined();
      expect(metroById(m.id)).toBe(m);
    }
  });

  it('frame their anchor city inside one state-sized view', () => {
    const newYork = US_CITIES.find(c => c.name === 'New York')!;
    const [x0, y0, x1, y1] = metroById('new-york')!.bounds;
    expect(newYork.x).toBeGreaterThan(x0);
    expect(newYork.x).toBeLessThan(x1);
    expect(newYork.y).toBeGreaterThan(y0);
    expect(newYork.y).toBeLessThan(y1);
    for (const m of METROS) {
      const [a0, b0, a1, b1] = m.bounds;
      // Between 40 and 200 km across: closer than any state view, wider than a city.
      expect(Math.max(a1 - a0, b1 - b0)).toBeGreaterThan(40_000);
      expect(Math.max(a1 - a0, b1 - b0)).toBeLessThan(200_000);
    }
  });

  it('uses the custom frame for detail without changing other maps or state focus', () => {
    const preset = metroById('chicago')!;
    const view = metroView('chicago', [653000, 503000, 663000, 513000])!;
    expect(view.id).toBe('chicago');
    expect(view.bounds).toEqual([653000, 503000, 663000, 513000]);
    expect(metroStates(view, states.stateBounds)).toEqual(['17']);
    expect(metroStates(preset, states.stateBounds)).toContain('18');
    expect(metroView('IL', view.bounds)).toBeUndefined();
    expect(metroView('chicago')).toBe(preset);
    expect(metroView('chicago', [1, 0, 1, 1])).toBe(preset);
    expect(metroView('chicago', [0, 0, Infinity, 1])).toBe(preset);
  });

  it('load detail for every state the frame overlaps', () => {
    expect(metroStates(metroById('new-york')!, states.stateBounds)).toEqual(expect.arrayContaining(['34', '36']));
    expect(metroStates(metroById('washington')!, states.stateBounds)).toEqual(expect.arrayContaining(['11', '24', '51']));
    expect(metroStates(metroById('houston')!, states.stateBounds)).toEqual(['48']);
    for (const m of METROS) expect(metroStates(m, states.stateBounds).length).toBeGreaterThan(0);
  });
});
