import { Fragment, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PaneItemProps } from './Pane.tsx';
import {
  adjustFloat, arrow, bar, button, defaultFloat, edge, FloatHandle, Icon, nextTab, PaneGrip, paneStyles, reorder, shadow, SplitHandle, usePaneSurface,
} from './paneControls.tsx';
import { fitFloat, type Box } from './paneLayout.ts';
import {
  dockBoxes, dropPosition, initialDocks, isSide, placements, relocate, type PanePosition, type Ratios,
} from './primaryLayout.ts';
import { colors, typography } from './theme.ts';

const defaults: readonly PanePosition[] = ['right', 'left', 'bottom', 'pip'];
const labels = { left: 'Dock left', right: 'Dock right', bottom: 'Dock below', pip: 'Picture in picture' };
const frame: CSSProperties = {
  position: 'absolute', overflow: 'hidden', boxSizing: 'border-box', border: edge, borderRadius: 9, background: 'white',
};
const heading: CSSProperties = {
  ...typography.caption, display: 'flex', alignItems: 'center', gap: 2, padding: '0 4px',
  background: '#f6f8f7', height: bar, boxSizing: 'border-box', borderBottom: edge, fontWeight: 700,
};
const body: CSSProperties = { contain: 'layout paint', overflow: 'auto' };
const truncate: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
type Drop = { box: Box; label: string };

