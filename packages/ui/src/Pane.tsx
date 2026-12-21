import {
  Children, isValidElement, useId, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent, type ReactNode,
} from 'react';
import {
  arrange, clamp, dropAt, fitFloat, folderOf, initialTree, move, replace,
  type Box, type Group, type PaneLayout, type Placement, type Split, type Tree,
} from './paneLayout.ts';
import { colors, typography } from './theme.ts';

export interface PaneItemProps {
  id: string;
  title: string;
  children: ReactNode;
}

export interface PaneProps {
  /** One Pane.Item per independent view. */
  children: ReactNode;
  defaultLayout?: PaneLayout;
  className?: string;
  style?: CSSProperties;
}

function Item({ children }: PaneItemProps) {
  return children;
}

export function Pane({ children, defaultLayout, className, style }: PaneProps) {
  const items: PaneItemProps[] = [];
  Children.forEach(children, child => {
    if (child == null) return;
    if (!isValidElement<PaneItemProps>(child) || child.type !== Item) throw new Error('Pane expects Pane.Item children.');
    items.push(child.props);
  });
  return <div className={className} style={{ height: '100%', minHeight: 0, minWidth: 0, ...style }}>
    {/* A new set of views starts a new layout. Prop updates keep the current arrangement. */}
    <Workspace key={JSON.stringify(items.map(item => item.id).sort())} items={items} defaultLayout={defaultLayout} />
  </div>;
}
Pane.Item = Item;

