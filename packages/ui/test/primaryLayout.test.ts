import { expect, it } from 'vitest';
import { dockBoxes, dropPosition, dropZones, initialDocks, placements, relocate } from '../src/primaryLayout.ts';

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
  const sides = relocate(relocate(start, 'right', 'controls', 'left'), 'right', 'notes', 'bottom');
  const docks = relocate(sides, 'right', 'legend', 'middle');
  const a = dockBoxes(docks, size, {});
  const b = dockBoxes(docks, size, { left: 0.33 });
  expect(a.handles).toHaveLength(3);
  expect(a.boxes.right).toEqual(b.boxes.right);
  expect(b.boxes.middle!.width).toBeLessThan(a.boxes.middle!.width);
  expect(a.boxes.bottom!.top).toBe(a.boxes.middle!.height + 10);
  const small = dockBoxes(docks, { width: 320, height: 200 }, { left: 0.65, right: 0.5 });
  expect(small.boxes.middle!.width).toBeCloseTo(100);
  expect(small.boxes.middle!.left + small.boxes.middle!.width + 10).toBeCloseTo(small.boxes.right!.left);
});

it('centers five compact targets and ignores drops outside the picker', () => {
  for (const bounds of [size, { width: 320, height: 510 }]) {
    const overlay = dropZones(bounds);
    const { picker, zones } = overlay;
    expect(picker.width).toBeLessThan(bounds.width);
    expect(picker.height).toBeLessThan(bounds.height / 2);
    expect(picker.left * 2 + picker.width).toBe(bounds.width);
    expect(picker.top * 2 + picker.height).toBe(bounds.height);
    expect(Object.keys(zones)).toEqual(['left', 'middle', 'right', 'bottom', 'pip']);
    for (const place of placements) {
      const { left, top, width, height } = zones[place];
      expect(dropPosition(picker.left + left + width / 2, picker.top + top + height / 2, overlay)).toBe(place);
    }
    expect(dropPosition(picker.left - 1, bounds.height / 2, overlay)).toBeUndefined();
    expect(dropPosition(bounds.width / 2, picker.top + picker.height + 1, overlay)).toBeUndefined();
    expect(dropPosition(bounds.width, 0, overlay)).toBeUndefined();
  }
});

it('collapses empty columns and lets the bottom fill the last available space', () => {
  const sides = relocate(start, 'right', 'notes', 'left');
  const { boxes, handles } = dockBoxes(sides, size, {});
  expect(boxes.middle).toBeUndefined();
  expect(handles).toHaveLength(1);
  expect(boxes.left!.width + 10 + boxes.right!.width).toBe(size.width);
  expect(dockBoxes(start, size, {}).boxes.right!.width).toBe(size.width);
  const pair = initialDocks([{ id: 'a' }, { id: 'b' }], ['bottom', 'pip']);
  expect(dockBoxes(pair, size, {})).toEqual({ boxes: { bottom: { ...size, top: 0, left: 0 } }, handles: [] });
});
