import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type KeyboardEvent } from 'react';
import { clamp, fitFloat, type Box, type Divider, type Size } from './paneLayout.ts';
import { colors, typography } from './theme.ts';

export const bar = 38;
export const button: CSSProperties = {
  ...typography.caption, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  cursor: 'pointer', border: 0, borderRadius: 5, background: 'transparent', padding: 6,
  color: colors.muted, fontWeight: 650, outlineOffset: -2,
};
export const edge = '1px solid ' + colors.line;
export const shadow = '0 10px 32px #152b2530, 0 2px 6px #152b2514';
const icons = {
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

type Drag = {
  x: number; y: number; pointer: number;
  update: (dx: number, dy: number, x: number, y: number, done: boolean) => void;
};

export function usePaneSurface(signature: string, onCancel?: () => void) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);
  const moved = useRef(false);
  useLayoutEffect(() => { drag.current = null; }, [signature]);

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
      d.update(dx, dy, event.clientX - bounds.left, event.clientY - bounds.top, done);
    }
    if (done) cancel();
  }

  const surface = {
    ref: root, 'data-models-pane': '',
    style: { position: 'relative', isolation: 'isolate', width: '100%', height: '100%', overflow: 'clip', color: colors.ink } as CSSProperties,
    onPointerMove: (event: PointerEvent) => track(event, false),
    onPointerUp: (event: PointerEvent) => track(event, true),
    onLostPointerCapture: cancel, onPointerCancel: cancel,
    onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Escape' && drag.current) cancel(); },
  };
  return { surface, root, size, moved, start };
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
  [data-pane-move]:focus-within { outline: 2px solid ${colors.accent}; }
  [data-pane-move]:hover,
  [data-models-pane] button[data-pane-action]:enabled:is(:hover,:focus-visible) { background-color: #e8eeeb !important; }
  [data-models-pane] > [role=separator]:is(:hover,:focus-visible) > span { background: ${colors.accent} !important; }
`}</style>;