const bar = 38;
const button: CSSProperties = {
  ...typography.caption, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  cursor: 'pointer', border: 0, borderRadius: 5, background: 'transparent', padding: 6,
  color: colors.muted, fontWeight: 650, outlineOffset: -2,
};
const edge = '1px solid ' + colors.line;
const shadow = '0 10px 32px #152b2530, 0 2px 6px #152b2514';
const actions = { left: 'Split left', right: 'Split right', above: 'Split above', below: 'Split below', tab: 'Group as tabs' };
const icons = {
  float: 'M14 4H3v12h5 M10 10h7v6h-7z',
  dock: 'M3 3h14v14H3z M3 7h14 M8 7v10',
  more: 'M4 10h.5 M9.75 10h.5 M15.5 10h.5',
  grip: 'M8 5h.2 M12 5h.2 M8 10h.2 M12 10h.2 M8 15h.2 M12 15h.2',
  resize: 'M7 16l9-9 M12 16l4-4',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor"
    strokeWidth={name === 'more' || name === 'grip' ? 2.5 : 1.6} strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

type Drag = {
  x: number; y: number; pointer: number;
  update: (dx: number, dy: number, x: number, y: number, done: boolean) => void;
};
type Floating = Box & { id: string };

function Workspace({ items, defaultLayout }: { items: PaneItemProps[]; defaultLayout?: PaneLayout }) {
  const initial = () => initialTree(items.map(item => item.id), defaultLayout);
  const [tree, setTree] = useState(initial);
  const [floating, setFloating] = useState<Floating>();
  const [menu, setMenu] = useState<{ id: string; trigger: HTMLButtonElement }>();
  const [preview, setPreview] = useState<ReturnType<typeof dropAt>>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);
  const moved = useRef(false);
  const focus = useRef<string>(null);
  const prefix = useId();
  const tabId = (id: string) => prefix + '-tab-' + encodeURIComponent(id);
  const panelId = (id: string) => prefix + '-panel-' + encodeURIComponent(id);
  const title = (id: string) => items.find(item => item.id === id)!.title;

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (focus.current) {
      const tab = root.current!.ownerDocument.getElementById(tabId(focus.current));
      tab?.focus({ preventScroll: true });
      tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      focus.current = null;
    }
  });

  const { groups, dividers } = arrange(tree, size, floating?.id);
  const pip = floating && fitFloat(floating, size);
  const open = groups.find(g => g.active === menu?.id);

  function commit(next: Tree, id: string) {
    setTree(next);
    setMenu(undefined);
    focus.current = id;
  }

  function float(id: string) {
    const width = Math.min(380, size.width * 0.42);
    const height = Math.min(300, size.height * 0.46);
    setFloating({ id, width, height, left: size.width - width - 16, top: size.height - height - 16 });
    commit(tree, id);
  }

  function dock(id: string) {
    const node = folderOf(tree, id)!;
    setFloating(undefined);
    commit(replace(tree, node, { ...node, active: id }), id);
  }

  // Capture the geometry from pointer-down, so deltas don't accumulate across renders.
  function start(update: Drag['update']) {
    return (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || drag.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      moved.current = false;
      drag.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId, update };
    };
  }

  function cancel() {
    drag.current = null;
    setPreview(undefined);
  }

  function track(event: PointerEvent, done: boolean) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (moved.current || Math.hypot(dx, dy) >= 4) {
      moved.current = true;
      const bounds = root.current!.getBoundingClientRect();
      d.update(dx, dy, event.clientX - bounds.left, event.clientY - bounds.top, done);
    }
    if (done) cancel();
  }

  function adjustFloat(resize: boolean) {
    return (dx: number, dy: number) => {
      if (!pip || !floating) return;
      const { left, top, width, height } = pip;
      const next = resize
        ? { left, top, width: Math.min(size.width - left, width + dx), height: Math.min(size.height - top, height + dy) }
        : { left: left + dx, top: top + dy, width, height };
      setFloating({ id: floating.id, ...fitFloat(next, size) });
    };
  }

  function header(group: Group, floatingBar = false) {
    const { active, tabs, left, top, width, node } = group;
    const showFloat = floatingBar || (!floating && items.length > 1 && width >= (tabs.length > 1 ? 260 : 170));
    const label = (floatingBar ? 'Dock ' : 'Picture in picture for ') + title(active);
    function activate(id: string) {
      commit(replace(tree, node, { ...node, active: id }), id);
    }
    return <div key={tabs[0]} style={{
      position: 'absolute', left, top, width, height: bar, zIndex: floatingBar ? 3 : 1,
      display: 'flex', alignItems: 'center', gap: 2, padding: '0 4px', boxSizing: 'border-box',
      border: edge, borderRadius: '9px 9px 0 0', background: '#f6f8f7', overflow: 'hidden',
    }}>
      <div role="tablist" aria-label="Pane tabs" style={{ display: 'flex', flex: 1, overflowX: 'auto', scrollbarWidth: 'none' }}>
        {tabs.map((id, index) => (
          <button key={id} data-pane-action="" type="button" role="tab" aria-selected={active === id} aria-controls={panelId(id)}
            id={tabId(id)} tabIndex={id === active ? 0 : -1} title={title(id)}
            style={{ ...button, justifyContent: 'start', touchAction: 'none', userSelect: 'none', cursor: 'grab',
              whiteSpace: 'nowrap', flex: tabs.length === 1 ? 1 : '0 1 auto', minWidth: 'min(52px, 100%)', maxWidth: '100%',
              color: active === id ? colors.ink : colors.muted, padding: '5px 8px 5px 4px', gap: 3,
              ...(tabs.length > 1 && active === id && { background: 'white', boxShadow: 'inset 0 0 0 1px ' + colors.line }) }}
            onClick={event => { if (!floatingBar && (!event.detail || !moved.current)) activate(id); }}
            onKeyDown={event => {
              if (floatingBar) return arrow(event, adjustFloat(false));
              const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              activate(tabs[(next + tabs.length) % tabs.length]);
            }}
            onPointerDown={start(floatingBar ? adjustFloat(false) : (_, __, x, y, done) => {
              const drop = dropAt(groups, id, x, y);
              if (!done) setPreview(drop);
              else if (drop) commit(move(tree, id, drop.target, drop.placement), id);
            })}>
            {width >= 130 * tabs.length && <span style={{ display: 'flex', color: '#879790' }}><Icon name="grip" /></span>}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{title(id)}</span>
          </button>
        ))}
      </div>
      {showFloat && <button type="button" data-pane-action="" style={button} title={label} aria-label={label}
        onClick={() => floatingBar ? dock(active) : float(active)}>
        <Icon name={floatingBar ? 'dock' : 'float'} />
      </button>}
      {!floatingBar && items.length > 1 && <button type="button" data-pane-action="" aria-label={'Arrange ' + title(active)}
        title="Arrange pane" aria-expanded={menu?.id === active} style={button}
        onClick={event => setMenu(menu?.id === active ? undefined : { id: active, trigger: event.currentTarget })}>
        <Icon name="more" />
      </button>}
    </div>;
  }

  return <div ref={root} data-models-pane="" style={{
    position: 'relative', isolation: 'isolate', width: '100%', height: '100%', overflow: 'clip', color: colors.ink,
  }} onPointerMove={event => track(event, false)} onPointerUp={event => track(event, true)}
    onLostPointerCapture={cancel} onPointerCancel={cancel}
    onKeyDown={event => { if (event.key === 'Escape' && drag.current) cancel(); }}>
    <style>{`
      [data-models-pane] button[data-pane-action]:enabled:is(:hover,:focus-visible) { background-color: #e8eeeb !important; }
      [data-models-pane] > [role=separator]:is(:hover,:focus-visible) > span { background: ${colors.accent} !important; }
    `}</style>
    {groups.map(group => header(group))}
    {pip && floating && <>
      <div style={{ ...pip, position: 'absolute', zIndex: 2, boxShadow: shadow, borderRadius: 9 }} />
      {header({ ...pip, active: floating.id, tabs: [floating.id], node: folderOf(tree, floating.id)! }, true)}
      <button type="button" aria-label="Resize picture in picture" title="Resize picture in picture"
        onPointerDown={start(adjustFloat(true))} onKeyDown={event => arrow(event, adjustFloat(true))}
        style={{ ...button, position: 'absolute', zIndex: 4, left: pip.left + pip.width - 23,
          top: pip.top + pip.height - 23, background: 'white', padding: 2, cursor: 'nwse-resize', touchAction: 'none' }}>
        <Icon name="resize" />
      </button>
    </>}
    {/* Keep the content under one stable parent even when the tabs move. */}
    {items.map(({ id, children }) => {
      const isFloating = floating?.id === id;
      const box = isFloating ? pip : groups.find(group => group.active === id);
      return <div key={id} id={panelId(id)} role="tabpanel" aria-labelledby={tabId(id)} hidden={!box}
        style={box && { position: 'absolute', left: box.left, top: box.top + bar, width: box.width,
          height: Math.max(0, box.height - bar), zIndex: isFloating ? 3 : 0, contain: 'layout paint',
          boxSizing: 'border-box', border: edge, borderTop: 0, borderRadius: '0 0 9px 9px', background: 'white', overflow: 'auto' }}>
        {children}
      </div>;
    })}
    {dividers.map(({ node, offset, span, min, max, left, top, width, height }, index) => {
      const row = node.direction === 'row';
      const resize = (dx: number, dy: number) => {
        if (span) setTree(replace(tree, node, { ...node, ratio: clamp(offset + (row ? dx : dy), min, max) / span }));
      };
      const percent = (n: number) => span ? Math.round(100 * n / span) : 0;
      return <div key={index} role="separator" tabIndex={0} aria-label={'Resize split ' + (index + 1)}
        aria-orientation={row ? 'vertical' : 'horizontal'} aria-valuenow={percent(offset)}
        aria-valuemin={percent(min)} aria-valuemax={percent(max)}
        onPointerDown={start(resize)} onKeyDown={event => arrow(event, resize)}
        onDoubleClick={() => setTree(replace(tree, node, { ...node, ratio: 0.5 }))}
        style={{ position: 'absolute', left, top, width, height, cursor: row ? 'col-resize' : 'row-resize',
          display: 'grid', placeItems: 'center', touchAction: 'none', userSelect: 'none' }}>
        <span style={{ background: '#aab9b1', width: row ? 3 : 28, height: row ? 28 : 3, borderRadius: 4 }} />
      </div>;
    })}
    {menu && open && <Arrange trigger={menu.trigger} group={open} groups={groups} title={title} canFloat={!floating}
      close={() => setMenu(undefined)} onActivate={id => commit(replace(tree, open.node, { ...open.node, active: id }), id)}
      onFloat={() => float(open.active)}
      onMove={(target, placement) => commit(move(tree, open.active, target, placement), open.active)}
      onRotate={parent => commit(replace(tree, parent, { ...parent, direction: parent.direction === 'row' ? 'column' : 'row' }), open.active)}
      onReset={() => {
        const next = initial();
        setFloating(undefined);
        commit(next, folderOf(next, open.active)!.active);
      }} />}
    {preview && <Preview {...preview} />}
  </div>;
}

