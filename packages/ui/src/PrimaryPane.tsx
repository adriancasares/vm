import { useId, useState, type CSSProperties } from 'react';
import type { PaneItemProps } from './Pane.tsx';
import {
  adjustFloat, arrow, bar, button, defaultFloat, edge, FloatHandle, Icon, nextTab, paneStyles, shadow, SplitHandle, usePaneSurface,
} from './paneControls.tsx';
import { arrange, fitFloat, type Box, type Folder } from './paneLayout.ts';
import { colors, typography } from './theme.ts';

export type PanePosition = 'left' | 'right' | 'bottom' | 'pip';
const placements: readonly PanePosition[] = ['left', 'right', 'bottom', 'pip'];
const defaults: readonly PanePosition[] = ['right', 'left', 'bottom', 'pip'];
const labels = { left: 'Dock left', right: 'Dock right', bottom: 'Dock below', pip: 'Picture in picture' };
const frame: CSSProperties = {
  position: 'absolute', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxSizing: 'border-box',
  border: edge, borderRadius: 9, background: 'white', isolation: 'isolate',
};
const heading: CSSProperties = {
  ...typography.caption, display: 'flex', flexShrink: 0, alignItems: 'center', gap: 4, padding: '0 5px',
  background: '#f6f8f7', height: bar, boxSizing: 'border-box', borderBottom: edge, fontWeight: 700,
};
const body: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, contain: 'layout paint', overflow: 'auto' };
const truncate: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function positionStyle({ left, top, width, height }: Box): CSSProperties {
  return { left, top, width, height };
}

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
  if (!positions.length || positions.some(place => !placements.includes(place)) || new Set(positions).size !== positions.length) {
    throw new Error('Provide distinct Pane positions from left, right, bottom and pip.');
  }

  const [selected, setSelected] = useState<PanePosition>();
  const [active, setActive] = useState(others[0].id);
  const [vertical, setVertical] = useState(false);
  const [sideWidth, setSideWidth] = useState(0.39);
  const [bottomHeight, setBottomHeight] = useState(0.38);
  const [floating, setFloating] = useState<Box>();
  const prefix = useId();
  const position = selected && positions.includes(selected) ? selected : positions[0];
  const { surface, size, start } = usePaneSurface(position);
  const left = position === 'left';
  const bottom = position === 'bottom';
  const tabbed = (left || position === 'right') && others.length > 1;
  const rail = tabbed && vertical;

  // The side views share one slot. Only its active view participates in geometry.
  const first: Folder = { tabs: [primary], active: primary };
  const second: Folder = { tabs: [active], active };
  const { groups, dividers } = arrange(position === 'pip' ? first : {
    direction: bottom ? 'column' : 'row',
    ratio: bottom ? 1 - bottomHeight : left ? sideWidth : 1 - sideWidth,
    first: left ? second : first, second: left ? first : second,
  }, size);
  const mainBox = groups[left ? 1 : 0];
  // Keep the position controls accessible even when the floating view fills the available space.
  const bounds = { width: size.width, height: Math.max(0, size.height - bar) };
  const pip = position === 'pip' ? fitFloat(floating ?? defaultFloat(bounds), bounds) : undefined;
  const sideBox = pip ? { ...pip, top: pip.top + bar } : groups[left ? 0 : 1];
  const move = adjustFloat(pip, bounds, false, setFloating);
  const toggle = vertical ? 'Use horizontal tabs' : 'Use vertical tabs';
  const panelId = (index: number) => prefix + '-panel-' + index;

  return <div {...surface}>
    {paneStyles}
    <section aria-label={main.title} style={{ ...frame, ...positionStyle(mainBox) }}>
      <div style={heading}>
        <span style={{ ...truncate, flex: 1, paddingLeft: 6 }}>{main.title}</span>
        {positions.length > 1 && <div role="group" aria-label="Side panel position" style={{ display: 'flex' }}>
          {placements.map(place => positions.includes(place) &&
            <button key={place} type="button" data-pane-action="" title={labels[place]} aria-label={labels[place]}
              aria-pressed={position === place} onClick={() => setSelected(place)}
              style={{ ...button, padding: 5, ...(position === place && { color: colors.accent, background: '#dce9e2' }) }}>
              <Icon name={place === 'pip' ? 'float' : place} />
            </button>)}
        </div>}
      </div>
      <div style={body}>{main.children}</div>
    </section>
    {dividers[0] && <SplitHandle divider={dividers[0]} index={0} start={start}
      onResize={ratio => bottom ? setBottomHeight(1 - ratio) : setSideWidth(left ? ratio : 1 - ratio)} />}
    <section aria-label="Side panel" style={{ ...frame, ...positionStyle(sideBox),
      flexDirection: rail ? 'row' : 'column', ...(pip && { zIndex: 2, boxShadow: shadow }) }}>
      {tabbed ? <div style={{ ...heading, ...(rail && {
        flexDirection: 'column', width: 'min(128px, 32%)', height: '100%', padding: 4, borderBottom: 0, borderRight: edge,
      }) }}>
        <div role="tablist" aria-label="Side views" aria-orientation={rail ? 'vertical' : 'horizontal'}
          style={{ display: 'flex', flexDirection: rail ? 'column' : 'row', flex: 1, width: '100%', gap: 2,
            minWidth: 0, overflow: 'auto', scrollbarWidth: 'thin' }}>
          {others.map(({ id, title }, index) =>
            <button key={id} role="tab" type="button" id={prefix + '-tab-' + index} aria-controls={panelId(index)}
              aria-selected={active === id} tabIndex={active === id ? 0 : -1} title={title} data-pane-action=""
              onClick={() => setActive(id)}
              onKeyDown={event => {
                const target = nextTab(event, rail, index, others.length);
                if (target === undefined) return;
                setActive(others[target].id);
                event.currentTarget.ownerDocument.getElementById(prefix + '-tab-' + target)?.focus();
              }}
              style={{ ...button, flexShrink: 0, justifyContent: 'start', padding: '5px 8px',
                ...(active === id && { background: 'white', color: colors.ink, boxShadow: 'inset 0 0 0 1px ' + colors.line }) }}>
              <span style={truncate}>{title}</span>
            </button>)}
        </div>
        <button type="button" data-pane-action="" title={toggle} aria-label={toggle}
          onClick={() => setVertical(!vertical)} style={button}>
          <Icon name={rail ? 'top' : 'left'} />
        </button>
      </div> : <div style={heading}>
        {pip && <button type="button" aria-label="Move picture in picture" title="Move picture in picture"
          onPointerDown={start(move)} onKeyDown={event => arrow(event, move)}
          style={{ ...button, touchAction: 'none', cursor: 'move' }}><Icon name="grip" /></button>}
        {others.length === 1 ? <span style={truncate}>{others[0].title}</span> :
          <select aria-label="Side view" value={active} onChange={event => setActive(event.target.value)}
            style={{ ...typography.caption, fontWeight: 700, minWidth: 0, maxWidth: '100%', padding: 4,
              border: edge, borderRadius: 5, background: 'white', color: colors.ink }}>
            {others.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>}
        {pip && <div aria-hidden="true" onPointerDown={start(move)}
          style={{ flex: 1, height: '100%', touchAction: 'none', cursor: 'move' }} />}
      </div>}
      {others.map(({ id, title, children }, index) =>
        <div key={id} hidden={id !== active} style={body} role={tabbed ? 'tabpanel' : 'region'}
          id={panelId(index)} aria-label={title}>
          {children}
        </div>)}
    </section>
    {pip && <FloatHandle pip={sideBox} start={start} resize={adjustFloat(pip, bounds, true, setFloating)} />}
  </div>;
}
