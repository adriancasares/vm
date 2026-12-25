import type { Story } from '@ladle/react';
import { useRef, useState } from 'react';
import { Borders, Cities, Fill, Labels, Map, MapRendererContext, type MapNavigation, type MapView } from '@models/map';
import { Toggle, useParam } from '@models/ui';
import { anchors, details, inView, metros, otherCities } from './fixtures/metros/index.ts';
import './map.free.css';

export default { title: 'Map' };

const halo = '#fffffc';
const countyName = (_: string, name: string) => name.replace(/ County$/, '');
const renderer = (new URLSearchParams(location.search).get('renderer') ?? 'progressive') as 'progressive' | 'webgl' | 'svg';
const density = { Minimal: -2, Balanced: 0, Detailed: 2 };

function Roads({ roads, belt }: typeof metros[number]) {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={roads} stroke={halo} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      <path d={roads} stroke="#b16b38" strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
      <path d={belt} stroke={halo} strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <path d={belt} stroke="#854323" strokeWidth={1.9} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export const FreeNavigation: Story = () => {
  // Read by perf/navigation.mjs.
  const work = (globalThis as { work?: { storyRenders: number } }).work;
  if (work) work.storyRenders++;
  const nav = useRef<MapNavigation>(null);
  const [enabled, setEnabled] = useState(() => metros.map(() => true));
  const [view, setView] = useState<MapView>({ bounds: metros[0].bounds, zoom: 5 });
  const [county, setCounty] = useState<string>();
  const [amount, setAmount] = useState<keyof typeof density>('Balanced');
  const urban = useParam('urban', true, { label: 'Urban extent' });
  const highways = useParam('highways', true, { label: 'Highways' });
  const suburbs = useParam('suburbs', true, { label: 'Suburbs' });
  const local = useParam('local', true, { label: 'Neighborhoods' });
  const counties = useParam('counties', false, { label: 'County names' });
  const [x0, y0, x1, y1] = view.bounds;
  const span = Math.max(x1 - x0, y1 - y0);
  // Fade out local detail as we return to regional scale.
  const opacity = Math.min(1, Math.max(0, (500000 - span) / 240000));
  const nearby = metros.map(m => opacity > 0 && inView(view, m.bounds));
  const active = nearby.map((near, i) => near && enabled[i]);
  const here = nearby.indexOf(true);
  const level = Math.floor(Math.log2(220000 / span) * 1.5) + density[amount];
  const rank = Math.min(6, Math.max(0, level + 1));
  const showLocal = local.value && level >= 2;
  const updateView = (next: MapView) => {
    setView(next);
    setCounty(undefined);
  };
  return (
    <section className="free-map">
      <header>
        <h2>Free navigation</h2>
        <span>Drag to pan · Scroll or pinch to zoom</span>
      </header>
      <div className="free-layout">
        <div className="free-stage">
          <MapRendererContext.Provider value={renderer}>
            <Map geography="county" navigation="free" navigationRef={nav} initialBounds={metros[0].bounds}
              onViewChange={updateView} aria-label="Explore US metros" padding={16}
              style={{ height: 'clamp(360px, min(74vh, 118cqw), 750px)', backgroundColor: '#daebef' }}
              onHover={e => setCounty(e?.unit.name)} onClick={e => setCounty(e.unit.name)}
              svgOverlay={metros.map((m, i) => active[i] && (
                <g key={m.name} data-metro={m.name} opacity={opacity}>
                  {urban.value && <path d={m.urban} fillRule="evenodd" fill="#88bfaa" fillOpacity={0.6} />}
                  {highways.value && <Roads {...m} />}
                </g>
              ))}>
              <Fill color="#f7f6f0" />
              <Borders color="#babdb2" width={0.75} minZoom={1.8} />
              <Borders level="state" color="#808e84" width={1.1} />
              {showLocal && details.map((d, i) => active[i] && (
                <Cities key={i} cities={d.local[Math.min(6, level)]} fontSize={12} color="#57467b" halo={halo} />
              ))}
              {suburbs.value && span < 360000 && details.map((d, i) => active[i] && (
                <Cities key={i} cities={d.towns[rank]} fontSize={13} color="#255746" halo={halo} />
              ))}
              <Cities national cities={otherCities} color="#264038" halo={halo} fontSize={12.5} />
              <Cities national cities={anchors} color="#142f28" halo={halo} fontSize={view.zoom < 3 ? 13 : 17} />
              {counties.value && <Labels text={countyName} color="#63675e" halo={halo} minZoom={4} fontSize={13} />}
            </Map>
          </MapRendererContext.Provider>
          <div className="free-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => nav.current?.zoomBy(1)}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => nav.current?.zoomBy(-1)}>−</button>
            <button type="button" aria-label="National view" onClick={() => nav.current?.fit()}>US</button>
          </div>
          <div className="free-status">
            <span>{county ?? (here < 0 ? 'US map' : metros[here].name + (enabled[here] ? ' · Detail on' : ' · Detail off'))}</span>
            <span>{(2 ** view.zoom).toFixed(1)}×</span>
          </div>
        </div>
        <div className="free-coverage">
          <h3>Metro detail</h3>
          <div className="free-choices">
            {metros.map((m, i) => (
              <div key={m.name} data-near={nearby[i]}>
                <label>
                  <input type="checkbox" checked={enabled[i]}
                    onChange={() => setEnabled(prev => prev.map((v, j) => i === j ? !v : v))} />
                  {m.name}
                </label>
                <button type="button" aria-label={'Go to ' + m.name} title={'Go to ' + m.name}
                  onClick={() => nav.current?.fit(m.bounds)}>↗</button>
              </div>
            ))}
          </div>
          <p>Check to show detail when nearby. Use ↗ to visit.</p>
        </div>
        <div className="free-layers">
          <h3>Map layers</h3>
          <div className="free-switches">
            {[urban, highways, suburbs, local, counties].map(param => (
              <div key={param.schema.name}>
                <Toggle param={param} style={{ gap: 7, fontSize: 'clamp(12px, 2cqw, 14px)' }} />
                <span aria-hidden="true" className={'free-key ' + param.schema.name} />
              </div>
            ))}
          </div>
          <label className="free-density">Label density
            <select value={amount} onChange={e => setAmount(e.target.value as keyof typeof density)}>
              {Object.keys(density).map(k => <option key={k}>{k}</option>)}
            </select>
          </label>
          {here >= 0 && <button type="button" className="free-city" onClick={() => nav.current?.fit(metros[here].city)}>
            Zoom to central {metros[here].name}
          </button>}
          <p>{here < 0 ? 'Move closer to a supported metro for local layers.'
            : !enabled[here] ? 'Local layers are off here.'
            : local.value && !showLocal ? 'Zoom in for neighborhood names.'
            : urban.value ? 'Green marks the Census urban area.' : 'Hover or tap to identify a county.'}</p>
        </div>
      </div>
      <footer>
        <a href="https://www.census.gov/programs-surveys/geography/guidance/geo-areas/urban-rural.html">U.S. Census Bureau</a>
        {' · '}<a href="https://docs.overturemaps.org/attribution/">Overture Maps Foundation</a>
        {' · '}<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
      </footer>
    </section>
  );
};
