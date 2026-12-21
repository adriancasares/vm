import { clamp, type Box, type Divider, type Size } from './paneLayout.ts';

export type PanePosition = 'left' | 'right' | 'bottom' | 'pip';
export const placements: readonly PanePosition[] = ['left', 'right', 'bottom', 'pip'];
export type Dock = { ids: string[]; active: string };
export type Docks = Partial<Record<PanePosition, Dock>>;
type Edge = Exclude<PanePosition, 'pip'>;
export type Ratios = Partial<Record<Edge, number>>;
export const isSide = (place: PanePosition) => place === 'left' || place === 'right';

export function initialDocks(items: readonly { id: string; defaultPosition?: PanePosition }[], positions: readonly PanePosition[]) {
  if (!positions.length || positions.some(place => !placements.includes(place)) || new Set(positions).size !== positions.length) {
    throw new Error('Provide distinct Pane positions from left, right, bottom and pip.');
  }
  const docks: Docks = {};
  for (const { id, defaultPosition = positions[0] } of items) {
    if (!positions.includes(defaultPosition)) throw new Error('Position unavailable for pane ' + id);
    const dock = docks[defaultPosition] ??= { ids: [], active: id };
    dock.ids.push(id);
  }
  return docks;
}

// An occupied single-view destination trades just its displayed item for the
// incoming item. A side destination always opens the incoming item as a tab.
export function relocate(docks: Docks, from: PanePosition, id: string, to: PanePosition): Docks {
  const source = docks[from];
  if (from === to || !source?.ids.includes(id)) return docks;
  const target = docks[to];
  const swap = !isSide(to) && target?.active;
  const ids = source.ids.flatMap(item => item !== id ? [item] : swap ? [swap] : []);
  const next = { ...docks };
  if (ids.length) next[from] = { ids, active: source.active === id ? swap || ids[0] : source.active };
  else delete next[from];
  next[to] = {
    ids: swap && target ? target.ids.map(item => item === swap ? id : item) : [...(target?.ids ?? []), id],
    active: id,
  };
  return next;
}

type Handle = Omit<Divider, 'node'> & { edge: Edge };

// Place the bottom row first. Side widths are independent, so dragging one
// divider only borrows space from the primary view.
export function dockBoxes(docks: Docks, size: Size, ratios: Ratios) {
  const boxes: Partial<Record<Edge, Box>> = {};
  const handles: Handle[] = [];
  const { width, height } = size;
  let topHeight = height;
  if (docks.bottom) {
    const gap = Math.min(10, height / 4);
    const span = height - gap;
    const min = Math.min(100, span / 2);
    const max = span - min;
    const offset = clamp(span * (1 - (ratios.bottom ?? 0.38)), min, max);
    boxes.bottom = { left: 0, top: offset + gap, width, height: span - offset };
    handles.push({ edge: 'bottom', left: 0, top: offset, width, height: gap, span, min, max, offset });
    topHeight = offset;
  }

  const count = Number(!!docks.left) + Number(!!docks.right);
  const gap = Math.min(10, width / 8);
  const span = width - count * gap;
  const min = Math.min(148, span / (count + 1));
  const available = span - min;
  const preferred = count === 2 ? 0.28 : 0.39;
  let left = docks.left ? Math.max(min, span * (ratios.left ?? preferred)) : 0;
  let right = docks.right ? Math.max(min, span * (ratios.right ?? preferred)) : 0;
  if (left + right > available) {
    left = docks.left ? clamp(available * left / (left + right), min, available - (docks.right ? min : 0)) : 0;
    right = docks.right ? available - left : 0;
  }
  const main = { left: docks.left ? left + gap : 0, top: 0, width: span - left - right, height: topHeight };
  if (docks.left) {
    boxes.left = { left: 0, top: 0, width: left, height: topHeight };
    handles.push({ edge: 'left', left, top: 0, width: gap, height: topHeight, span, min, max: available - right, offset: left });
  }
  if (docks.right) {
    boxes.right = { left: width - right, top: 0, width: right, height: topHeight };
    handles.push({ edge: 'right', left: width - right - gap, top: 0, width: gap, height: topHeight,
      span, min: left + min, max: span - min, offset: span - right });
  }
  return { main, boxes, handles };
}

export function dropPosition(
  x: number, y: number, size: Size, boxes: Partial<Record<PanePosition, Box>>,
  from: PanePosition, positions: readonly PanePosition[],
): PanePosition | undefined {
  if (x < 0 || y < 0 || x > size.width || y > size.height) return;
  const contains = (box?: Box) => box && x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
  const side = Math.min(68, size.width * 0.18);
  const bottom = Math.min(68, size.height * 0.18);
  // Dragging a floating view is free movement until it reaches an edge.
  const edge = from === 'pip' ? 28 : side;
  let to: PanePosition | undefined;
  if (y >= size.height - (from === 'pip' ? 28 : bottom)) to = 'bottom';
  else if (x <= edge) to = 'left';
  else if (x >= size.width - edge) to = 'right';
  else if (from !== 'pip') {
    to = contains(boxes.pip) ? 'pip' : placements.find(place => contains(boxes[place])) ?? 'pip';
  }
  if (to && to !== from && positions.includes(to)) return to;
}
