import { clamp, type Box, type Divider, type Size } from './paneLayout.ts';

export const placements = ['left', 'middle', 'right', 'bottom', 'pip'] as const;
export type PanePosition = typeof placements[number];
export type Dock = { ids: string[]; active: string };
export type Docks = Partial<Record<PanePosition, Dock>>;
type Edge = 'left' | 'right' | 'bottom';
export type Ratios = Partial<Record<Edge, number>>;
export const single = (place: PanePosition) => place === 'bottom' || place === 'pip';

export function initialDocks(items: readonly { id: string; defaultPosition?: PanePosition }[], positions: readonly PanePosition[]) {
  if (!positions.length || positions.some(place => !placements.includes(place)) || new Set(positions).size !== positions.length) {
    throw new Error('Provide distinct Pane positions from left, middle, right, bottom and pip.');
  }
  const docks: Docks = {};
  for (const { id, defaultPosition = positions[0] } of items) {
    if (!positions.includes(defaultPosition)) throw new Error('Position unavailable for pane ' + id);
    const place = single(defaultPosition) && docks[defaultPosition]
      ? positions.find(p => !single(p) || !docks[p]) : defaultPosition;
    if (!place) throw new Error('Not enough Pane positions for these views.');
    const dock = docks[place] ??= { ids: [], active: id };
    dock.ids.push(id);
  }
  return docks;
}

export function relocate(docks: Docks, from: PanePosition, id: string, to: PanePosition): Docks {
  const source = docks[from];
  if (from === to || !source?.ids.includes(id)) return docks;
  const target = docks[to];
  const swap = single(to) && target?.active;
  const ids = source.ids.flatMap(item => item !== id ? [item] : swap ? [swap] : []);
  const next = { ...docks };
  if (ids.length) next[from] = { ids, active: source.active === id ? swap || ids[0] : source.active };
  else delete next[from];
  next[to] = { ids: swap ? [id] : [...(target?.ids ?? []), id], active: id };
  return next;
}

type Handle = Omit<Divider, 'node'> & { edge: Edge };

// Empty columns collapse. The middle column absorbs changes to either side.
export function dockBoxes(docks: Docks, size: Size, ratios: Ratios) {
  const boxes: DockBoxes = {};
  const handles: Handle[] = [];
  const { width, height } = size;
  const columns = (['left', 'middle', 'right'] as const).filter(place => docks[place]);
  let topHeight = height;
  if (docks.bottom && columns.length) {
    const gap = Math.min(10, height / 4);
    const span = height - gap;
    const min = Math.min(100, span / 2);
    const max = span - min;
    const offset = clamp(span * (1 - (ratios.bottom ?? 0.38)), min, max);
    boxes.bottom = { left: 0, top: offset + gap, width, height: span - offset };
    handles.push({ edge: 'bottom', left: 0, top: offset, width, height: gap, span, min, max, offset });
    topHeight = offset;
  } else if (docks.bottom) {
    boxes.bottom = { left: 0, top: 0, width, height };
  }
  if (!columns.length) return { boxes, handles };

  const gap = Math.min(10, width / 8);
  const span = width - (columns.length - 1) * gap;
  const min = Math.min(148, span / columns.length);
  const available = span - min;
  const preferred = columns.length === 3 ? 0.28 : docks.middle ? 0.39 : 0.5;
  // Without a middle column, only the left divider controls the pair.
  const hasLeft = columns.length > 1 && !!docks.left;
  const hasRight = !!docks.middle && !!docks.right;
  let left = hasLeft ? Math.max(min, span * (ratios.left ?? preferred)) : 0;
  let right = hasRight ? Math.max(min, span * (ratios.right ?? preferred)) : 0;
  if (left + right > available) {
    left = hasLeft ? clamp(available * left / (left + right), min, available - (hasRight ? min : 0)) : 0;
    right = hasRight ? available - left : 0;
  }
  const center = columns[Number(hasLeft)];
  boxes[center] = { left: hasLeft ? left + gap : 0, top: 0, width: span - left - right, height: topHeight };
  if (hasLeft) {
    boxes.left = { left: 0, top: 0, width: left, height: topHeight };
    handles.push({ edge: 'left', left, top: 0, width: gap, height: topHeight, span, min, max: available - right, offset: left });
  }
  if (hasRight) {
    boxes.right = { left: width - right, top: 0, width: right, height: topHeight };
    handles.push({ edge: 'right', left: width - right - gap, top: 0, width: gap, height: topHeight,
      span, min: left + min, max: span - min, offset: span - right });
  }
  return { boxes, handles };
}

type DockBoxes = Partial<Record<PanePosition, Box>>;

// The picker and its hit areas share the same local coordinates.
export function dropZones(size: Size) {
  const width = Math.min(384, Math.max(0, size.width - 32));
  const height = Math.min(152, Math.max(0, size.height - 24));
  const picker = { left: (size.width - width) / 2, top: (size.height - height) / 2, width, height };
  const third = width / 3;
  const row = height / 2;
  const zones: Record<PanePosition, Box> = {
    left: { left: 0, top: 0, width: third, height: row },
    middle: { left: third, top: 0, width: third, height: row },
    right: { left: 2 * third, top: 0, width: third, height: row },
    bottom: { left: 0, top: row, width: width / 2, height: row },
    pip: { left: width / 2, top: row, width: width / 2, height: row },
  };
  return { picker, zones };
}

export function dropPosition(x: number, y: number, { picker, zones }: ReturnType<typeof dropZones>) {
  const localX = x - picker.left;
  const localY = y - picker.top;
  return placements.find(place => {
    const box = zones[place];
    return localX >= box.left && localX < box.left + box.width && localY >= box.top && localY < box.top + box.height;
  });
}
