import { expect, it } from 'vitest';
import { arrange, dropAt, fitFloat, initialTree, move, resolveLimits } from '../src/paneLayout.ts';

const size = { width: 810, height: 510 };
const three = resolveLimits({ maxPanes: 3 });
const tree = initialTree(['a', 'b', 'c'], {
  direction: 'row', ratio: 0.6, first: 'a',
  second: { direction: 'column', first: 'b', second: 'c' },
}, three);

it('collapses empty splits and can separate a tab from its own group', () => {
  const joined = move(tree, 'b', 'a', 'tab');
  const { groups, dividers } = arrange(joined, size);
  expect(groups[0]).toMatchObject({ tabs: ['a', 'b'], active: 'b', width: 480 });
  expect(groups[1]).toMatchObject({ tabs: ['c'], height: size.height });
  expect(dividers).toHaveLength(1);
  expect(move(joined, 'a', 'b', 'tab')).toBe(joined);
  for (const placement of ['left', 'right', 'above', 'below'] as const) {
    const { groups, dividers } = arrange(move(joined, 'b', 'a', placement, three), size);
    expect(groups.map(g => g.active)).toEqual(placement === 'left' || placement === 'above'
      ? ['b', 'a', 'c'] : ['a', 'b', 'c']);
    expect(dividers[1].node.direction).toBe(placement === 'left' || placement === 'right' ? 'row' : 'column');
  }
});

it('reserves space for nested groups, including when the container shrinks', () => {
  const nested = move(tree, 'c', 'b', 'left', three);
  const { groups } = arrange(nested, { width: 560, height: 400 });
  expect(groups.map(g => g.width)).toEqual([276, 132, 132]);
  const small = arrange(nested, { width: 230, height: 200 });
  expect(small.groups.every(g => g.width > 0 && g.left + g.width <= 230)).toBe(true);
});

it('reclaims space for a floating view without losing its original position', () => {
  expect(arrange(tree, size, 'a').groups[0]).toMatchObject({ width: 810, active: 'b' });
  const joined = move(tree, 'b', 'a', 'tab');
  expect(arrange(joined, size, 'b').groups[0].active).toBe('a');
  expect(arrange(joined, size).groups[0].active).toBe('b');
  expect(fitFloat({ left: 700, top: -10, width: 240, height: 900 }, size))
    .toEqual({ left: 570, top: 0, width: 240, height: 510 });
});

it('distinguishes center and edge drops and ignores invalid targets', () => {
  const { groups } = arrange(tree, size);
  expect(dropAt(tree, groups, 'a', 650, 120)).toMatchObject({ target: 'b', placement: 'tab' });
  expect(dropAt(tree, groups, 'a', 650, 505, three)).toMatchObject({ target: 'c', placement: 'below' });
  expect(dropAt(tree, groups, 'a', 650, 505)).toMatchObject({ target: 'c', placement: 'tab' });
  expect(dropAt(tree, groups, 'a', 485, 120)).toBeUndefined();
  expect(dropAt(tree, groups, 'a', 10, 120)).toBeUndefined();
});

it('rejects invalid initial layouts', () => {
  expect(() => initialTree(['a', 'a'])).toThrow(/unique/);
  expect(() => initialTree(['a', 'b'], 'a')).toThrow(/missing/);
  expect(() => initialTree(['a'], { tabs: ['a', 'a'] })).toThrow(/unique/);
  expect(() => initialTree(['a'], { tabs: ['a'], active: 'b' })).toThrow(/active/);
  expect(() => initialTree(['a', 'b'], { direction: 'row', first: 'a', second: 'b', ratio: 1 })).toThrow(/ratio/);
});

it('defaults to two docked panes and groups extra views, including the docking slot', () => {
  const layout = initialTree(['a', 'b', 'c', 'd']);
  expect(arrange(layout, size).groups.map(g => g.tabs)).toEqual([['a'], ['b', 'c', 'd']]);
  const { groups } = arrange(layout, size, 'a');
  expect(groups).toHaveLength(1);
  expect(dropAt(layout, groups, 'c', 10, 250)).toBeUndefined();
  expect(move(layout, 'c', 'b', 'left')).toBe(layout);
  const moved = move(layout, 'c', 'b', 'left', three);
  expect(arrange(moved, size).groups.map(g => g.tabs)).toEqual([['a'], ['c'], ['b', 'd']]);
});

it('checks nesting independently of the number of available panes', () => {
  const four = resolveLimits({ maxPanes: 4, maxDepth: 2 });
  const layout = initialTree(['a', 'b', 'c', 'd'], {
    direction: 'row', first: 'a', second: { direction: 'column', first: 'b', second: { tabs: ['c', 'd'] } },
  }, four);
  expect(move(layout, 'd', 'b', 'above', four)).toBe(layout);
  expect(arrange(move(layout, 'd', 'a', 'above', four), size).groups).toHaveLength(4);
  expect(() => initialTree(['a', 'b', 'c', 'd'], layout, resolveLimits({ maxPanes: 4, maxDepth: 1 })))
    .toThrow(/limits/);
});

it('checks author limits on startup and when regrouping or reordering', () => {
  const fixed = resolveLimits({ splits: ['vertical'], tabs: [] });
  const layout = initialTree(['a', 'b'], undefined, fixed);
  expect(move(layout, 'a', 'b', 'tab', fixed)).toBe(layout);
  expect(move(layout, 'a', 'b', 'above', fixed)).toBe(layout);
  expect(arrange(move(layout, 'a', 'b', 'right', fixed), size).groups.map(g => g.active)).toEqual(['b', 'a']);
  expect(() => initialTree(['a', 'b'], { direction: 'column', first: 'a', second: 'b' }, fixed)).toThrow(/limits/);
  expect(() => initialTree(['a', 'b'], { tabs: ['a', 'b'] }, fixed)).toThrow(/limits/);
  expect(() => initialTree(['a', 'b', 'c'], undefined, fixed)).toThrow(/slots/);
  expect(() => resolveLimits({ maxPanes: 0 })).toThrow(/maxPanes/);
  expect(initialTree(['a', 'b'], undefined, resolveLimits({ splits: [] }))).toMatchObject({ tabs: ['a', 'b'] });
});
