import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { IconNode } from "lucide";
import { Icon } from "./Icon";
import "./capped-preview.css";

/** A preview can hit its CSS height limit or contain a pre-truncated
 * excerpt (marked data-truncated). Keep one action outside the scroller. */
export function CappedPreview({ children, label, icon, open, maxHeight }: {
  children: ReactNode;
  label: string;
  icon: IconNode;
  open: () => void;
  maxHeight?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!maxHeight) return;
    const observer = new ResizeObserver(() => setOverflow(el.scrollHeight > el.clientHeight));
    observer.observe(el);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, [maxHeight]);

  return <div className="nd-cap" data-overflow={overflow || undefined}>
    <div ref={viewport} className="nd-viewport" style={{ maxHeight }}>
      <div ref={content}>{children}</div>
    </div>
    <div className="nd-fade">
      <button type="button" onClick={open} title={label}>
        <Icon shape={icon} /><span>{label}</span>
      </button>
    </div>
  </div>;
}