export function PrimaryPane({ primary, items, positions = defaults }: {
  primary: string;
  items: PaneItemProps[];
  positions?: readonly PanePosition[];
}) {
  const main = items.find(item => item.id === primary);
  const others = items.filter(item => item.id !== primary);
  if (!main || !others.length || items.some(item => !item.id) || new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error('Pane needs unique IDs, a matching primary item and at least one side item.');
  }
  const signature = JSON.stringify([positions, others.map(item => [item.id, item.defaultPosition])]);
  const [previous, setPrevious] = useState(signature);
  const [docks, setDocks] = useState(() => initialDocks(others, positions));
  const [vertical, setVertical] = useState<Partial<Record<PanePosition, boolean>>>({});
  const [ratios, setRatios] = useState<Ratios>({});
  const [floating, setFloating] = useState<Box>();
  const [preview, setPreview] = useState<Drop>();
  const [dragBox, setDragBox] = useState<Box>();
  if (previous !== signature) {
    setPrevious(signature);
    setDocks(initialDocks(others, positions));
    setPreview(undefined);
    setDragBox(undefined);
  }

  const prefix = useId();
  const title = (id: string) => items.find(item => item.id === id)!.title;
  const tabId = (id: string) => prefix + '-tab-' + encodeURIComponent(id);
  const panelId = (id: string) => prefix + '-panel-' + encodeURIComponent(id);
  const focus = useRef<string>(null);
  const { surface, size, start, moved, root, dragBadge } = usePaneSurface(signature, () => {
    setPreview(undefined);
    setDragBox(undefined);
  });
  useLayoutEffect(() => {
    if (!focus.current) return;
    const tab = root.current!.ownerDocument.getElementById(tabId(focus.current));
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    focus.current = null;
  }, [docks]);

  const { main: mainBox, boxes, handles } = dockBoxes(docks, size, ratios);
  const pip = fitFloat(dragBox ?? floating ?? defaultFloat(size), size);
  const regions: Partial<Record<PanePosition, Box>> = { ...boxes, pip: docks.pip && pip };

  function activate(place: PanePosition, id: string) {
    setDocks({ ...docks, [place]: { ...docks[place]!, active: id } });
    focus.current = id;
  }

  function move(from: PanePosition, id: string, to: PanePosition) {
    setDocks(relocate(docks, from, id, to));
    focus.current = id;
  }

  function action(to: PanePosition) {
    const target = docks[to];
    if (target) return (isSide(to) ? 'Group with ' : 'Swap with ') + title(target.active);
    return labels[to];
  }

  function drag(from: PanePosition, id: string) {
    return start((dx, dy, x, y, done) => {
      const to = dropPosition(x, y, size, regions, from, positions);
      if (from === 'pip') {
        if (to) setDragBox(undefined);
        else adjustFloat(pip, size, false, done ? setFloating : setDragBox)(dx, dy);
      }
      if (!to) return setPreview(undefined);
      // Put the grip under the pointer. The same clamped box drives preview and drop.
      const floatBox = to === 'pip' && !docks.pip
        ? fitFloat({ ...pip, left: x - pip.width / 2, top: y - 12 }, size) : pip;
      if (done) {
        if (to === 'pip') setFloating(floatBox);
        return move(from, id, to);
      }
      const next = relocate(docks, from, id, to);
      const box = to === 'pip' ? floatBox : dockBoxes(next, size, ratios).boxes[to]!;
      setPreview({ box, label: action(to) });
    }, from === 'pip' ? undefined : title(id), isSide(from) && docks[from]!.ids.length > 1 ? index => {
      setDocks({ ...docks, [from]: { ids: reorder(docks[from]!.ids, id, index), active: id } });
      focus.current = id;
    } : undefined);
  }

  function railWidth(place: PanePosition) {
    return isSide(place) && vertical[place] && docks[place]!.ids.length > 1
      ? Math.min(128, regions[place]!.width * 0.36) : 0;
  }

  function header(place: PanePosition) {
    const dock = docks[place];
    if (!dock) return null;
    const { ids, active } = dock;
    const box = regions[place]!;
    const rail = railWidth(place);
    const tabbed = isSide(place) && ids.length > 1;
    const picker = !isSide(place);
    const toggle = rail ? 'Use horizontal tabs' : 'Use vertical tabs';
    const label = 'Move ' + title(active);
    const menu = positions.length > 1 && <label data-pane-move="" title={label} style={{ ...button, position: 'relative' }}>
      <Icon name="more" />
      <select aria-label={label} value={place} onChange={event => move(place, active, event.target.value as PanePosition)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}>
        {placements.map(to => positions.includes(to) &&
          <option key={to} value={to}>{to === place ? labels[to] : action(to)}</option>)}
      </select>
    </label>;
    const floating = place === 'pip';
    const moveFloat = (event: React.KeyboardEvent) => {
      if (floating) arrow(event, adjustFloat(pip, size, false, setFloating));
    };
    const style = { ...frame, ...box, zIndex: floating ? 2 : 0, boxShadow: floating ? shadow : undefined };
    if (ids.length === 1) return <Fragment key={place}>
      <div style={style} />
      {(floating || positions.length > 1) &&
        <PaneGrip box={box} floating={floating} title={title(active)} id={tabId(active)} panel={panelId(active)}
          onPointerDown={drag(place, active)} onKeyDown={moveFloat}>{menu}</PaneGrip>}
    </Fragment>;
    return <div key={place} style={style}>
      <div style={{ ...heading, ...(rail && { flexDirection: 'column', width: rail, height: '100%',
        padding: 3, borderBottom: 0, borderRight: edge }) }}>
        <div role={tabbed ? 'tablist' : undefined} aria-label={tabbed ? place + ' views' : undefined}
          aria-orientation={tabbed ? (rail ? 'vertical' : 'horizontal') : undefined}
          style={{ display: 'flex', flexDirection: rail ? 'column' : 'row', flex: 1, width: '100%', gap: 2,
            minWidth: 0, overflow: 'auto', scrollbarWidth: 'thin' }}>
          {(tabbed ? ids : [active]).map((id, index) =>
            <button key={id} role={tabbed ? 'tab' : undefined} type="button" id={tabId(id)} aria-controls={panelId(id)}
              aria-selected={tabbed ? active === id : undefined} tabIndex={active === id ? 0 : -1}
              title={title(id)} aria-label={picker ? 'Drag ' + title(id) : undefined} data-pane-action="" onPointerDown={drag(place, id)}
              onClick={event => { if (tabbed && (!event.detail || !moved.current)) activate(place, id); }}
              onKeyDown={event => {
                if (floating) return moveFloat(event);
                if (!tabbed) return;
                const target = nextTab(event, Boolean(rail), index, ids.length);
                if (target !== undefined) activate(place, ids[target]);
              }}
              style={{ ...button, flex: tabbed ? '0 1 auto' : 1, minWidth: 'min(56px, 100%)', gap: 1,
                justifyContent: 'start', padding: '5px 5px 5px 2px', touchAction: 'none', userSelect: 'none', cursor: 'grab',
                ...(active === id && { color: colors.ink }),
                ...(tabbed && active === id && { background: 'white', boxShadow: 'inset 0 0 0 1px ' + colors.line }) }}>
              {(!tabbed || (!rail && box.width > 145 * ids.length)) &&
                <span style={{ display: 'flex', color: '#879790' }}><Icon name="grip" /></span>}
              {!picker && <span style={truncate}>{title(id)}</span>}
            </button>)}
        </div>
        {picker &&
          <select aria-label="Side view" value={active} onChange={event => activate(place, event.target.value)}
            style={{ ...typography.caption, minWidth: 0, maxWidth: '48%', padding: 4, border: edge, borderRadius: 5,
              background: 'white', color: colors.ink }}>
            {ids.map(id => <option key={id} value={id}>{title(id)}</option>)}
          </select>}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', flexShrink: 0 }}>
          {tabbed && <button type="button" data-pane-action="" title={toggle} aria-label={toggle}
            onClick={() => setVertical({ ...vertical, [place]: !rail })} style={button}>
            <Icon name={rail ? 'top' : 'left'} />
          </button>}
          {menu}
        </div>
      </div>
    </div>;
  }

  return <div {...surface}>
    {paneStyles}
    <section aria-label={main.title} style={{ ...frame, ...mainBox }}>
      <div style={{ ...body, height: '100%' }}>{main.children}</div>
    </section>
    {placements.map(header)}
    {/* Flat, keyed content keeps local state intact when a view crosses between docks. */}
    {others.map(({ id, title, children }) => {
      const place = placements.find(p => docks[p]?.ids.includes(id))!;
      const dock = docks[place]!;
      const box = regions[place]!;
      const rail = railWidth(place);
      const top = rail || dock.ids.length === 1 ? 1 : bar + 1;
      return <div key={id} role={isSide(place) && dock.ids.length > 1 ? 'tabpanel' : 'region'} id={panelId(id)}
        hidden={dock.active !== id} aria-label={title} style={{ ...body, position: 'absolute',
          left: box.left + rail + 1, top: box.top + top, width: Math.max(0, box.width - rail - 2),
          height: Math.max(0, box.height - top - 1), zIndex: place === 'pip' ? 3 : 1, borderRadius: dock.ids.length === 1 ? 8 : '0 0 8px 8px' }}>
        {children}
      </div>;
    })}
    {handles.map((handle, index) =>
      <SplitHandle key={handle.edge} divider={handle} row={handle.edge !== 'bottom'} index={index} start={start}
        onResize={ratio => setRatios({ ...ratios, [handle.edge]: handle.edge === 'left' ? ratio : 1 - ratio })} />)}
    {docks.pip && <FloatHandle pip={pip} start={start} resize={adjustFloat(pip, size, true, setFloating)} />}
    {dragBadge}
    {preview && <div role="status" style={{ ...frame, ...preview.box, zIndex: 5, pointerEvents: 'none',
      display: 'grid', placeItems: 'center', border: '2px solid ' + colors.accent,
      background: 'color-mix(in srgb, ' + colors.accent + ' 13%, transparent)' }}>
      <span style={{ ...typography.caption, background: colors.accent, color: 'white', padding: '5px 9px', borderRadius: 5 }}>
        {preview.label}
      </span>
    </div>}
  </div>;
}
