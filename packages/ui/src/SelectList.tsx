import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

const rowHeight = 44;
const padding = 4;
const maxHeight = 6 * rowHeight + 2 * padding + 2;
const overscan = 3;

interface SelectListProps {
  id: string;
  anchor: RefObject<HTMLDivElement | null>;
  matches: readonly string[];
  index: number;
  value: string;
  virtualize: boolean;
  format(option: string): string;
  content(option: string, label: string): ReactNode;
  highlight(index: number): void;
  choose(option: string): void;
  close(): void;
  emptyMessage?: string;
}

// Keep the popup in the same theme but above clipping ancestors, even in small frames.
function positionList(button: HTMLElement, list: HTMLDivElement) {
  const view = button.ownerDocument.defaultView!;
  const viewport = view.visualViewport;
  if (list.isConnected) list.showPopover?.();
  function place(event?: Event) {
    if (event?.target === list) return;
    const box = button.getBoundingClientRect();
    const top = viewport?.offsetTop ?? 0;
    const above = box.top - top - 10;
    const below = top + (viewport?.height ?? view.innerHeight) - box.bottom - 10;
    list.style.width = box.width + 'px';
    const flip = below < Math.min(list.scrollHeight + 2, maxHeight) && above > below;
    list.style.left = Math.max(0, Math.min(box.left, view.innerWidth - box.width)) + 'px';
    list.style.maxHeight = Math.max(0, Math.min(maxHeight, flip ? above : below)) + 'px';
    list.style.top = (flip ? box.top - list.offsetHeight - 4 : box.bottom + 4) + 'px';
  }
  place();
  const observer = new ResizeObserver(() => place());
  observer.observe(button);
  observer.observe(list);
  viewport?.addEventListener('resize', place);
  viewport?.addEventListener('scroll', place);
  view.addEventListener('resize', place);
  view.addEventListener('scroll', place, true);
  return () => {
    observer.disconnect();
    viewport?.removeEventListener('resize', place);
    viewport?.removeEventListener('scroll', place);
    view.removeEventListener('resize', place);
    view.removeEventListener('scroll', place, true);
  };
}

export function SelectList({ id, anchor, matches, index, value, virtualize, format, content,
  highlight, choose, close, emptyMessage = 'No matches' }: SelectListProps) {
  const list = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const initial = useRef(true);

  useLayoutEffect(() => {
    const button = anchor.current!;
    const popup = list.current!;
    const cleanup = positionList(button, popup);
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!button.contains(target) && !popup.contains(target)) close();
    }
    button.ownerDocument.addEventListener('pointerdown', outside, true);
    return () => {
      cleanup();
      button.ownerDocument.removeEventListener('pointerdown', outside, true);
    };
  }, [anchor, close]);

  useLayoutEffect(() => {
    const popup = list.current!;
    const row = active.current;
    if (!row) return;
    // Scroll only this popup. scrollIntoView can also move the host page.
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight + 2 * padding;
    if (initial.current && virtualize) {
      const halfPage = Math.floor(popup.clientHeight / (2 * rowHeight));
      popup.scrollTop = Math.max(0, top - halfPage * rowHeight);
    } else if (top < popup.scrollTop) popup.scrollTop = top;
    else if (bottom > popup.scrollTop + popup.clientHeight) popup.scrollTop = bottom - popup.clientHeight;
    initial.current = false;
    if (virtualize) setFirst(Math.floor(popup.scrollTop / rowHeight));
  }, [index, matches, virtualize]);

  const start = virtualize ? Math.min(matches.length, Math.max(0, first - overscan)) : 0;
  const end = virtualize ? Math.min(matches.length, first + Math.ceil(maxHeight / rowHeight) + overscan) : matches.length;
  const rows = Array.from({ length: end - start }, (_, offset) => start + offset);
  // Keep aria-activedescendant mounted during keyboard jumps and manual scrolling.
  if (index >= 0 && index < start) rows.unshift(index);
  if (index >= end) rows.push(index);

  return (
    <div ref={list} id={id + '-list'} role="listbox" aria-labelledby={id + '-label'}
      popover="manual" onMouseDown={event => event.preventDefault()}
      onScroll={virtualize ? event => setFirst(Math.floor(event.currentTarget.scrollTop / rowHeight)) : undefined}
      style={{ position: 'fixed', inset: 'auto', zIndex: 1000, margin: 0, padding, maxWidth: '100vw',
        boxSizing: 'border-box', overflowY: 'auto', overscrollBehavior: 'contain', background: 'Canvas',
        color: 'CanvasText', border: '1px solid #8b909955', borderRadius: 10, boxShadow: '0 6px 22px #132a2126' }}>
      {!matches.length && <div role="status" style={{ padding: '8px 10px' }}>{emptyMessage}</div>}
      <div style={{ position: 'relative', height: virtualize ? matches.length * rowHeight : undefined }}>
        {rows.map(i => {
          const option = matches[i];
          const label = format(option);
          return <div key={option} ref={i === index ? active : undefined} role="option" id={id + '-' + i}
            title={virtualize ? label : undefined} aria-label={label} aria-selected={option === value} aria-posinset={i + 1} aria-setsize={matches.length}
            onPointerMove={event => { if (event.pointerType !== 'touch') highlight(i); }}
            onClick={() => choose(option)}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              borderRadius: 6, padding: '8px 10px', cursor: 'pointer',
              ...(virtualize && { position: 'absolute', top: i * rowHeight, left: 0, right: 0,
                height: rowHeight, boxSizing: 'border-box', overflow: 'hidden', paddingBlock: 2 }),
              outline: i === index ? '1px solid transparent' : undefined,
              background: i === index ? 'color-mix(in srgb, currentColor 9%, Canvas)' : undefined }}>
            {content(option, label)}
            {option === value && <span aria-hidden="true" style={{ fontWeight: 500 }}>✓</span>}
          </div>;
        })}
      </div>
    </div>
  );
}
