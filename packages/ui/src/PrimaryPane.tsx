import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PaneItemProps } from './Pane.tsx';
import {
  adjustFloat, arrow, button, defaultFloat, edge, FloatHandle, Icon, nextTab, paneStyles, reorder, shadow, SplitHandle, usePaneSurface,
} from './paneControls.tsx';
import { fitFloat, type Box } from './paneLayout.ts';
import {
  dockBoxes, dropPosition, dropZones, initialDocks, placements, relocate, single, type Docks, type PanePosition, type Ratios,
} from './primaryLayout.ts';
import { colors, typography } from './theme.ts';

const defaults: readonly PanePosition[] = ['right', 'left', 'middle', 'bottom', 'pip'];
const labels = { left: 'Left', middle: 'Middle', right: 'Right', bottom: 'Bottom', pip: 'Picture-in-picture' };
const truncate: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const tabHeight = 40;
type Move = { from: PanePosition; id: string; dragging: boolean; closing?: Docks; target?: PanePosition };

export function PrimaryPane({ primary, items, positions = defaults }: {
  primary: string;
  items: PaneItemProps[];
  positions?: readonly PanePosition[];
}) {
  const main = items.find(item => item.id === primary);
  if (!main || items.some(item => !item.id) || new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error('Pane needs unique IDs and a matching primary item.');
  }
  const allowed = positions.includes('middle') ? positions : [...positions, 'middle' as const];
  const initial = () => initialDocks([
    { id: primary, defaultPosition: main.defaultPosition ?? 'middle' },
    ...items.filter(item => item !== main).map(item => ({
      id: item.id, defaultPosition: item.defaultPosition ?? positions[0],
    })),
  ], allowed);
  const signature = JSON.stringify([primary, positions, items.map(item => [item.id, item.defaultPosition])]);
  const [previous, setPrevious] = useState(signature);
  const [docks, setDocks] = useState(initial);
  const [ratios, setRatios] = useState<Ratios>({});
  const [floating, setFloating] = useState<Box>();
  const [moving, setMoving] = useState<Move>();
  const [dragBox, setDragBox] = useState<Box>();
  if (previous !== signature) {
    setPrevious(signature);
    setDocks(initial());
    setMoving(undefined);
    setDragBox(undefined);
  }

  const prefix = useId();
  const title = (id: string) => items.find(item => item.id === id)!.title;
  const tabId = (id: string) => prefix + '-tab-' + encodeURIComponent(id);
  const panelId = (id: string) => prefix + '-panel-' + encodeURIComponent(id);
  const focus = useRef<string>(null);
  // Keep the original destination labels visible while the picker fades out.
  function closePicker() {
    setMoving(current => current && !current.closing ? { ...current, closing: docks } : current);
  }
  const { surface, size, start, moved, root, dragBadge } = usePaneSurface(signature, () => {
    closePicker();
    setDragBox(undefined);
  });
  useLayoutEffect(() => {
    if (!focus.current) return;
    const tab = root.current!.ownerDocument.getElementById(tabId(focus.current));
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    focus.current = null;
  }, [docks, moving]);

  const { boxes, handles } = dockBoxes(docks, size, ratios);
  const pip = fitFloat(dragBox ?? floating ?? defaultFloat(size), size);
  if (docks.pip) boxes.pip = pip;
  const zones = dropZones(size);

  function activate(place: PanePosition, id: string, ids = docks[place]!.ids) {
    setDocks({ ...docks, [place]: { ids, active: id } });
    focus.current = id;
  }

  function move(from: PanePosition, id: string, to?: PanePosition) {
    if (to && allowed.includes(to)) setDocks(relocate(docks, from, id, to));
    closePicker();
    focus.current = id;
  }

  function drag(from: PanePosition, id: string) {
    const { ids } = docks[from]!;
    return start((_dx, _dy, x, y, done) => {
      const target = dropPosition(x, y, zones);
      if (done) move(from, id, target);
      else setMoving({ from, id, dragging: true, target });
    }, title(id), index => activate(from, id, reorder(ids, id, index)));
  }

  function tabs(place: PanePosition) {
    const dock = docks[place];
    if (!dock) return null;
    const { ids, active } = dock;
    const box = boxes[place]!;
    const floating = place === 'pip';
    const spacePerTab = (box.width - 44) / ids.length;
    const showGrip = spacePerTab >= 68;
    return <div key={place} style={{ ...box, position: 'absolute', boxSizing: 'border-box', pointerEvents: floating ? 'auto' : 'none',
      ...(floating && { zIndex: 2, background: 'white', border: edge, borderRadius: 10, boxShadow: shadow }) }}>
      <div style={{ display: 'flex', alignItems: 'center', width: '100%',
        padding: '4px 6px', boxSizing: 'border-box', gap: 2, pointerEvents: 'auto' }}>
        <div role="tablist" aria-label={labels[place]} style={{ display: 'flex', minWidth: 0, gap: 3, overflowX: 'auto', scrollbarWidth: 'thin' }}>
          {ids.map((id, index) =>
            <button key={id} role="tab" type="button" id={tabId(id)} aria-controls={panelId(id)}
              aria-selected={active === id} tabIndex={active === id ? 0 : -1}
              title={title(id)} data-pane-action="" onPointerDown={drag(place, id)}
              onClick={event => { if (!event.detail || !moved.current) activate(place, id); }}
              onKeyDown={event => {
                const target = nextTab(event, false, index, ids.length);
                if (target !== undefined) activate(place, ids[target]);
              }}
              style={{ ...button, flex: '0 1 auto', minWidth: showGrip ? 64 : 40, width: 'max-content', height: 32, gap: 2,
                padding: !showGrip ? '5px 4px' : spacePerTab < 95 ? '5px 5px 5px 0' : '5px 10px 5px 4px', borderRadius: 7, touchAction: 'none', userSelect: 'none', cursor: 'grab',
                opacity: moving?.id === id && !moving.closing ? 0.5 : 1,
                ...(active === id && { background: '#e6f1eb', color: colors.accent, fontWeight: 750 }) }}>
              {showGrip && <span style={{ display: 'flex', opacity: 0.65 }}><Icon name="grip" /></span>}
              <span style={truncate}>{title(id)}</span>
            </button>)}
        </div>
        <button type="button" data-pane-action="" style={{ ...button, flexShrink: 0 }}
          title={'Move ' + title(active)} aria-label={'Move ' + title(active)} aria-haspopup="dialog"
          onClick={() => setMoving({ from: place, id: active, dragging: false })}>
          <Icon name="down" />
        </button>
        {floating && <button type="button" aria-label="Reposition picture in picture" title="Reposition picture in picture"
          style={{ ...button, cursor: 'move', touchAction: 'none', flexShrink: 0 }}
          onPointerDown={start((dx, dy, _x, _y, done) => adjustFloat(pip, size, false, done ? setFloating : setDragBox)(dx, dy))}
          onKeyDown={event => arrow(event, adjustFloat(pip, size, false, setFloating))}>
          <Icon name="move" />
        </button>}
      </div>
    </div>;
  }

  return <div {...surface}>
    {paneStyles}
    {placements.map(tabs)}
    {/* Keep each view mounted while moving it between tab groups. */}
    {items.map(({ id, children }) => {
      const place = placements.find(p => docks[p]?.ids.includes(id))!;
      const box = boxes[place]!;
      return <div key={id} role="tabpanel" id={panelId(id)} aria-labelledby={tabId(id)}
        hidden={docks[place]!.active !== id} style={{ position: 'absolute', contain: 'layout paint', overflow: 'auto',
          left: box.left + 1, top: box.top + tabHeight, width: Math.max(0, box.width - 2),
          height: Math.max(0, box.height - tabHeight - 1), zIndex: place === 'pip' ? 3 : 1, borderRadius: 8 }}>
        {children}
      </div>;
    })}
    {handles.map((handle, index) =>
      <SplitHandle key={handle.edge} divider={handle} row={handle.edge !== 'bottom'} index={index} start={start}
        onResize={ratio => setRatios({ ...ratios, [handle.edge]: handle.edge === 'left' ? ratio : 1 - ratio })} />)}
    {docks.pip && <FloatHandle pip={pip} start={start} resize={adjustFloat(pip, size, true, setFloating)} />}
    {dragBadge}
    {moving && <div data-pane-picker="" inert={!!moving.closing}
      role={moving.closing ? undefined : moving.dragging ? 'group' : 'dialog'} aria-label={'Move ' + title(moving.id)}
      onTransitionEnd={() => { if (moving.closing) setMoving(undefined); }}
      onKeyDown={event => {
        if (event.key === 'Escape') move(moving.from, moving.id);
        const targets = Array.from(event.currentTarget.querySelectorAll('button')).filter(button => !button.disabled);
        const index = targets.indexOf(event.target as HTMLButtonElement);
        const next = nextTab(event, false, index, targets.length);
        if (next !== undefined) targets[next].focus();
      }}
      onBlur={event => {
        if (!moving.dragging && !event.currentTarget.contains(event.relatedTarget)) closePicker();
      }}
      style={{ position: 'absolute', inset: 0, zIndex: 6, pointerEvents: moving.dragging || moving.closing ? 'none' : 'auto',
        background: '#ffffffa8', backdropFilter: 'blur(3px)' }}>
      {placements.map(place => {
        const current = moving.from === place;
        const highlighted = moving.target === place && allowed.includes(place);
        const target = (moving.closing ?? docks)[place];
        const hint = current ? 'Current' : !allowed.includes(place) ? 'Unavailable'
          : target ? (single(place) ? 'Swap with ' : 'Join ') + title(target.active) : 'Move here';
        return <div key={place} style={{ ...zones[place], position: 'absolute', padding: 4, boxSizing: 'border-box' }}>
          <button key={moving.closing ? 'closing' : 'open'} type="button" data-pane-target={moving.closing ? undefined : place}
            data-highlighted={moving.closing ? undefined : highlighted || undefined} autoFocus={!moving.closing && !moving.dragging && current}
            disabled={!allowed.includes(place)} tabIndex={moving.dragging || moving.closing ? -1 : 0}
            aria-label={labels[place]} aria-description={hint} aria-current={current ? 'location' : undefined}
            onClick={() => move(moving.from, moving.id, place)}
            style={{ ...button, width: '100%', height: '100%', flexDirection: 'column', gap: 6, padding: 4,
              borderRadius: 12, border: highlighted ? '2px solid ' + colors.accent : '1px dashed #82a395',
              color: highlighted ? 'white' : colors.ink, background: highlighted ? '#245946ec' : '#f4faf7ca',
              opacity: allowed.includes(place) ? 1 : 0.45, outlineOffset: -4 }}>
            {!moving.dragging && current
              ? <span style={{ ...truncate, maxWidth: '90%', padding: '1px 6px', borderRadius: 4,
                  background: 'white', color: colors.accent }}>{title(moving.id)}</span>
              : <Icon name={place === 'pip' ? 'float' : place} />}
            <strong style={{ ...typography.control, fontWeight: 750, overflowWrap: 'anywhere' }}>{labels[place]}</strong>
            <span style={{ ...truncate, maxWidth: '100%', opacity: 0.78 }}>{hint}</span>
          </button>
        </div>;
      })}
    </div>}
  </div>;
}
