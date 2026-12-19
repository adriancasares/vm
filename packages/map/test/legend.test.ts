import { expect, it } from 'vitest';
import { marginColor, marginLegend } from '../src/color.ts';
import { partisan } from '../src/palette.ts';

it('includes every band, ties and missing units in Fill color order', () => {
  const { domain, colors } = marginLegend();
  const color = marginColor({ palette: partisan });
  const samples = [-0.15, -0.05, -0.01, -0.005, 0, 0.005, 0.01, 0.05, 0.15, NaN];
  expect(colors).toEqual(samples.map(m => `rgb(${color(m).slice(0, 3).join(',')})`));
  expect(domain).toEqual([
    'R 15+', 'R 5–<15', 'R 1–<5', 'R <1', 'Tie', 'D <1', 'D 1–<5', 'D 5–<15', 'D 15+', 'No data',
  ]);
});

it('respects custom cutoffs and abbreviations', () => {
  const { domain, colors } = marginLegend({
    cutoffs: [0.005, 0.025, 0.07], hues: ['ind', 'rep'], labels: ['I', 'R'], showMissing: false,
  });
  expect(domain).toHaveLength(9);
  expect(domain.at(-1)).toBe('I 7+');
  expect(colors.at(-1)).toBe(partisan.css('ind', 1));
});
