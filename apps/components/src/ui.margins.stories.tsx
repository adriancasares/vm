import type { Story } from '@ladle/react';
import { statePostal, useGeometry } from '@models/map';
import { colors, MarginChart, Select, Toggle, typography, useParam } from '@models/ui';
import { syntheticDistrict } from './fixtures/results.ts';

export default { title: 'UI' };

const format = (points: number) => points === 0 ? 'Tie' : (points < 0 ? 'D+' : 'R+') + Math.abs(points).toFixed(1);

export const HouseMargins: Story = () => {
  const { geometry, error } = useGeometry('cd');
  const order = useParam('order', 'District', { label: 'Sort by', options: ['District', 'Closest first', 'D to R'] });
  const close = useParam('close', true, { label: 'Within 5 points' });
  const fit = useParam('fitScale', false, { label: 'Adjust to scale' });

  // Exclude DC's non-voting delegate. The fixture uses D minus R, so negate for D on the left.
  const rows = (geometry?.ids ?? []).filter(id => id !== '1198').map(id => ({
    id,
    label: statePostal(id.slice(0, 2)) + '-' + (id.endsWith('00') ? 'AL' : id.slice(2)),
    margin: Math.round(-syntheticDistrict(id) * 1000) / 10,
  })).filter(row => !close.value || Math.abs(row.margin) <= 5);
  const limit = useParam('topN', 'All', {
    label: 'Top N', options: ['All', ...rows.map((_, i) => String(i + 1))],
  });
  if (error) return <p role="alert">{error.message}</p>;
  if (!geometry) return <p>Loading districts…</p>;
  const topN = limit.value === 'All' ? undefined : Number(limit.value);
  rows.sort((a, b) => {
    if (order.value === 'Closest first') return Math.abs(a.margin) - Math.abs(b.margin);
    if (order.value === 'D to R') return a.margin - b.margin;
    return a.label.localeCompare(b.label);
  });

  return (
    <section style={{ display: 'grid', gap: 18, maxWidth: 680, margin: '24px auto', paddingInline: 12 }}>
      <header>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
          <h2 style={{ ...typography.heading, margin: 0 }}>U.S. House margins</h2>
          <span style={typography.caption}>{topN ?? rows.length} of 435 races</span>
        </div>
        <p style={{ ...typography.body, margin: '4px 0 0', color: colors.muted }}>
          Simulated leads in percentage points.
        </p>
      </header>
      <div style={{ display: 'flex', gap: 14, alignItems: 'end', flexWrap: 'wrap' }}>
        <Select param={order} style={{ flex: '1 1 140px', maxWidth: 200 }} />
        <Select param={limit} style={{ width: 108 }} />
        <Toggle param={close} style={{ minHeight: 38 }} />
        <Toggle param={fit} variant="button" style={{ minHeight: 38 }} />
      </div>
      <MarginChart key={order.value + close.value + limit.value} label="District" rows={rows} format={format}
        topN={topN} fitScale={fit.value} minExtent={close.value ? 5 : 80} visibleRows={12} />
    </section>
  );
};
