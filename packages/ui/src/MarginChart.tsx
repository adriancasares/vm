import { useMemo, useState, type CSSProperties } from 'react';
import { colors, typography } from './theme.ts';

export interface MarginRow {
  id: string;
  label: string;
  /** Negative values extend left. Null and non-finite values are missing. */
  margin: number | null;
}

export interface MarginChartProps {
  rows: readonly MarginRow[];
  /** Heading for the row labels. */
  label?: string;
  /** Formats the values and the three axis labels. */
  format?: (margin: number) => string;
  /** Minimum magnitude at either end of the scale, useful across filters. */
  minExtent?: number;
  /** Limit the list to the first N rows in the supplied order. */
  topN?: number;
  /** Fit the axis to the limited list, ignoring minExtent. */
  fitScale?: boolean;
  /** Maximum number of rows in the scroll area. */
  visibleRows?: number;
  virtualize?: boolean;
  className?: string;
  style?: CSSProperties;
}

const rowHeight = 36;
const overscan = 3;
const truncate: CSSProperties = { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' };
const grid: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'min(22%, 6rem) minmax(0, 1fr) min(22%, 6rem)', alignItems: 'center',
  gap: 8, paddingInline: 8, height: rowHeight, boxSizing: 'border-box',
};
const finite = (value: number | null): value is number => value != null && Number.isFinite(value);
const signed = (value: number) => value > 0 ? '+' + value : String(value);

export function MarginChart({ rows, label = 'Item', format = signed, minExtent = 0,
  topN, fitScale = false, visibleRows = 10, virtualize = true, className, style }: MarginChartProps) {
  const [first, setFirst] = useState(0);
  const count = Math.min(topN ?? rows.length, rows.length);
  // Neither scale depends on the mounted window, so scrolling never moves the axis.
  const scaleCount = fitScale ? count : rows.length;
  const extent = useMemo(() => {
    let max = fitScale ? 0 : minExtent;
    for (let i = 0; i < scaleCount; i++) {
      const { margin } = rows[i];
      if (finite(margin)) max = Math.max(max, Math.abs(margin));
    }
    return max;
  }, [rows, scaleCount, fitScale, minExtent]);
  if (topN != null && (!Number.isSafeInteger(topN) || topN < 1)) throw new Error('topN must be a positive integer');
  if (!Number.isSafeInteger(visibleRows) || visibleRows < 1) throw new Error('visibleRows must be a positive integer');
  if (!Number.isFinite(minExtent) || minExtent < 0) throw new Error('minExtent must be finite and nonnegative');

  // The browser clamps scrollTop after a filter shortens the list.
  const top = Math.min(first, Math.max(0, count - visibleRows));
  const start = virtualize ? Math.max(0, top - overscan) : 0;
  const end = virtualize ? Math.min(count, top + visibleRows + overscan) : count;
  const scrollable = count > visibleRows;
  return (
    <div className={className} style={{ ...typography.control, ...typography.value, color: colors.ink, ...style }}>
      <div tabIndex={scrollable ? 0 : undefined} role="region" aria-label={label + ' margins'}
        onScroll={event => setFirst(Math.max(0, Math.floor(event.currentTarget.scrollTop / rowHeight)))}
        style={{ overflowY: 'auto', maxHeight: (visibleRows + 1) * rowHeight, outlineOffset: 2 }}>
        <div style={{ ...grid, ...typography.caption, position: 'sticky', top: 0, zIndex: 1, fontWeight: 500,
          color: colors.muted, background: 'white', borderBottom: '1px solid ' + colors.line }}>
          <span style={truncate}>{label}</span>
          <span style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 4, minWidth: 0 }}>
            <span style={{ ...truncate, color: colors.dem }}>{extent > 0 && format(-extent)}</span>
            <span>{format(0)}</span>
            <span style={{ ...truncate, color: colors.rep, textAlign: 'right' }}>{extent > 0 && format(extent)}</span>
          </span>
          <span style={{ textAlign: 'right' }}>Margin</span>
        </div>
        {!count && <div role="status" style={{ padding: 8, color: colors.muted }}>No data</div>}
        <div role="list" style={{ position: 'relative', height: count * rowHeight }}>
          {rows.slice(start, end).map(({ id, label, margin }, offset) => {
            const index = start + offset;
            const value = finite(margin) ? margin : null;
            const color = !value ? colors.muted : value < 0 ? colors.dem : colors.rep;
            const text = value == null ? 'No data' : format(value);
            return (
              <div key={id} role="listitem" aria-posinset={index + 1} aria-setsize={count}
                style={{ ...grid, position: 'absolute', insetInline: 0, top: index * rowHeight,
                  background: index % 2 ? 'color-mix(in srgb, currentColor 3%, transparent)' : undefined }}>
                <span title={label} style={{ ...truncate, fontWeight: 500 }}>{label}</span>
                <MarginBar value={value} extent={extent} color={color} />
                <span title={text} style={{ ...truncate, color, fontWeight: 500, textAlign: 'right' }}>{text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MarginBar({ value, extent, color }: { value: number | null; extent: number; color: string }) {
  return (
    <span aria-hidden="true" style={{ position: 'relative', height: '100%', display: 'flex', alignItems: 'center' }}>
      <span style={{ position: 'absolute', insetBlock: 0, insetInline: '25%',
        borderInline: '1px solid ' + colors.line }} />
      <span style={{ position: 'absolute', insetBlock: 0, left: '50%', width: 1, background: colors.muted }} />
      {value !== null && value !== 0 && <span data-margin={value} style={{ position: 'absolute', background: color,
        height: 14, minWidth: 1, width: Math.abs(value) / extent * 50 + '%',
        ...(value < 0 ? { right: '50%', borderRadius: '3px 0 0 3px' }
          : { left: '50%', borderRadius: '0 3px 3px 0' }) }} />}
    </span>
  );
}
