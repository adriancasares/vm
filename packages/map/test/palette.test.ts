import { describe, expect, it } from 'vitest';
import { definePalette, LUT_STEPS, mix, partisan, rgb } from '../src/palette.ts';

describe('palette', () => {
  it('returns named stops exactly', () => {
    expect(partisan.band('dem', 'tilt')).toEqual(rgb('#afbacd'));
    expect(partisan.band('rep', 'solid')).toEqual(rgb('#a32624'));
    expect(partisan.at('dem', 1 / 3)).toEqual(rgb('#668fd9'));
    expect(partisan.at('dem', 1)).toEqual(rgb('#174086'));
  });

  it('blends between stops and clamps', () => {
    const mid = partisan.at('dem', 0.5); // halfway lean → likely
    expect(mid).toEqual(mix(rgb('#668fd9'), rgb('#3166bb'), 0.5));
    expect(partisan.at('dem', -1)).toEqual(partisan.at('dem', 0));
    expect(partisan.at('dem', 5)).toEqual(partisan.at('dem', 1));
    expect(partisan.at('dem', NaN)).toEqual(partisan.at('dem', 0));
  });

  it('builds a lookup table over the band', () => {
    const lut = partisan.lut('rep');
    expect(lut.length).toBe(LUT_STEPS * 3);
    expect(Array.from(lut.subarray(0, 3))).toEqual(partisan.at('rep', 0));
    expect(Array.from(lut.subarray(-3))).toEqual(partisan.at('rep', 1));
    expect(partisan.lut('rep')).toBe(lut);
  });

  it('accepts custom hues and rejects unknown ones', () => {
    const p = definePalette({
      neutral: '#ccc',
      missing: [220, 220, 220],
      hues: { yes: { tilt: '#cfe8cf', lean: '#8fc98f', likely: '#4f9f4f', solid: '#1f6f1f' } },
    });
    expect(p.hues).toEqual(['yes']);
    expect(p.neutral).toEqual([204, 204, 204]);
    expect(() => p.at('no' as 'yes', 0)).toThrow(/no hue "no"/);
    expect(() => rgb('red')).toThrow(/Unsupported color/);
  });
});
