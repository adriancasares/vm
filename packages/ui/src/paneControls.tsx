import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent, type KeyboardEvent } from 'react';
import { clamp, fitFloat, type Box, type Divider, type Size } from './paneLayout.ts';
import { colors, typography } from './theme.ts';

export const bar = 38;
export const button: CSSProperties = {
  ...typography.caption, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  cursor: 'pointer', border: 0, borderRadius: 5, background: 'transparent', padding: 6,
  color: colors.muted, fontWeight: 500, outlineOffset: -2,
};
export const edge = '1px solid ' + colors.line;
export const shadow = '0 10px 32px #152b2530, 0 2px 6px #152b2514';
const icons = {
  middle: 'M2 3h16v14H2z M7 3v14 M13 3v14 M10 6v8',
  down: 'M5 8l5 5 5-5',
  move: 'M10 2v16 M2 10h16 M7 5l3-3 3 3 M7 15l3 3 3-3 M5 7l-3 3 3 3 M15 7l3 3-3 3',
  left: 'M2 3h16v14H2z M7 3v14 M4.5 6v8',
  right: 'M2 3h16v14H2z M13 3v14 M15.5 6v8',
  bottom: 'M2 3h16v14H2z M2 12h16 M5 14.5h10',
  top: 'M2 3h16v14H2z M2 8h16 M5 5.5h10',
  float: 'M14 4H3v12h5 M10 10h7v6h-7z',
  dock: 'M3 3h14v14H3z M3 7h14 M8 7v10',
  more: 'M4 10h.5 M9.75 10h.5 M15.5 10h.5',
  grip: 'M8 5h.2 M12 5h.2 M8 10h.2 M12 10h.2 M8 15h.2 M12 15h.2',
  resize: 'M7 16l9-9 M12 16l4-4',
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor"
    strokeWidth={name === 'more' || name === 'grip' ? 2.5 : 1.6} strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

// Reorder only inside the original tab strip. Crossing the midpoint of
// another tab moves the insertion marker past it, without moving any tabs.
function insertion(tab: HTMLElement, x: number, y: number, bounds: DOMRect) {
  const list = tab.parentElement!;
  const rect = list.getBoundingClientRect();
  if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
  const vertical = list.getAttribute('aria-orientation') === 'vertical';
  const tabs = Array.from(list.children);
  // A vertical rail can have a long blank tail. Keep that space available
  // for splitting the group or docking the view to another edge.
  const end = tabs[tabs.length - 1].getBoundingClientRect();
  if (vertical ? y > end.bottom + 6 : x > end.right + 6) return;
  const others = tabs.filter(item => item !== tab).map(item => item.getBoundingClientRect());
  const index = others.filter(box => vertical ? y > box.top + box.height / 2 : x > box.left + box.width / 2).length;
  if (index === tabs.indexOf(tab)) return { index };
  const next = others[index];
  const last = others[others.length - 1];
  const line = vertical
    ? { left: rect.left, top: next?.top ?? last.bottom, width: rect.width, height: 2 }
    : { left: next?.left ?? last.right, top: rect.top, width: 2, height: rect.height };
  return { index, line: { ...line, left: line.left - bounds.left, top: line.top - bounds.top } };
}

export function reorder(ids: readonly string[], id: string, index: number) {
  const ordered = ids.filter(item => item !== id);
  ordered.splice(index, 0, id);
  return ordered;
}

type Drag = {
  x: number; y: number; pointer: number; title?: string;
  tab?: { element: HTMLElement; move: (index: number) => void };
  update: (dx: number, dy: number, x: number, y: number, done: boolean) => void;
};

export function usePaneSurface(signature: string, onCancel?: () => void) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);
  const moved = useRef(false);
  const [badge, setBadge] = useState<{ x: number; y: number; title: string; line?: Box }>();
  useLayoutEffect(() => { drag.current = null; setBadge(undefined); }, [signature]);

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Capture the geometry from pointer-down, so deltas don't accumulate across renders.
  function start(update: Drag['update'], title?: string, moveTab?: (index: number) => void) {
    return (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || drag.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      moved.current = false;
      const tab = moveTab ? { element: event.currentTarget, move: moveTab } : undefined;
      drag.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId, title, update, tab };
    };
  }

  function cancel() {
    drag.current = null;
    setBadge(undefined);
    onCancel?.();
  }

  function track(event: PointerEvent, done: boolean) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (moved.current || Math.hypot(dx, dy) >= 4) {
      moved.current = true;
      const bounds = root.current!.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      const slot = d.tab && insertion(d.tab.element, event.clientX, event.clientY, bounds);
      if (d.title && !done) setBadge({ x, y, title: d.title, line: slot?.line });
      if (slot) {
        onCancel?.();
        if (done && slot.line) d.tab!.move(slot.index);
      } else d.update(dx, dy, x, y, done);
    }
    if (done) cancel();
  }

  function interrupt(event: PointerEvent) {
    if (event.pointerId === drag.current?.pointer) cancel();
  }

  const surface = {
    ref: root, 'data-models-pane': '',
    style: { position: 'relative', isolation: 'isolate', width: '100%', height: '100%', overflow: 'clip', color: colors.ink } as CSSProperties,
    onPointerMove: (event: PointerEvent) => track(event, false),
    onPointerUp: (event: PointerEvent) => track(event, true),
    onLostPointerCapture: interrupt, onPointerCancel: interrupt,
    onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Escape' && drag.current) cancel(); },
  };
  const dragBadge = badge && <>
    {badge.line && <div aria-hidden="true" style={{ ...badge.line, pointerEvents: 'none',
      position: 'absolute', zIndex: 7, background: colors.accent }} />}
    <div aria-hidden="true" data-pane-drag="" style={{
      ...typography.caption, pointerEvents: 'none', position: 'absolute', zIndex: 8,
      // Follow the pointer continuously across the middle of the workspace.
      left: 0, top: clamp(badge.y - 64, 4, Math.max(4, size.height - 38)),
      transform: `translateX(clamp(4px, calc(${badge.x}px - 50%), calc(${size.width - 4}px - 100%)))`,
      background: 'white', color: colors.ink, fontWeight: 500, padding: '5px 10px', borderRadius: 6,
      border: edge, boxShadow: shadow, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '40%',
    }}>{badge.title}</div>
  </>;
  return { surface, root, size, moved, start, dragBadge };
}

