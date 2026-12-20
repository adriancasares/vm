import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { colors, typography } from './theme.ts';

export interface TooltipProps {
  /** Cursor coordinates relative to the nearest positioned parent. */
  x: number;
  y: number;
  children: ReactNode;
  id?: string;
  className?: string;
  style?: CSSProperties;
}

/** Noninteractive overlay. Flips to the other side of the pointer near an edge. */
export function Tooltip({ x, y, children, id, className, style }: TooltipProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const parent = box.offsetParent;
    if (!parent) return;
    const place = () => {
      const left = x + 12 + box.offsetWidth <= parent.clientWidth ? x + 12 : x - 12 - box.offsetWidth;
      const top = y + 12 + box.offsetHeight <= parent.clientHeight ? y + 12 : y - 12 - box.offsetHeight;
      box.style.left = Math.max(0, Math.min(left, parent.clientWidth - box.offsetWidth)) + 'px';
      box.style.top = Math.max(0, Math.min(top, parent.clientHeight - box.offsetHeight)) + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(parent);
    observer.observe(box);
    return () => observer.disconnect();
  }, [x, y]);

  return (
    <div ref={ref} role="tooltip" id={id} className={className} style={{
      position: 'absolute', width: 'max-content', maxWidth: 'min(100%, 20rem)', boxSizing: 'border-box',
      overflowWrap: 'anywhere', padding: '8px 12px', borderRadius: 6, color: '#fff', background: colors.ink,
      boxShadow: '0 3px 12px #13203b25', ...typography.caption, fontSize: '0.8125rem',
      zIndex: 1, ...style, pointerEvents: 'none',
    }}>
      {children}
    </div>
  );
}
