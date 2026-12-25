import type { Story } from '@ladle/react';
import { useRef, useState } from 'react';
import {
  Borders, Cities, Fill, Labels, Map, MapRendererContext, MetroDetail, northTilt, useMetroAreas,
  type Bounds, type MapNavigation, type MapUnit, type MapView, type MetroDetailProps,
} from '@models/map';
import { Toggle, useParam } from '@models/ui';
import { PRESIDENT_2024_COUNTIES } from './fixtures/results.ts';
import './map.free.css';

export default { title: 'Map' };

// Any control can start from the address, such as ?story=map--free-navigation&renderer=svg&metros=off.
const query = new URLSearchParams(location.search);
const start = <T extends string>(name: string, options: readonly T[]) => options.find(o => o === query.get(name)) ?? options[0];

const renderers = { progressive: 'Auto', webgl: 'WebGL', svg: 'SVG' } as const;
const urbanStyles = { outline: 'Outline', fill: 'Tint', off: 'Off' } as const;
const densities = { balanced: 'Balanced', minimal: 'Minimal', detailed: 'Detailed' } as const;
const coverage = { all: 'All areas', pilot: 'First four', off: 'Off' } as const;
const bases = { margins: '2024 margins', plain: 'Plain' } as const;
const keys = <T extends object>(options: T) => Object.keys(options) as (keyof T & string)[];

const PILOT = ['03817', '22042', '51445', '77770'];
const ATLANTA: Bounds = [1016754, -411222, 1120891, -279740];
// Projected meters, such as bounds=1016754,-411222,1120891,-279740. Used by perf/navigation.mjs.
const given = query.get('bounds')?.split(',').map(Number);
const START = given?.length === 4 && given.every(Number.isFinite) ? given as unknown as Bounds : ATLANTA;
const countyName = (_: string, name: string) => name.replace(/ County$/, '');
const margin = (m?: number) => m === undefined ? 'No data' : m === 0 ? 'Tied' : `${m > 0 ? 'D' : 'R'}+${(Math.abs(m) * 100).toFixed(1)}`;

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void;
}) {
  return (
    <label className="free-choice">{label}
      <select value={value} onChange={e => onChange(e.target.value as T)}>
        {keys(options).map(k => <option key={k} value={k}>{options[k]}</option>)}
      </select>
    </label>
  );
}

/** The standard county map, free to move, with optional local detail for large metros. */
export const FreeNavigation: Story = () => {
  // Read by perf/navigation.mjs.
  const work = (globalThis as { work?: { storyRenders: number } }).work;
  if (work) work.storyRenders++;
  const nav = useRef<MapNavigation>(null);
  const areas = useMetroAreas();
  const [view, setView] = useState<MapView>({ bounds: START, zoom: 5 });
  const [unit, setUnit] = useState<MapUnit>();
  const [tilt, setTilt] = useState(Number(query.get('tilt')) || 0);
  const [renderer, setRenderer] = useState(() => start('renderer', keys(renderers)));
  const [metros, setMetros] = useState(() => start('metros', keys(coverage)));
  const [base, setBase] = useState(() => start('base', keys(bases)));
  const [urban, setUrban] = useState(() => start('urban', keys(urbanStyles)));
  const [density, setDensity] = useState<NonNullable<MetroDetailProps['density']>>(() => start('density', keys(densities)));
  const highways = useParam('highways', true, { label: 'Highways' });
  const suburbs = useParam('suburbs', true, { label: 'Suburbs' });
  const neighborhoods = useParam('neighborhoods', true, { label: 'Neighborhoods' });
  const counties = useParam('counties', false, { label: 'County names' });

  const middle: [number, number] = [(view.bounds[0] + view.bounds[2]) / 2, (view.bounds[1] + view.bounds[3]) / 2];
  const here = areas.find(({ bounds: [l, b, r, t] }) => view.zoom > 3 && middle[0] > l && middle[0] < r && middle[1] > b && middle[1] < t);
  const visit = (id: string) => {
    const area = areas.find(a => a.id === id);
    if (!area) return;
    // A tilt set for one place is wrong for another.
    setTilt(0);
    nav.current?.fit(area.bounds);
  };
  const plain = base === 'plain';
  return (
    <section className="free-map">
      <header>
        <h2>Free navigation</h2>
        <span>Drag to pan · Scroll or pinch to zoom</span>
      </header>
      <div className="free-layout">
        <div className="free-stage">
          <MapRendererContext.Provider value={renderer}>
            <Map key={renderer} geography="county" navigation="free" navigationRef={nav} initialBounds={START} tilt={tilt}
              onViewChange={setView} aria-label="Explore US counties" padding={16}
              style={{ height: 'clamp(360px, min(74vh, 118cqw), 750px)' }}
              onHover={e => setUnit(e?.unit)} onClick={e => setUnit(e.unit)}>
              {plain ? <Fill color="#e4e1d8" /> : <Fill values={PRESIDENT_2024_COUNTIES} />}
              <Borders level="county" width={0.4} color={[255, 255, 255, 110]} minZoom={1} />
              <Borders level="state" width={1.1} outline />
              <Cities national />
              {metros !== 'off' && (
                <MetroDetail only={metros === 'pilot' ? PILOT : undefined} urban={urban !== 'off' && urban} density={density}
                  highways={highways.value} suburbs={suburbs.value} neighborhoods={neighborhoods.value} />
              )}
              {counties.value && <Labels level="county" text={countyName} minZoom={4} />}
            </Map>
          </MapRendererContext.Provider>
          <div className="free-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => nav.current?.zoomBy(1)}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => nav.current?.zoomBy(-1)}>−</button>
            <button type="button" aria-label="National view" onClick={() => { setTilt(0); nav.current?.fit(); }}>US</button>
            <button type="button" aria-label="North up" aria-pressed={tilt !== 0} title="Turn the map so north is up here"
              onClick={() => setTilt(tilt ? 0 : northTilt(middle))}>N</button>
          </div>
        </div>
        <div className="free-status" aria-live="polite">
          <span>{unit ? unit.name : 'Hover or tap a county'}</span>
          <span>{unit && !plain ? margin(unit.value) : ''}</span>
          <span>{here?.name ?? ''}</span>
          <span>{(2 ** view.zoom).toFixed(1)}×</span>
        </div>
        <div className="free-panel">
          <label className="free-choice">Go to
            <select value="" onChange={e => visit(e.target.value)}>
              <option value="">Choose a metro</option>
              {[...areas].sort((a, b) => a.name.localeCompare(b.name)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <Choice label="Metro detail" options={coverage} value={metros} onChange={setMetros} />
          <Choice label="Urban area" options={urbanStyles} value={urban} onChange={setUrban} />
          <Choice label="Names" options={densities} value={density} onChange={setDensity} />
          <Choice label="Colors" options={bases} value={base} onChange={setBase} />
          <Choice label="Renderer" options={renderers} value={renderer} onChange={setRenderer} />
          <div className="free-switches">
            {[highways, suburbs, neighborhoods, counties].map(param => <Toggle key={param.schema.name} param={param} />)}
          </div>
        </div>
      </div>
    </section>
  );
};
