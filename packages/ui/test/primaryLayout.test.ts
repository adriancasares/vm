import { expect, it } from 'vitest';
import { dockBoxes, dropPosition, initialDocks, placements, relocate } from '../src/primaryLayout.ts';

const size = { width: 940, height: 540 };
const start = initialDocks(['controls', 'results', 'notes', 'legend'].map(id => ({ id })), ['right', 'left']);

it('moves only the dragged view, preserving the current selection of unrelated tabs', () => {
  const both = relocate(start, 'right', 'notes', 'left');
  expect(both.left).toEqual({ ids: ['notes'], active: 'notes' });
  expect(both.right).toEqual({ ids: ['controls', 'results', 'legend'], active: 'controls' });
  const grouped = relocate(both, 'right', 'controls', 'left');
  expect(grouped.left).toEqual({ ids: ['notes', 'controls'], active: 'controls' });
  expect(grouped.right?.active).toBe('results');
  expect(relocate(both, 'left', 'notes', 'right').left).toBeUndefined();
  expect(start.right?.ids).toHaveLength(4);
});

it('swaps one item at an occupied bottom or floating position', () => {
  const bottom = relocate(start, 'right', 'notes', 'bottom');
  const floating = relocate(bottom, 'right', 'results', 'pip');
  const swapped = relocate(floating, 'bottom', 'notes', 'pip');
  expect(swapped.bottom?.ids).toEqual(['results']);
  expect(swapped.pip?.ids).toEqual(['notes']);
  const again = relocate(swapped, 'right', 'controls', 'bottom');
  expect(again.right).toEqual({ ids: ['results', 'legend'], active: 'results' });
  expect(again.bottom?.ids).toEqual(['controls']);
});

it('fits two sides and a bottom row around the primary view, including after shrinking', () => {
  const docks = relocate(relocate(start, 'right', 'controls', 'left'), 'right', 'notes', 'bottom');
  const a = dockBoxes(docks, size, {});
  const b = dockBoxes(docks, size, { left: 0.33 });
  expect(a.handles).toHaveLength(3);
  expect(a.boxes.right).toEqual(b.boxes.right);
  expect(b.main.width).toBeLessThan(a.main.width);
  expect(a.boxes.bottom!.top).toBe(a.main.height + 10);
  const small = dockBoxes(docks, { width: 320, height: 200 }, { left: 0.65, right: 0.5 });
  expect(small.main.width).toBeCloseTo(100);
  expect(small.main.left + small.main.width + 10).toBeCloseTo(small.boxes.right!.left);
});

it('targets edges, existing docks and the center, respecting allowed positions', () => {
  const { boxes } = dockBoxes(start, size, {});
  const drop = (x: number, y: number) => dropPosition(x, y, size, boxes, 'right', placements);
  expect(drop(10, 150)).toBe('left');
  expect(drop(390, 520)).toBe('bottom');
  expect(drop(390, 250)).toBe('pip');
  expect(drop(810, 150)).toBeUndefined();
  expect(drop(-12, 100)).toBeUndefined();
  expect(dropPosition(10, 150, size, boxes, 'right', ['right', 'bottom'])).toBeUndefined();
  expect(dropPosition(820, 150, size, boxes, 'pip', placements)).toBeUndefined();
  expect(dropPosition(930, 150, size, boxes, 'pip', placements)).toBe('right');
});