export function defaultFloat(size: Size): Box {
  const width = Math.min(size.width, clamp(size.width * 0.42, 256, 380));
  const height = Math.min(300, size.height * 0.46);
  return { width, height, left: size.width - width - 16, top: size.height - height - 16 };
}

export function adjustFloat(pip: Box | undefined, size: Size, resize: boolean, update: (next: Box) => void) {
  return (dx: number, dy: number) => {
    if (!pip) return;
    const { left, top, width, height } = pip;
    const next = resize
      ? { left, top, width: Math.min(size.width - left, width + dx), height: Math.min(size.height - top, height + dy) }
      : { left: left + dx, top: top + dy, width, height };
    update(fitFloat(next, size));
  };
}

export function nextTab(event: KeyboardEvent, vertical: boolean, index: number, length: number) {
  const next = {
    [vertical ? 'ArrowUp' : 'ArrowLeft']: index - 1,
    [vertical ? 'ArrowDown' : 'ArrowRight']: index + 1,
    Home: 0, End: length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  return (next + length) % length;
}

export function arrow(event: KeyboardEvent, adjust: (dx: number, dy: number) => void) {
  const step = event.shiftKey ? 40 : 10;
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  if (!dx && !dy) return;
  event.preventDefault();
  adjust(dx, dy);
}

/** A single view uses its whole box. Only the small handle covers content. */
export function PaneGrip({ box, floating, id, panel, title, onPointerDown, onKeyDown, children }: {
  box: Box;
  floating: boolean;
  id: string;
  panel: string;
  title: string;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  children: ReactNode;
}) {
  return <div data-pane-grip="" style={{ position: 'absolute', zIndex: floating ? 4 : 2,
    left: box.left + box.width / 2, top: box.top + 1, transform: 'translateX(-50%)', display: 'flex',
    alignItems: 'center', borderRadius: '0 0 8px 8px' }}>
    <button type="button" id={id} aria-label={'Drag ' + title} title={'Drag ' + title}
      aria-controls={panel} onPointerDown={onPointerDown} onKeyDown={onKeyDown}
      style={{ ...button, width: 50, height: 24, padding: 0, touchAction: 'none', cursor: 'grab', userSelect: 'none' }}>
      <span style={{ width: 30, height: 4, borderRadius: 4, background: 'currentColor' }} />
    </button>
    <div style={{ display: 'flex', position: 'absolute', left: '100%', top: 0, borderRadius: '0 0 8px 0',
      background: 'white' }}>{children}</div>
  </div>;
}

export function SplitHandle({ divider, row, start, index, onResize }: {
  divider: Omit<Divider, 'node'>;
  row: boolean;
  start: ReturnType<typeof usePaneSurface>['start'];
  index: number;
  onResize: (ratio: number) => void;
}) {
  const { offset, span, min, max, left, top, width, height } = divider;
  const resize = (dx: number, dy: number) => {
    if (span) onResize(clamp(offset + (row ? dx : dy), min, max) / span);
  };
  const percent = (n: number) => span ? Math.round(100 * n / span) : 0;
  return <div role="separator" tabIndex={0} aria-label={'Resize split ' + (index + 1)}
    aria-orientation={row ? 'vertical' : 'horizontal'} aria-valuenow={percent(offset)}
    aria-valuemin={percent(min)} aria-valuemax={percent(max)}
    onPointerDown={start(resize)} onKeyDown={event => arrow(event, resize)}
    onDoubleClick={() => onResize(0.5)}
    style={{ position: 'absolute', left, top, width, height, cursor: row ? 'col-resize' : 'row-resize',
      display: 'grid', placeItems: 'center', touchAction: 'none', userSelect: 'none' }}>
    <span style={{ background: '#aab9b1', width: row ? 3 : 28, height: row ? 28 : 3, borderRadius: 4 }} />
  </div>;
}

export function FloatHandle({ pip, start, resize }: {
  pip: Box;
  start: ReturnType<typeof usePaneSurface>['start'];
  resize: (dx: number, dy: number) => void;
}) {
  return <button type="button" aria-label="Resize picture in picture" title="Resize picture in picture"
    onPointerDown={start(resize)} onKeyDown={event => arrow(event, resize)}
    style={{ ...button, position: 'absolute', zIndex: 4, left: pip.left + pip.width - 23,
      top: pip.top + pip.height - 23, background: 'white', padding: 2, cursor: 'nwse-resize', touchAction: 'none' }}>
    <Icon name="resize" />
  </button>;
}

export const paneStyles = <style>{`
  [data-pane-picker] { transition: opacity 130ms ease-out; }
  @starting-style { [data-pane-picker] { opacity: 0; } }
  [data-pane-picker][inert] { opacity: 0; transition: opacity 100ms ease-in; }
  @media (prefers-reduced-motion: reduce) {
    [data-pane-picker], [data-pane-picker][inert] { transition-duration: 1ms; }
  }
  [data-pane-grip] { color: #aab9b1; background: white; }
  [data-pane-grip] > button { color: inherit !important; }
  [data-pane-grip]:is(:hover, :focus-within) { color: ${colors.accent}; }
  @media (hover: hover) and (pointer: fine) {
    [data-pane-grip]:not(:hover, :focus-within) { background: transparent; }
    [data-pane-grip]:not(:hover, :focus-within) > div { opacity: 0; pointer-events: none; }
  }
  [data-pane-grip] > button:active, [data-models-pane] [role=tab]:active { cursor: grabbing !important; }
  [data-pane-target]:enabled:is(:hover, :focus-visible) { background: #d8eee2 !important; }
  [data-models-pane] button[data-pane-action]:enabled:is(:hover,:focus-visible) { background-color: #e8eeeb !important; }
  [data-models-pane] > [role=separator]:is(:hover,:focus-visible) > span { background: ${colors.accent} !important; }
`}</style>;
