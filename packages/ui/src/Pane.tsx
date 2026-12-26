import {
  Children, isValidElement, useId, useLayoutEffect, useRef, useState,
  type CSSProperties, type ReactNode,
} from 'react';
import {
  arrange, clamp, dropAt, fitFloat, folderOf, initialTree, move, replace, resolveLimits, rotate,
  type Box, type Group, type PaneLayout, type PaneLimits, type Placement, type Tree,
} from './paneLayout.ts';
import { PrimaryPane } from './PrimaryPane.tsx';
import type { PanePosition } from './primaryLayout.ts';
import { colors, typography } from './theme.ts';
import {
  adjustFloat, arrow, bar, button, defaultFloat, edge, FloatHandle, Icon, nextTab, PaneGrip, paneStyles, reorder, shadow, SplitHandle, usePaneSurface,
} from './paneControls.tsx';

export interface PaneItemProps {
  id: string;
  title: string;
  /** Starting dock in a primary workspace. */
  defaultPosition?: PanePosition;
  children: ReactNode;
}

export type PaneProps = {
  /** One Pane.Item per independent view. */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
} & ({
  primary: string;
  /** Permitted destinations in addition to the middle. */
  positions?: readonly PanePosition[];
  defaultLayout?: never;
  limits?: never;
} | {
  primary?: never;
  positions?: never;
  defaultLayout?: PaneLayout;
  limits?: PaneLimits;
});

function Item({ children }: PaneItemProps) {
  return children;
}

export function Pane({ children, primary, positions, defaultLayout, limits, className, style }: PaneProps) {
  const items: PaneItemProps[] = [];
  Children.forEach(children, child => {
    if (child == null) return;
    if (!isValidElement<PaneItemProps>(child) || child.type !== Item) throw new Error('Pane expects Pane.Item children.');
    items.push(child.props);
  });
  if (!items.length) throw new Error('Pane needs at least one item.');
  const key = JSON.stringify([primary, ...items.map(item => item.id).sort()]);
  return <div className={className} style={{ height: '100%', minHeight: 0, minWidth: 0, ...style }}>
    {/* A new set of views starts a new workspace. Content changes keep the current arrangement. */}
    {primary === undefined && (limits || defaultLayout !== undefined)
      ? <Workspace key={key} items={items} defaultLayout={defaultLayout} limits={resolveLimits(limits)} />
      : <PrimaryPane key={key} primary={primary ?? items[0].id} items={items} positions={positions} />}
  </div>;
}
Pane.Item = Item;

const actions = { left: 'Split left', right: 'Split right', above: 'Split above', below: 'Split below', tab: 'Group as tabs' };
type Floating = Box & { id: string };