function arrow(event: React.KeyboardEvent, adjust: (dx: number, dy: number) => void) {
  const step = event.shiftKey ? 40 : 10;
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  if (!dx && !dy) return;
  event.preventDefault();
  adjust(dx, dy);
}

function Preview({ group, placement }: { group: Group; placement: Placement }) {
  const { left, top, width, height } = group;
  return <div style={{
    position: 'absolute', zIndex: 6, pointerEvents: 'none', display: 'grid', placeItems: 'center',
    left: placement === 'right' ? left + width / 2 : left, top: placement === 'below' ? top + height / 2 : top,
    width: placement === 'left' || placement === 'right' ? width / 2 : width,
    height: placement === 'above' || placement === 'below' ? height / 2 : height,
    background: 'color-mix(in srgb, ' + colors.accent + ' 15%, transparent)',
    boxSizing: 'border-box', border: '2px solid ' + colors.accent, borderRadius: 9,
  }}>
    <span style={{ ...typography.caption, background: colors.accent, color: 'white', padding: '5px 9px', borderRadius: 5 }}>
      {actions[placement]}
    </span>
  </div>;
}

function Arrange({ trigger, group, groups, title, canFloat, close, onActivate, onFloat, onMove, onRotate, onReset }: {
  trigger: HTMLButtonElement;
  onActivate: (id: string) => void;
  group: Group;
  groups: Group[];
  title: (id: string) => string;
  canFloat: boolean;
  close: () => void;
  onFloat: () => void;
  onMove: (id: string, placement: Placement) => void;
  onRotate: (node: Split) => void;
  onReset: () => void;
}) {
  const { active, parent } = group;
  const targets = groups.flatMap(g => g.active === active ? g.tabs.filter(id => id !== active).slice(0, 1) : [g.active]);
  const [target, setTarget] = useState(targets.find(id => !group.tabs.includes(id)) ?? targets[0]);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current!;
    element.style.top = Math.max(0, Math.min(group.top + bar, element.parentElement!.clientHeight - element.offsetHeight)) + 'px';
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
      left: Math.max(0, group.left + group.width - 236), maxHeight: '100%', overflow: 'auto',
      boxSizing: 'border-box', background: 'white', border: edge, borderRadius: 9, boxShadow: shadow,
      display: 'grid', gap: 3, padding: 8 }}>
    {group.tabs.length > 1 && <label style={{ padding: 4 }}>
      Active tab
      <select value={active} onChange={event => onActivate(event.target.value)} style={select}>
        {group.tabs.map(id => <option key={id} value={id}>{title(id)}</option>)}
      </select>
    </label>}
    {targets.length > 0 && <>
      <label style={{ display: 'grid', gap: 6, padding: 4, fontWeight: 700 }}>
        Move {title(active)} next to
        <select autoFocus value={target} onChange={event => setTarget(event.target.value)}
          style={select}>
          {targets.map(id => <option key={id} value={id}>{title(id)}</option>)}
        </select>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, margin: 4 }}>
        {(['left', 'right', 'above', 'below'] as const).map(side =>
          <button type="button" data-pane-action="" key={side} style={{ ...action, border: edge }}
            onClick={() => onMove(target, side)}>{actions[side]}</button>)}
      </div>
      {!group.tabs.includes(target) && <button type="button" data-pane-action="" style={action}
        onClick={() => onMove(target, 'tab')}>{actions.tab}</button>}
    </>}
    {parent && <button type="button" data-pane-action="" style={action}
      onClick={() => onRotate(parent)}>{parent.direction === 'row' ? 'Stack vertically' : 'Place side by side'}</button>}
    {canFloat && <button type="button" data-pane-action="" style={action} onClick={onFloat}>
      <Icon name="float" /> Picture in picture
    </button>}
    <button type="button" autoFocus={!targets.length} data-pane-action="" style={button} onClick={onReset}>Reset layout</button>
  </div>;
}
