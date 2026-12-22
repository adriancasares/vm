import { useState, type ReactNode, type CSSProperties } from "react";

/** Both editors keep their source mounted while the preview opens or expands. */
export function Panels({ source, preview, expanded, initial = 50, max = 70, size }: {
  source: ReactNode; preview?: ReactNode; expanded?: boolean; initial?: number; max?: number;
  size?: { width: number; resize: (width: number) => void };
}) {
  const [localWidth, setWidth] = useState(initial);
  const width = size?.width ?? localWidth;
  const split = !!preview && !expanded;
  const resize = (value: number) => (size?.resize ?? setWidth)(Math.max(30, Math.min(max, Math.round(value))));
  return <div className="workspace editor-panels" data-split={split || undefined}
    data-expanded={expanded || undefined} style={{ "--source-width": width + "%" } as CSSProperties}>
    {source}
    {split && <div className="editor-divider" role="separator" tabIndex={0}
      aria-label="Resize panels" aria-orientation="vertical" aria-valuenow={width} aria-valuemin={30} aria-valuemax={max}
      onKeyDown={e => {
        if (e.key === "ArrowLeft") resize(width - 5);
        else if (e.key === "ArrowRight") resize(width + 5);
        else if (e.key === "Home") resize(30);
        else if (e.key === "End") resize(max);
        else return;
        e.preventDefault();
      }}
      onDoubleClick={() => resize(initial)}
      onPointerDown={e => {
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const rect = e.currentTarget.parentElement!.getBoundingClientRect();
        resize((e.clientX - rect.left) * 100 / rect.width);
      }} />}
    {preview}
  </div>;
}
