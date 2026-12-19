import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ElectoralBar, Legend, SeatsBar } from '../src/index.ts';

it('pairs labels with swatches and formats numeric values', () => {
  const html = render(<Legend scale={{ domain: [0.01, 0.5], colors: ['red', 'blue'] }} format={v => Math.round(v * 100) + '%'} />);
  expect(html).toMatch(/background-color:red.*1%.*background-color:blue.*50%/);
  expect(() => render(<Legend scale={{ domain: ['A'], colors: [] }} />)).toThrow(/one color/);
});

it('shows a majority and any unassigned votes for even and odd totals', () => {
  const votes = render(<ElectoralBar dem={226} rep={306} />);
  expect(votes).toContain('Electoral votes');
  expect(votes).toContain('270</b> to win');
  expect(votes).toContain('6 unassigned');
  const seats = render(<SeatsBar dem={218} rep={217} total={435} />);
  expect(seats).toContain('218</b> to win');
  expect(seats).not.toContain('unassigned');
});

it('rejects impossible counts', () => {
  expect(() => render(<ElectoralBar dem={270} rep={269} />)).toThrow(/Seat counts/);
  expect(() => render(<SeatsBar dem={0} rep={0} total={0} />)).toThrow(/Seat counts/);
});
