import type { CSSProperties } from 'react';

interface Presentation {
  className?: string;
  style?: CSSProperties;
}

export interface LegendProps<T extends string | number> extends Presentation {
  /** One CSS color per label, in display order. */
  scale: { domain: readonly T[]; colors: readonly string[] };
  format?: (value: T) => string;
  label?: string;
}

export function Legend<T extends string | number>({ scale, format = String, label = 'Legend', className, style }: LegendProps<T>) {
  const { domain, colors } = scale;
  if (domain.length !== colors.length) throw new Error('Legend needs one color per label');
  return (
    <ul aria-label={label} className={className} style={{
      listStyle: 'none', display: 'flex', flexWrap: 'wrap', margin: 0, padding: 0, gap: '10px 3px',
      fontSize: 12, fontVariantNumeric: 'tabular-nums', ...style,
    }}>
      {domain.map((value, i) => (
        <li key={i} style={{ display: 'grid', gap: 5, minWidth: 'max-content', flex: '1 0 56px', textAlign: 'center' }}>
          <span aria-hidden="true" style={{ height: 10, borderRadius: 2, backgroundColor: colors[i], boxShadow: 'inset 0 0 0 1px #0001' }} />
          <span>{format(value)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface SeatsBarProps extends Presentation {
  dem: number;
  rep: number;
  /** Remaining seats are shown as unassigned. */
  total: number;
  label?: string;
}

const demColor = 'var(--models-dem, #3562aa)';
const repColor = 'var(--models-rep, #b83e37)';

export function SeatsBar({ dem, rep, total, label = 'Seats', className, style }: SeatsBarProps) {
  if (![dem, rep, total].every(Number.isSafeInteger) || total < 1 || dem < 0 || rep < 0 || dem + rep > total) {
    throw new Error('Seat counts must be nonnegative integers within a positive total');
  }
  const remaining = total - dem - rep;
  const majority = Math.floor(total / 2) + 1;
  const amount: CSSProperties = { display: 'block', fontSize: '1.8em', lineHeight: 1.15 };
  return (
    <section aria-label={label} className={className} style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums', ...style }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'end', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>Democratic<strong style={{ ...amount, color: demColor }}>{dem}</strong></div>
        <div style={{ textAlign: 'center', fontSize: '0.9em' }}>
          <b>{majority}</b> to win
          {remaining > 0 && <div>{remaining} unassigned</div>}
        </div>
        <div style={{ textAlign: 'right' }}>Republican<strong style={{ ...amount, color: repColor }}>{rep}</strong></div>
      </div>
      <div aria-hidden="true" style={{ position: 'relative', marginTop: 10, paddingBlock: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', background: '#96969b55', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ width: `${(dem / total) * 100}%`, height: 16, background: demColor }} />
          <div style={{ width: `${(rep / total) * 100}%`, height: 16, background: repColor }} />
        </div>
        <span style={{ position: 'absolute', left: '50%', insetBlock: 0, width: 2,
          transform: 'translateX(-50%)', backgroundColor: 'currentColor', boxShadow: '0 0 0 1px #ffffff88' }} />
      </div>
    </section>
  );
}

export type ElectoralBarProps = Omit<SeatsBarProps, 'total'> & { total?: number };

export function ElectoralBar({ total = 538, label = 'Electoral votes', ...rest }: ElectoralBarProps) {
  return <SeatsBar {...rest} total={total} label={label} />;
}
