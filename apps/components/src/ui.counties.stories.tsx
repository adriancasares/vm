import type { Story } from '@ladle/react';
import { statePostal, useGeometry, type Geometry } from '@models/map';
import { colors, Select, typography, useParam } from '@models/ui';
import { useMemo } from 'react';

export default { title: 'UI' };

function CountyPicker({ counties }: { counties: Geometry }) {
  const { labels, options } = useMemo(() => {
    const labels = Object.fromEntries(counties.ids.map((id, i) =>
      [id, `${counties.names[i]}, ${statePostal(counties.states[i])}`]));
    const options = [...counties.ids].sort((a, b) => labels[a].localeCompare(labels[b]));
    return { labels, options };
  }, [counties]);
  const county = useParam('county', '04013', { label: 'County', options });
  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 380, margin: '32px auto', padding: 16 }}>
      <h2 style={{ ...typography.heading, margin: 0 }}>County lookup</h2>
      <p style={{ ...typography.body, margin: 0 }}>
        Search {options.length.toLocaleString('en-US')} areas by name, state abbreviation or FIPS code.
      </p>
      <Select param={county} format={id => labels[id]} renderOption={(id, label) => <>
        <span style={{ ...typography.code, fontSize: 12, color: colors.accent, padding: '3px 6px',
          background: '#e5f2eb', borderRadius: 4 }}>{id}</span>
        <span>{label}</span>
      </>} />
    </div>
  );
}

export const CountySearch: Story = () => {
  const { geometry, error } = useGeometry('county');
  if (error) return <p role="alert">{error.message}</p>;
  return geometry ? <CountyPicker counties={geometry} /> : <p>Loading counties…</p>;
};
