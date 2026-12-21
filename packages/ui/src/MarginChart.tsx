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
  visibleRows = 10, virtualize = true, className, style }: MarginChartProps) {
  const [first, setFirst] = useState(0);
  // Use the full series so an offscreen outlier doesn't change the scale on scroll.
  const extent = useMemo(() => rows.reduce((max, { margin }) =>
    finite(margin) ? Math.max(max, Math.abs(margin)) : max, minExtent), [rows, minExtent]);
  if (!Number.isSafeInteger(visibleRows) || visibleRows < 1) throw new Error('visibleRows must be a positive integer');
  if (!Number.isFinite(minExtent) || minExtent < 0) throw new Error('minExtent must be finite and nonnegative');

  // The browser clamps scrollTop after a filter shortens the list.
  const top = Math.min(first, Math.max(0, rows.length - visibleRows));
  const start = virtualize ? Math.max(0, top - overscan) : 0;
  const end = virtualize ? top + visibleRows + overscan : rows.length;
  const scrollable = rows.length > visibleRows;
  return (
    <div className={className} style={{ ...typography.control, ...typography.value, color: colors.ink, ...style }}>
      <div tabIndex={scrollable ? 0 : undefined} role="region" aria-label={label + ' margins'}
        onScroll={event => setFirst(Math.max(0, Math.floor(event.currentTarget.scrollTop / rowHeight)))}
        style={{ overflowY: 'auto', maxHeight: (visibleRows + 1) * rowHeight, outlineOffset: 2 }}>
        <div style={{ ...grid, ...typography.caption, position: 'sticky', top: 0, zIndex: 1, fontWeight: 700,
          color: colors.muted, background: 'white', borderBottom: '1px solid ' + colors.line }}>
          <span style={truncate}>{label}</span>
          <span style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 4, minWidth: 0 }}>
            <span style={{ ...truncate, color: colors.dem }}>{extent > 0 && format(-extent)}</span>
            <span>{format(0)}</span>
            <span style={{ ...truncate, color: colors.rep, textAlign: 'right' }}>{extent > 0 && format(extent)}</span>
          </span>
          <span style={{ textAlign: 'right' }}>Margin</span>
        </div>
        {!rows.length && <div role="status" style={{ padding: 8, color: colors.muted }}>No data</div>}
        <div role="list" style={{ position: 'relative', height: rows.length * rowHeight }}>
          {rows.slice(start, end).map(({ id, label, margin }, offset) => {
            const index = start + offset;
            const value = finite(margin) ? margin : null;
            const color = !value ? colors.muted : value < 0 ? colors.dem : colors.rep;
            const text = value == null ? 'No data' : format(value);
            return (
              <div key={id} role="listitem" aria-posinset={index + 1} aria-setsize={rows.length}
                style={{ ...grid, position: 'absolute', insetInline: 0, top: index * rowHeight,
                  background: index % 2 ? 'color-mix(in srgb, currentColor 3%, transparent)' : undefined }}>
                <span title={label} style={{ ...truncate, fontWeight: 600 }}>{label}</span>
                <MarginBar value={value} extent={extent} color={color} />
                <span title={text} style={{ ...truncate, color, fontWeight: 700, textAlign: 'right' }}>{text}</span>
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
