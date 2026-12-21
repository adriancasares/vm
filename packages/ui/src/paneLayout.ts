// A string names one Pane.Item. Rows run left to right, columns top to bottom.
export type PaneLayout = string | { tabs: readonly string[]; active?: string } | {
  direction: 'row' | 'column';
  ratio?: number;
  first: PaneLayout;
  second: PaneLayout;
};

type Orientation = 'vertical' | 'horizontal';
export interface PaneLimits {
  /** Includes the docking slot of a floating view. Defaults to two. */
  maxPanes?: number;
  /** Splits along any path from root to leaf. Defaults to two. */
  maxDepth?: number;
  /** Divider orientations, in order of preference. An empty list disables splitting. */
  splits?: readonly Orientation[];
  /** Tab list orientations, in order of preference. An empty list disables grouping. */
  tabs?: readonly Orientation[];
  pictureInPicture?: boolean;
}

export function resolveLimits({
  maxPanes = 2, maxDepth = 2, splits = ['vertical', 'horizontal'],
  tabs = ['vertical', 'horizontal'], pictureInPicture = true,
}: PaneLimits = {}) {
  if (!Number.isSafeInteger(maxPanes) || maxPanes < 1 || !Number.isSafeInteger(maxDepth) || maxDepth < 0) {
    throw new Error('Pane needs a positive integer maxPanes and nonnegative integer maxDepth.');
  }
  return { maxPanes, maxDepth, splits, tabs, pictureInPicture };
}

export type Folder = { tabs: readonly string[]; active: string };
export type Split = { direction: 'row' | 'column'; ratio: number; first: Tree; second: Tree };
export type Tree = Folder | Split;
export type Placement = 'left' | 'right' | 'above' | 'below' | 'tab';
export type Size = { width: number; height: number };
export type Box = Size & { left: number; top: number };

const single = (id: string): Folder => ({ tabs: [id], active: id });
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// Validate the entire proposed layout after collapsing the source. Moving the
// last tab out of a pane can free a slot even at the limit.
function allowed(tree: Tree, limits: Required<PaneLimits>) {
  let panes = 0;
  function visit(node: Tree, depth: number): boolean {
    if ('tabs' in node) return ++panes <= limits.maxPanes && (node.tabs.length === 1 || limits.tabs.length > 0);
    return depth < limits.maxDepth && limits.splits.includes(node.direction === 'row' ? 'vertical' : 'horizontal')
      && visit(node.first, depth + 1) && visit(node.second, depth + 1);
  }
  return visit(tree, 0);
}

export function initialTree(ids: string[], layout?: PaneLayout, limits = resolveLimits()): Tree {
  if (!ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length) {
    throw new Error('Pane requires one or more items with unique, nonempty IDs.');
  }
  if (layout === undefined) {
    const count = limits.splits.length ? Math.min(ids.length, limits.maxPanes, 2 ** limits.maxDepth) : 1;
    if (count < ids.length && !limits.tabs.length) {
      throw new Error('Pane needs more slots or tabs enabled to show every item.');
    }
    const direction = limits.splits[0] === 'vertical' ? 'row' : 'column';
    function divide(start: number, end: number): Tree {
      if (end - start === 1) return { tabs: ids.slice(start, end === count ? undefined : end), active: ids[start] };
      const half = Math.ceil((end - start) / 2);
      return { direction, ratio: half / (end - start),
        first: divide(start, start + half), second: divide(start + half, end) };
    }
    return divide(0, count);
  }

  const unused = new Set(ids);
  function build(node: PaneLayout): Tree {
    if (typeof node === 'string') node = single(node);
    if ('tabs' in node) {
      const { tabs, active = tabs[0] } = node;
      if (!tabs.includes(active) || tabs.some(id => !unused.delete(id))) {
        throw new Error('Each Pane tab must name a unique item and active must be one of its tabs.');
      }
      return { tabs, active };
    }
    const { direction, ratio = 0.5, first, second } = node;
    if (!(ratio > 0 && ratio < 1)) throw new Error('Pane split ratio must be between 0 and 1.');
    return { direction, ratio, first: build(first), second: build(second) };
  }
  const tree = build(layout);
  if (unused.size) throw new Error('Pane layout is missing ' + [...unused].join(', '));
  if (!allowed(tree, limits)) throw new Error('Pane defaultLayout exceeds the configured split or tab limits.');
  return tree;
}

export function replace(tree: Tree, node: Tree, next: Tree): Tree {
  if (tree === node) return next;
  if ('tabs' in tree) return tree;
  const first = replace(tree.first, node, next);
  const second = replace(tree.second, node, next);
  return first === tree.first && second === tree.second ? tree : { ...tree, first, second };
}

export function folderOf(tree: Tree, id: string): Folder | undefined {
  if ('tabs' in tree) return tree.tabs.includes(id) ? tree : undefined;
  return folderOf(tree.first, id) ?? folderOf(tree.second, id);
}

