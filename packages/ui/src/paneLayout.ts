// A string names one Pane.Item. Rows run left to right, columns top to bottom.
export type PaneLayout = string | { tabs: readonly string[]; active?: string } | {
  direction: 'row' | 'column';
  ratio?: number;
  first: PaneLayout;
  second: PaneLayout;
};

export type Folder = { tabs: readonly string[]; active: string };
export type Split = { direction: 'row' | 'column'; ratio: number; first: Tree; second: Tree };
export type Tree = Folder | Split;
export type Placement = 'left' | 'right' | 'above' | 'below' | 'tab';
export type Size = { width: number; height: number };
export type Box = Size & { left: number; top: number };

const single = (id: string): Folder => ({ tabs: [id], active: id });
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export function initialTree(ids: string[], layout?: PaneLayout): Tree {
  if (!ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length) {
    throw new Error('Pane requires one or more items with unique, nonempty IDs.');
  }
  function row(items: string[]): Tree {
    if (items.length === 1) return single(items[0]);
    const half = Math.ceil(items.length / 2);
    return { direction: 'row', ratio: half / items.length, first: row(items.slice(0, half)), second: row(items.slice(half)) };
  }
  if (layout === undefined) return row(ids);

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

export function move(tree: Tree, id: string, target: string, placement: Placement): Tree {
  const source = folderOf(tree, id);
  if (!source || id === target || (placement === 'tab' && source.tabs.includes(target))) return tree;
  const rest = without(tree, id);
  const folder = rest && folderOf(rest, target);
  if (!rest || !folder) return tree;
  if (placement === 'tab') return replace(rest, folder, { tabs: [...folder.tabs, id], active: id });
  const before = placement === 'left' || placement === 'above';
  return replace(rest, folder, {
    direction: placement === 'left' || placement === 'right' ? 'row' : 'column', ratio: 0.5,
    first: before ? single(id) : folder, second: before ? folder : single(id),
  });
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

export function dropAt(groups: Group[], id: string, x: number, y: number) {
  const group = groups.find(g => x >= g.left && x <= g.left + g.width && y >= g.top && y <= g.top + g.height);
  const target = group?.tabs.find(tab => tab !== id);
  if (!group || !target) return;
  const dx = (x - group.left) / group.width - 0.5;
  const dy = (y - group.top) / group.height - 0.5;
  const placement: Placement = Math.max(Math.abs(dx), Math.abs(dy)) < 0.25 ? 'tab'
    : Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'above' : 'below');
  if (placement === 'tab' && group.tabs.includes(id)) return;
  return { group, target, placement };
}
