import type { Story } from '@ladle/react';
import { Borders, Cities, Fill, Focused, Map, MapRendererContext, type Bounds } from '@models/map';
import { Toggle, colors, typography, useParam } from '@models/ui';
import { useState } from 'react';
import census from './fixtures/metros/atlanta/census.json';
import overture from './fixtures/metros/atlanta/overture.json';
import './map.atlanta.css';

export default { title: 'Map' };

const frames = {
  Metro: census.bounds as Bounds,
  Perimeter: [1053000, -371500, 1082000, -333000],
  City: [1057300, -363000, 1075300, -344000],
} satisfies Record<string, Bounds>;

// The Census place point is west of downtown. Anchor the city at Five Points.
const atlanta = [{ ...overture.center, name: 'Atlanta' }];
const suburbs = census.suburbs.slice(0, 26);
const neighborhoods = overture.neighborhoods.slice(0, 8);
const urbanArea = census.rings.join('');
const roads = overture.highways.join('');
const perimeter = overture.perimeter.join('');
const halo = '#fffefa';
const road = '#a46438';
const belt = '#804123';
const urban = '#88bfaa';

function Highways() {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={roads} stroke={halo} strokeWidth={3.4} vectorEffect="non-scaling-stroke" />
      <path d={roads} stroke={road} strokeWidth={1.35} vectorEffect="non-scaling-stroke" />
      <path d={perimeter} stroke={halo} strokeWidth={4} vectorEffect="non-scaling-stroke" />
      <path d={perimeter} stroke={belt} strokeWidth={2.1} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export const Atlanta: Story = () => {
  const [view, setView] = useState<keyof typeof frames>('Metro');
  const [county, setCounty] = useState<string>();
  const footprint = useParam('urban', true, { label: 'Urban extent' });
  const highways = useParam('highways', true, { label: 'Highways' });
  const towns = useParam('suburbs', true, { label: 'Suburbs' });
  const local = useParam('neighborhoods', true, { label: 'Neighborhoods' });
  const wide = view === 'Metro';
  const layers = [
    { param: footprint, color: urban, width: 18, height: 12 },
    { param: highways, color: belt, width: 18, height: 2 },
    { param: towns, color: '#224d40', width: 8, height: 8 },
    { param: local, color: '#554775', width: 8, height: 8 },
  ];

  return (
    <section className="atlanta-story">
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ ...typography.heading, fontFamily: 'var(--models-font-serif)', fontSize: 34, margin: 0 }}>
          Atlanta<span style={{ fontWeight: 400, color: colors.muted }}>, Georgia</span>
        </h2>
        <div role="group" aria-label="Map view" style={{ display: 'flex', background: '#eef1ee', borderRadius: 8, padding: 3 }}>
          {(Object.keys(frames) as (keyof typeof frames)[]).map(name => (
            <button key={name} type="button" aria-pressed={view === name} onClick={() => { setView(name); setCounty(undefined); }}
              style={{ ...typography.control, fontWeight: 600, border: 0, padding: '8px 14px', borderRadius: 6,
                cursor: 'pointer', color: view === name ? 'white' : colors.ink, background: view === name ? colors.accent : 'transparent' }}>
              {name}
            </button>
          ))}
        </div>
      </header>
      <div className="atlanta-body">
        <MapRendererContext.Provider value="svg">
          <Map geography="county" focus="atlanta" metroBounds={frames[view]} clickToFocus={false}
            aria-label="Atlanta and surrounding counties" padding={18} water={false}
            style={{ height: 'clamp(365px, min(74vh, 125cqw), 740px)', backgroundColor: '#f6f5ef', borderRadius: 8 }}
            onHover={e => setCounty(e?.unit.name)} onClick={e => setCounty(e.unit.name)}
            svgOverlay={<>
              {footprint.value && <path d={urbanArea} fillRule="evenodd" fill={urban} fillOpacity={0.62} />}
              {highways.value && <Highways />}
            </>}>
            <Focused>
              <Fill color="#f6f5ef" />
              <Borders color="#b5b9ad" width={0.85} />
            </Focused>
            {towns.value && <Cities cities={wide ? suburbs : census.suburbs} color="#224d40" halo={halo} fontSize={13} />}
            {local.value && <Cities cities={wide ? neighborhoods : overture.neighborhoods}
              fontSize={11.5} color="#554775" halo={halo} />}
            <Cities cities={atlanta} color="#112e25" halo={halo} fontSize={18} />
          </Map>
        </MapRendererContext.Provider>
        <div className="atlanta-layers">
          <div style={{ ...typography.label, color: colors.muted }}>Map layers</div>
          <div className="atlanta-switches">
            {layers.map(({ param, color, width, height }) => (
              <div key={param.schema.name}>
                <Toggle param={param} style={{ fontSize: 'clamp(12px, 2cqw, 14px)', gap: 6 }} />
                <span aria-hidden="true" style={{ opacity: param.value ? 1 : 0.25, background: color, width, height,
                  borderRadius: width === height ? '50%' : 2 }} />
              </div>
            ))}
          </div>
        </div>
        <div className="atlanta-key">
          <output style={{ fontWeight: 600 }}>{county ?? 'Hover or tap a county'}</output>
          <div style={{ ...typography.caption, color: colors.muted }}>
            {footprint.value && 'Green shows the 2020 Census urban area. '}
            {highways.value && view !== 'City' && 'The darker loop is I‑285.'}
          </div>
        </div>
      </div>
      <footer style={{ ...typography.caption, color: colors.muted }}>
        <a href="https://www.census.gov/programs-surveys/geography/guidance/geo-areas/urban-rural.html" style={{ color: 'inherit' }}>U.S. Census Bureau</a>
        {' · '}<a href="https://docs.overturemaps.org/attribution/" style={{ color: 'inherit' }}>Overture Maps Foundation</a>
        {' · '}<a href="https://www.openstreetmap.org/copyright" style={{ color: 'inherit' }}>© OpenStreetMap contributors</a>
      </footer>
    </section>
  );
};
