import type { Story } from '@ladle/react';
import { Borders, Fill, Map, STATES, marginLegend, stateName, type MapEvent } from '@models/map';
import { ElectoralBar, Legend, SeatsBar, Segmented, Select, Slider, Toggle, Tooltip, typography, useParam } from '@models/ui';
import { useMemo, useState, type CSSProperties } from 'react';
import { PRESIDENT_2024, PRESIDENT_2024_COUNTIES } from './fixtures/results.ts';

const stack: CSSProperties = { display: 'grid', gap: 22, maxWidth: 760, marginInline: 'auto', padding: '20px 16px' };
const heading: CSSProperties = { ...typography.heading, margin: 0 };
const party = (v: number) => v > 0 ? 'D' : 'R';
const swingLabel = (v: number) => v ? `${party(v)} +${Math.abs(v).toFixed(1)} pp` : 'No change';

export const Controls: Story = () => {
  const swing = useParam('swing', 0, { label: 'Uniform swing', min: -10, max: 10, step: 0.5 });
  const level = useParam('level', 'State', { label: 'Geography', options: ['State', 'County', 'District'] });
  const visible = useParam('visible', true, { label: 'Enable swing' });
  return (
    <div style={{ ...stack, maxWidth: 380 }}>
      <h2 style={heading}>Scenario controls</h2>
      <Segmented param={level} />
      <Select param={level} />
      <Slider param={swing} format={swingLabel} disabled={!visible.value} />
      <Toggle param={visible} />
      <output>{level.value} · {swingLabel(visible.value ? swing.value : 0)}</output>
    </div>
  );
};

export const Majority: Story = () => {
  const dem = useParam('dem', 243, { label: 'Democratic electoral votes', min: 0, max: 508 });
  return (
    <div style={{ ...stack, maxWidth: 540 }}>
      <h2 style={heading}>Electoral votes</h2>
      <ElectoralBar dem={dem.value} rep={508 - dem.value} />
      <Slider param={dem} />
      <h2 style={heading}>House seats</h2>
      <SeatsBar dem={217} rep={218} total={435} />
      <small style={{ fontFamily: typography.body.fontFamily }}>Illustrative allocations for testing the majority threshold.</small>
    </div>
  );
};

const states = Object.fromEntries(STATES.map(([, postal, name]) => [postal, name]));
const legend = marginLegend({ showMissing: false });

/** A local model with no host and no browser data dependencies beyond the gallery's shape fixtures. */
export const SwingMap: Story = () => {
  const swing = useParam('swing', 0, { label: 'Uniform margin swing', min: -10, max: 10, step: 0.5 });
  const level = useParam('level', 'State', { label: 'Geography', options: ['State', 'County'] });
  const focus = useParam('focus', 'US', { label: 'Focus', options: ['US', ...Object.keys(states)] });
  const borders = useParam('borders', true, { label: 'Show state borders' });
  const [hovered, setHovered] = useState<MapEvent>();

  const geography = level.value === 'State' ? 'state' : 'county';
  const values = useMemo(() => {
    const base = geography === 'state' ? PRESIDENT_2024 : PRESIDENT_2024_COUNTIES;
    return Object.fromEntries(Object.entries(base).map(([id, margin]) => [
      id, Math.min(1, Math.max(-1, margin + swing.value / 100)),
    ]));
  }, [geography, swing.value]);

  return (
    <div style={stack}>
      <header>
        <h2 style={heading}>Presidential margin scenario</h2>
        <p style={{ ...typography.body, margin: '4px 0 0' }}>Apply a uniform shift to rounded 2024 margins. This model shows percentage points.</p>
      </header>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', alignItems: 'center', gap: 16 }}>
        <Segmented param={level} />
        <Select param={focus} format={v => states[v] ?? 'United States'} />
        <Slider param={swing} format={swingLabel} />
      </div>
      <div style={{ position: 'relative' }}>
        <Map geography={geography} focus={focus.value === 'US' ? null : focus.value}
          onFocusChange={postal => focus.setValue(postal ?? 'US')} onHover={setHovered}>
          <Fill values={values} />
          {borders.value && <Borders level="state" width={1.2} />}
        </Map>
        {hovered && (
          <Tooltip x={hovered.x} y={hovered.y}>
            <strong>{hovered.unit.level === 'state' ? stateName(hovered.unit.id) : hovered.unit.name}</strong>
            <div>{hovered.unit.value == null ? 'No data' : hovered.unit.value === 0 ? 'Tie' : swingLabel(100 * hovered.unit.value)}</div>
          </Tooltip>
        )}
      </div>
      <Legend scale={legend} label="Margin in percentage points" />
      <Toggle param={borders} />
    </div>
  );
};
SwingMap.storyName = 'Interactive swing map';