function Workspace({ items, defaultLayout, limits }: {
  items: PaneItemProps[];
  defaultLayout?: PaneLayout;
  limits: Required<PaneLimits>;
}) {
  const initial = () => initialTree(items.map(item => item.id), defaultLayout, limits);
  const signature = JSON.stringify(limits);
  const [previousLimits, setPreviousLimits] = useState(signature);
  const [orientation, setOrientation] = useState(limits.tabs[0]);
  const [tree, setTree] = useState(initial);
  const [floating, setFloating] = useState<Floating>();
  const [menu, setMenu] = useState<{ id: string; trigger: HTMLButtonElement }>();
  const [preview, setPreview] = useState<{ box: Box; placement: Placement }>();
  const [dragBox, setDragBox] = useState<Box>();
  // Changing the author's limits resets the layout without unmounting the views.
  if (previousLimits !== signature) {
    setPreviousLimits(signature);
    setTree(initial());
    setOrientation(limits.tabs[0]);
    setFloating(undefined);
    setDragBox(undefined);
    setPreview(undefined);
    setMenu(undefined);
  }
  const { surface, root, size, moved, start, dragBadge } = usePaneSurface(signature, () => {
    setPreview(undefined);
    setDragBox(undefined);
  });
  const focus = useRef<string>(null);
  const prefix = useId();
  const tabId = (id: string) => prefix + '-tab-' + encodeURIComponent(id);
  const panelId = (id: string) => prefix + '-panel-' + encodeURIComponent(id);
  const title = (id: string) => items.find(item => item.id === id)!.title;

  useLayoutEffect(() => {
    if (focus.current) {
      const tab = root.current!.ownerDocument.getElementById(tabId(focus.current));
      tab?.focus({ preventScroll: true });
      tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      focus.current = null;
    }
  });

  function railWidth(group: Group) {
    return group.tabs.length > 1 && orientation === 'vertical' ? Math.min(136, group.width * 0.32) : 0;
  }
  const canFloat = limits.pictureInPicture && !floating && items.length > 1;
  const { groups, dividers } = arrange(tree, size, floating?.id);
  const pip = floating && fitFloat(dragBox ?? floating, size);
  const open = groups.find(g => g.active === menu?.id);

  function commit(next: Tree, id: string) {
    setTree(next);
    setMenu(undefined);
    focus.current = id;
  }

  function float(id: string) {
    setFloating({ id, ...defaultFloat(size) });
    commit(tree, id);
  }

  function dock(id: string) {
    const node = folderOf(tree, id)!;
    setFloating(undefined);
    commit(replace(tree, node, { ...node, active: id }), id);
  }

  function adjust(resize: boolean) {
    return adjustFloat(pip, size, resize, box => setFloating({ id: floating!.id, ...box }));
  }

  function header(group: Group, floatingBar = false) {
    const { active, tabs, left, top, width, node } = group;
    const rail = railWidth(group);
    const showFloat = floatingBar || (canFloat && width >= (tabs.length > 1 ? 260 : 170));
    const label = (floatingBar ? 'Dock ' : 'Picture in picture for ') + title(active);
    function activate(id: string) {
      commit(replace(tree, node, { ...node, active: id }), id);
    }
    function drag(id: string) {
      return start((_, __, x, y, done) => {
        const drop = dropAt(tree, groups, id, x, y, limits);
        if (!drop) return setPreview(undefined);
        if (done) return commit(drop.next, id);
        const box = arrange(drop.next, size, floating?.id).groups.find(g => g.active === id)!;
        setPreview({ box, placement: drop.placement });
      }, title(id), tabs.length > 1 ? index => {
        const ordered = reorder(tabs, id, index);
        // A floating tab still owns its original slot in the layout tree.
        const next = node.tabs.map(tab => tab === floating?.id ? tab : ordered.shift()!);
        commit(replace(tree, node, { tabs: next, active: id }), id);
      } : undefined);
    }
    const tools = <>
      {showFloat && <button type="button" data-pane-action="" style={button} title={label} aria-label={label}
        onClick={() => floatingBar ? dock(active) : float(active)}>
        <Icon name={floatingBar ? 'dock' : 'float'} />
      </button>}
      {!floatingBar && items.length > 1 && <button type="button" data-pane-action="" aria-label={'Arrange ' + title(active)}
        title="Arrange pane" aria-expanded={menu?.id === active} style={button}
        onClick={event => setMenu(menu?.id === active ? undefined : { id: active, trigger: event.currentTarget })}>
        <Icon name="more" />
      </button>}
    </>;
    if (tabs.length === 1) {
      if (items.length === 1) return null;
      return <PaneGrip key={active} box={group} floating={floatingBar} id={tabId(active)} panel={panelId(active)}
        title={title(active)} onKeyDown={floatingBar ? event => arrow(event, adjust(false)) : undefined}
        onPointerDown={floatingBar ? start((dx, dy, _x, _y, done) => {
          if (done) adjust(false)(dx, dy);
          else adjustFloat(pip, size, false, setDragBox)(dx, dy);
        }) : drag(active)}>{tools}</PaneGrip>;
    }
    return <div key={tabs[0]} style={{
      position: 'absolute', left, top, width, height: bar, zIndex: 1,
      display: 'flex', alignItems: 'center', gap: 2, padding: '0 4px', boxSizing: 'border-box',
      border: edge, borderRadius: '9px 9px 0 0', background: '#f6f8f7', overflow: 'hidden',
      ...(rail && { width: rail, height: group.height, flexDirection: 'column', padding: 4, borderRadius: '9px 0 0 9px' }),
    }}>
      <div role="tablist" aria-label="Pane tabs" aria-orientation={rail ? 'vertical' : 'horizontal'}
        style={{ display: 'flex', flex: 1, overflow: 'auto', scrollbarWidth: 'none',
          ...(rail && { width: '100%', flexDirection: 'column', gap: 3 }) }}>
        {tabs.map((id, index) => (
          <button key={id} data-pane-action="" type="button" role="tab" aria-selected={active === id} aria-controls={panelId(id)}
            id={tabId(id)} tabIndex={id === active ? 0 : -1} title={title(id)}
            style={{ ...button, justifyContent: 'start', touchAction: 'none', userSelect: 'none', cursor: 'grab',
              whiteSpace: 'nowrap', flex: rail ? 'none' : '0 1 auto',
              minWidth: 'min(52px, 100%)', maxWidth: '100%',
              color: active === id ? colors.ink : colors.muted, padding: '5px 8px 5px 4px', gap: 3,
              ...(active === id && { background: 'white', boxShadow: 'inset 0 0 0 1px ' + colors.line }) }}
            onClick={event => { if (!event.detail || !moved.current) activate(id); }}
            onKeyDown={event => {
              const next = nextTab(event, Boolean(rail), index, tabs.length);
              if (next !== undefined) activate(tabs[next]);
            }}
            onPointerDown={drag(id)}>
            {(rail >= 132 || (!rail && width >= 130 * tabs.length)) && <span style={{ display: 'flex', color: '#879790' }}><Icon name="grip" /></span>}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{title(id)}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center' }}>{tools}</div>
    </div>;
  }

  return <div {...surface}>
    {paneStyles}
    {groups.map(group => header(group))}
    {pip && floating && <>
      <div style={{ ...pip, position: 'absolute', zIndex: 2, boxShadow: shadow, borderRadius: 9 }} />
      {header({ ...pip, active: floating.id, tabs: [floating.id], node: folderOf(tree, floating.id)! }, true)}
      <FloatHandle pip={pip} start={start} resize={adjust(true)} />
    </>}
    {/* Keep the content under one stable parent even when the tabs move. */}
    {items.map(({ id, children }) => {
      const isFloating = floating?.id === id;
      const group = groups.find(g => g.active === id);
      const rail = group ? railWidth(group) : 0;
      const box = isFloating ? pip : group;
      const tabbed = group && group.tabs.length > 1;
      const headerHeight = tabbed && !rail ? bar : 0;
      return <div key={id} id={panelId(id)} role={tabbed ? 'tabpanel' : 'region'}
        aria-label={tabbed ? undefined : title(id)} aria-labelledby={tabbed ? tabId(id) : undefined} hidden={!box}
        style={box && { position: 'absolute', left: box.left, top: box.top + headerHeight, width: box.width,
          height: Math.max(0, box.height - headerHeight), zIndex: isFloating ? 3 : 0, contain: 'layout paint',
          boxSizing: 'border-box', borderRight: edge, borderBottom: edge, borderLeft: rail ? 0 : edge,
          borderTop: headerHeight ? 0 : edge, borderRadius: tabbed ? '0 0 9px 9px' : 9, background: 'white', overflow: 'auto',
          ...(rail && { left: box.left + rail, top: box.top, width: box.width - rail, height: box.height,
            borderRadius: '0 9px 9px 0' }) }}>
        {children}
      </div>;
    })}
    {dividers.map((divider, index) =>
      <SplitHandle key={index} row={divider.node.direction === 'row'} divider={divider} index={index} start={start}
        onResize={ratio => setTree(replace(tree, divider.node, { ...divider.node, ratio }))} />)}
    {menu && open && <Arrange trigger={menu.trigger} group={open} groups={groups} title={title} canFloat={canFloat}
      limits={limits} tree={tree} orientation={orientation}
      onTabs={() => {
        setOrientation(orientation === 'vertical' ? 'horizontal' : 'vertical');
        commit(tree, open.active);
      }}
      close={() => setMenu(undefined)} onActivate={id => commit(replace(tree, open.node, { ...open.node, active: id }), id)}
      onFloat={() => float(open.active)}
      onLayout={next => commit(next, open.active)}
      onReset={() => {
        const next = initial();
        setOrientation(limits.tabs[0]);
        setFloating(undefined);
        commit(next, folderOf(next, open.active)!.active);
      }} />}
    {dragBadge}
    {preview && <Preview {...preview} />}
  </div>;
}

function Preview({ box, placement }: { box: Box; placement: Placement }) {
  const { left, top, width, height } = box;
  return <div role="status" style={{
    position: 'absolute', zIndex: 6, pointerEvents: 'none', display: 'grid', placeItems: 'center',
    left, top, width, height,
    background: 'color-mix(in srgb, ' + colors.accent + ' 15%, transparent)',
    boxSizing: 'border-box', border: '2px solid ' + colors.accent, borderRadius: 9,
  }}>
    <span style={{ ...typography.caption, background: colors.accent, color: 'white', padding: '5px 9px', borderRadius: 5 }}>
      {actions[placement]}
    </span>
  </div>;
}

function Arrange({ trigger, group, groups, title, canFloat, close, onActivate, onFloat, onLayout,
  limits, tree, orientation, onTabs, onReset }: {
  limits: Required<PaneLimits>;
  tree: Tree;
  orientation: 'horizontal' | 'vertical';
  onTabs: () => void;
  trigger: HTMLButtonElement;
  onActivate: (id: string) => void;
  group: Group;
  groups: Group[];
  title: (id: string) => string;
  canFloat: boolean;
  close: () => void;
  onFloat: () => void;
  onLayout: (next: Tree) => void;
  onReset: () => void;
}) {
  const { active, parent } = group;
  const rotation = parent && rotate(tree, parent, limits);
  const options = (id: string) => (Object.keys(actions) as Placement[])
    .map(side => ({ side, next: move(tree, active, id, side, limits) }))
    .filter(option => option.next !== tree);
  const targets = groups.flatMap(g => g.active === active ? g.tabs.filter(id => id !== active).slice(0, 1) : [g.active])
    .filter(id => options(id).length);
  const [target, setTarget] = useState(targets.find(id => !group.tabs.includes(id)) ?? targets[0]);
  const moves = target ? options(target) : [];
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current!;
    const bounds = element.parentElement!.getBoundingClientRect();
    const anchor = trigger.getBoundingClientRect();
    const below = anchor.bottom - bounds.top + 4;
    const above = anchor.top - bounds.top - element.offsetHeight - 4;
    const top = below + element.offsetHeight > bounds.height && above >= 0 ? above : below;
    element.style.top = clamp(top, 0, bounds.height - element.offsetHeight) + 'px';
    element.style.left = clamp(anchor.right - bounds.left - element.offsetWidth, 0, bounds.width - element.offsetWidth) + 'px';
    const outside = (event: Event) => {
      if (!element.contains(event.target as Node) && !trigger.contains(event.target as Node)) close();
    };
    const doc = element.ownerDocument;
    doc.addEventListener('pointerdown', outside);
    doc.addEventListener('focusin', outside);
    return () => {
      doc.removeEventListener('pointerdown', outside);
      doc.removeEventListener('focusin', outside);
    };
  }, [close, group, trigger, target]);
  const action = { ...button, color: colors.ink };
  const select: CSSProperties = { font: 'inherit', border: edge, borderRadius: 5, padding: 6, minWidth: 0,
    width: '100%', background: 'white', color: colors.ink };
  return <div ref={panel} role="dialog" aria-label={'Arrange ' + title(active)}
    onKeyDown={event => { if (event.key === 'Escape') { close(); trigger.focus(); } }}
    style={{ ...typography.caption, position: 'absolute', zIndex: 5, width: 236, maxWidth: '100%',
      maxHeight: '100%', overflow: 'auto',
      boxSizing: 'border-box', background: 'white', border: edge, borderRadius: 9, boxShadow: shadow,
      display: 'grid', gap: 3, padding: 8 }}>
    {group.tabs.length > 1 && <label style={{ padding: 4 }}>
      Active tab
      <select value={active} onChange={event => onActivate(event.target.value)} style={select}>
        {group.tabs.map(id => <option key={id} value={id}>{title(id)}</option>)}
      </select>
    </label>}
    {group.tabs.length > 1 && limits.tabs.includes(orientation === 'vertical' ? 'horizontal' : 'vertical') &&
      <button type="button" data-pane-action="" style={action} onClick={onTabs}>
        {orientation === 'vertical' ? 'Use horizontal tabs' : 'Use vertical tabs'}
      </button>}
    {targets.length > 0 && <>
      <label style={{ display: 'grid', gap: 6, padding: 4, fontWeight: 500 }}>
        Move {title(active)} relative to
        <select autoFocus value={target} onChange={event => setTarget(event.target.value)}
          style={select}>
          {targets.map(id => <option key={id} value={id}>{title(id)}</option>)}
        </select>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, margin: 4 }}>
        {moves.map(({ side, next }) =>
          <button type="button" data-pane-action="" key={side}
            style={{ ...action, border: edge, gridColumn: side === 'tab' ? '1 / -1' : undefined }}
            onClick={() => onLayout(next)}>{actions[side]}</button>)}
      </div>
    </>}
    {parent && rotation && rotation !== tree && <button type="button" data-pane-action="" style={action}
      onClick={() => onLayout(rotation)}>{parent.direction === 'row' ? 'Stack vertically' : 'Place side by side'}</button>}
    {canFloat && <button type="button" data-pane-action="" style={action} onClick={onFloat}>
      <Icon name="float" /> Picture in picture
    </button>}
    <button type="button" autoFocus={!targets.length} data-pane-action="" style={button} onClick={onReset}>Reset layout</button>
  </div>;
}
