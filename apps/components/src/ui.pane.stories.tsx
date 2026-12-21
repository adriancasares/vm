import { useEffect, useState } from 'react';
import type { Story } from '@ladle/react';
import { Borders, Fill, Map, marginLegend, stateFips, stateName } from '@models/map';
import { colors, Pane as Workspace, Slider, Toggle, typography, useParam, type PaneProps } from '@models/ui';
import { PRESIDENT_2024 } from './fixtures/results.ts';

export default { title: 'UI' };

const legend = marginLegend({ showMissing: false });
const margin = (pp: number) => pp === 0 ? 'Tie' : (pp > 0 ? 'D +' : 'R +') + Math.abs(pp).toFixed(1);

export const Pane: Story = () => <PaneDemo primary />;
export const SplitPanes: Story = () => <PaneDemo primary={false} />;

function PaneDemo({ primary }: { primary: boolean }) {
  const [screen] = useState(() => matchMedia('(max-width: 760px)'));
  const [narrow, setNarrow] = useState(screen.matches);
  useEffect(() => {
    const update = () => setNarrow(screen.matches);
    screen.addEventListener('change', update);
    return () => screen.removeEventListener('change', update);
  }, [screen]);
  const swing = useParam('swing', 0, { label: 'Uniform swing', min: -10, max: 10, step: 0.5 });
  const borders = useParam('borders', true, { label: 'State borders' });
  const results = Object.entries(PRESIDENT_2024).map(([id, value]) => ({
    id, pp: Math.round(value * 1000) / 10 + swing.value,
  })).sort((a, b) => Math.abs(a.pp) - Math.abs(b.pp));
  const values = Object.fromEntries(results.map(({ id, pp }) => [id, pp / 100]));

  const layout = (primary ? {
    primary: 'map', positions: narrow ? ['bottom', 'left', 'right', 'pip'] : ['right', 'left', 'bottom', 'pip'],
  } : {
    limits: { maxPanes: 2, splits: [narrow ? 'horizontal' : 'vertical'],
      tabs: narrow ? ['horizontal', 'vertical'] : ['vertical', 'horizontal'], pictureInPicture: true },
    defaultLayout: { direction: narrow ? 'column' : 'row', ratio: 0.55, first: 'map',
      second: { tabs: ['controls', 'closest', 'notes'] } },
  }) satisfies Omit<PaneProps, 'children'>;
  return <div style={{ padding: '16px 8px' }}>
    <h1 style={{ ...typography.heading, margin: 0 }}>Presidential swing</h1>
    <p style={{ ...typography.control, color: colors.muted, margin: '6px 0 20px' }}>
      {primary
        ? 'Drag a grip or tab to a side or the bottom. Drop it over the map to float it.'
        : 'Drag a grip or tab to an edge to split, or to the center to group. Drag the divider to resize.'}
    </p>
    <Workspace {...layout} style={{ height: 'clamp(520px, 72vh, 740px)' }}>
      <Workspace.Item id="map" title="Map">
        <div style={{ display: 'grid', gridTemplateRows: '1fr auto', height: '100%' }}>
          <Map style={{ height: '100%', minHeight: 0 }} padding={16}>
            <Fill values={values} />
            {borders.value && <Borders level="state" width={1.2} />}
          </Map>
          <div style={{ padding: '0 20px 16px', ...typography.caption, color: colors.muted }}>
            <div style={{ display: 'flex', gap: 2 }}>
              {legend.colors.map(color => <span key={color} style={{ flex: 1, height: 8, background: color }} />)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
              <b style={{ color: colors.rep }}>R +15</b>Margin (pp)<b style={{ color: colors.dem }}>D +15</b>
            </div>
          </div>
        </div>
      </Workspace.Item>
      <Workspace.Item id="controls" title="Scenario" defaultPosition={primary && !narrow ? 'left' : undefined}>
        <div style={{ display: 'grid', gap: 14, padding: 18, minWidth: 180 }}>
          <Slider param={swing} format={pp => pp ? margin(pp) + ' pp' : 'No change'} />
          <Toggle param={borders} />
          <span style={{ ...typography.caption, color: colors.muted }}>Based on rounded 2024 state margins.</span>
        </div>
      </Workspace.Item>
      <Workspace.Item id="closest" title="Closest states">
        <div style={{ padding: '6px 18px', minWidth: 190 }}>
          {results.slice(0, 8).map(({ id, pp }, index) => (
            <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 10,
              borderBottom: '1px solid ' + colors.line, padding: '10px 0' }}>
              <span style={{ ...typography.caption, color: colors.muted }}>{index + 1}</span>
              {stateName(stateFips(id)!)}
              <b style={{ ...typography.value, marginLeft: 'auto', color: pp ? (pp > 0 ? colors.dem : colors.rep) : colors.ink }}>
                {margin(pp)}
              </b>
            </div>
          ))}
        </div>
      </Workspace.Item>
      <Workspace.Item id="notes" title="Notes">
        <textarea aria-label="Scenario notes" placeholder="Write a note, then move this panel…"
          style={{ ...typography.body, display: 'block', width: '100%', height: '100%', resize: 'none',
            boxSizing: 'border-box', border: 0, padding: 18, outlineOffset: -3, color: colors.ink }} />
      </Workspace.Item>
    </Workspace>
  </div>;
}
