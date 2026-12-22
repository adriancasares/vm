import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { IconNode } from "lucide";
import { Icon } from "./Icon";
import "./capped-preview.css";

/** Fade excerpts cut by the caller or the viewport. Results supply their
 * own footer outside the scroller, while code uses a centered action. */
export function CappedPreview({ children, truncated, action, maxHeight }: {
  children: ReactNode;
  truncated?: boolean;
  action?: { label: string; icon: IconNode; open: () => void };
  maxHeight?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!maxHeight || truncated) return;
    const observer = new ResizeObserver(() => setOverflow(el.scrollHeight > el.clientHeight));
    observer.observe(el);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, [maxHeight, truncated]);

  return <div className="nd-cap">
    <div ref={viewport} className="nd-viewport" style={{ maxHeight }}>
      <div ref={content}>{children}</div>
    </div>
    {(truncated || overflow) && <div className="nd-fade">
      {action && <button type="button" onClick={action.open} title={action.label}>
        <Icon shape={action.icon} /><span>{action.label}</span>
      </button>}
    </div>}
  </div>;
}