// Collapse an empty branch, preserving ratios everywhere else.
function without(tree: Tree, id: string): Tree | undefined {
  if ('tabs' in tree) {
    if (!tree.tabs.includes(id)) return tree;
    const tabs = tree.tabs.filter(tab => tab !== id);
    return tabs.length ? { tabs, active: tree.active === id ? tabs[0] : tree.active } : undefined;
  }
  const first = without(tree.first, id);
  const second = without(tree.second, id);
  if (!first || !second) return first ?? second;
  return first === tree.first && second === tree.second ? tree : { ...tree, first, second };
}

export function rotate(tree: Tree, node: Split, limits: Required<PaneLimits>) {
  const next = replace(tree, node, { ...node, direction: node.direction === 'row' ? 'column' : 'row' });
  return allowed(next, limits) ? next : tree;
}

export function move(tree: Tree, id: string, target: string, placement: Placement, limits = resolveLimits()): Tree {
  const source = folderOf(tree, id);
  if (!source || id === target || (placement === 'tab' && source.tabs.includes(target))) return tree;
  const rest = without(tree, id);
  const folder = rest && folderOf(rest, target);
  if (!rest || !folder) return tree;
  if (placement === 'tab') {
    return limits.tabs.length ? replace(rest, folder, { tabs: [...folder.tabs, id], active: id }) : tree;
  }
  const before = placement === 'left' || placement === 'above';
  const next = replace(rest, folder, {
    direction: placement === 'left' || placement === 'right' ? 'row' : 'column', ratio: 0.5,
    first: before ? single(id) : folder, second: before ? folder : single(id),
  });
  return allowed(next, limits) ? next : tree;
}

const gap = 10;
export type Group = Box & Folder & { node: Folder; parent?: Split };
export type Divider = Box & { node: Split; span: number; offset: number; min: number; max: number };

// Keep the floating item in the tree for docking. Its neighbors temporarily
// take its space. All positions refer to one parent so moving never remounts content.
export function arrange(tree: Tree, size: Size, floating?: string) {
  const groups: Group[] = [];
  const dividers: Divider[] = [];
  const minimum = new Map<Tree, Size>();
  function measure(node: Tree): Size {
    let size: Size;
    if ('tabs' in node) {
      size = node.tabs.length === 1 && node.active === floating
        ? { width: 0, height: 0 } : { width: 132, height: 80 };
    } else {
      const a = measure(node.first);
      const b = measure(node.second);
      if (!a.width || !b.width) size = a.width ? a : b;
      else size = node.direction === 'row'
        ? { width: a.width + gap + b.width, height: Math.max(a.height, b.height) }
        : { width: Math.max(a.width, b.width), height: a.height + gap + b.height };
    }
    minimum.set(node, size);
    return size;
  }
  function place(node: Tree, box: Box, parent?: Split) {
    if ('tabs' in node) {
      const tabs = node.tabs.filter(id => id !== floating);
      groups.push({ ...box, node, parent, tabs, active: node.active === floating ? tabs[0] : node.active });
      return;
    }
    const row = node.direction === 'row';
    const axis = row ? 'width' : 'height';
    const origin = row ? 'left' : 'top';
    const a = minimum.get(node.first)![axis];
    const b = minimum.get(node.second)![axis];
    if (!a || !b) return place(a ? node.first : node.second, box, parent);
    const gutter = Math.min(gap, box[axis] / 4);
    const span = box[axis] - gutter;
    const min = Math.min(a, span * a / (a + b));
    const max = Math.max(min, span - b);
    const offset = clamp(span * node.ratio, min, max);
    dividers.push({ ...box, node, span, offset, min, max, [origin]: box[origin] + offset, [axis]: gutter });
    place(node.first, { ...box, [axis]: offset }, node);
    place(node.second, { ...box, [origin]: box[origin] + offset + gutter, [axis]: span - offset }, node);
  }
  measure(tree);
  place(tree, { ...size, left: 0, top: 0 });
  return { groups, dividers };
}

export function fitFloat(box: Box, size: Size): Box {
  const width = Math.min(size.width, Math.max(180, box.width));
  const height = Math.min(size.height, Math.max(110, box.height));
  return { width, height, left: clamp(box.left, 0, size.width - width), top: clamp(box.top, 0, size.height - height) };
}

export function dropAt(tree: Tree, groups: Group[], id: string, x: number, y: number, limits = resolveLimits()) {
  const group = groups.find(g => x >= g.left && x <= g.left + g.width && y >= g.top && y <= g.top + g.height);
  const target = group?.tabs.find(tab => tab !== id);
  if (!group || !target) return;
  const dx = (x - group.left) / group.width - 0.5;
  const dy = (y - group.top) / group.height - 0.5;
  const placement: Placement = Math.max(Math.abs(dx), Math.abs(dy)) < 0.25 ? 'tab'
    : Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'above' : 'below');
  const next = move(tree, id, target, placement, limits);
  if (next !== tree) return { group, target, placement, next };
  // A full workspace can still accept a tab along a blocked split edge.
  if (placement !== 'tab') {
    const grouped = move(tree, id, target, 'tab', limits);
    if (grouped !== tree) return { group, target, placement: 'tab' as const, next: grouped };
  }
}
