import type { Story } from '@ladle/react';
import { Borders, Cities, Fill, Focused, Labels, Map, MapRendererContext, State, stateName, type MapEvent } from '@models/map';
import { useState } from 'react';
import { PRESIDENT_2024, PRESIDENT_2024_COUNTIES } from './fixtures/results.ts';

const countyName = (_id: string, name: string) => name.replace(/ County$/, '');

const margin = (value: number | undefined) => value == null ? null
  : value === 0 ? 'Tie' : `${value > 0 ? 'D' : 'R'}+${Math.abs(value * 100).toFixed(1)}`;
const stateMargins = Object.fromEntries(Object.entries(PRESIDENT_2024).map(([id, value]) => [id, margin(value)]));
const countyMargin = (id: string) => margin(PRESIDENT_2024_COUNTIES[id]);

export const MapLabels: Story = () => {
  const [focus, setFocus] = useState<string>();
  const [hover, setHover] = useState<MapEvent>();
  const [renderer, setRenderer] = useState<'svg' | 'webgl' | 'progressive'>('svg');
  const [labels, setLabels] = useState(true);
  const [boxes, setBoxes] = useState(false);
  const [counties, setCounties] = useState(false);
  const [subtitles, setSubtitles] = useState(false);
  const [cities, setCities] = useState(true);
  const [national, setNational] = useState(false);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <button type="button" disabled={!focus} onClick={() => setFocus(undefined)}>National view</button>
        <label>
          <input type="checkbox" checked={focus ? counties : labels}
            onChange={e => (focus ? setCounties : setLabels)(e.target.checked)} /> {focus ? 'County' : 'State'} labels
        </label>
        <label>
          <input type="checkbox" checked={subtitles && (focus ? counties : labels)}
            onChange={e => {
              setSubtitles(e.target.checked);
              if (e.target.checked) (focus ? setCounties : setLabels)(true);
            }} /> 2024 margins
        </label>
        {!focus && <label>
          <input type="checkbox" disabled={!labels} checked={boxes} onChange={e => setBoxes(e.target.checked)} /> Northeast boxes
        </label>}
        <label><input type="checkbox" checked={cities} onChange={e => setCities(e.target.checked)} /> Cities</label>
        {!focus && <label>
          <input type="checkbox" disabled={!cities} checked={national} onChange={e => setNational(e.target.checked)} /> National cities
        </label>}
        <select aria-label="Renderer" value={renderer} onChange={e => setRenderer(e.target.value as typeof renderer)}>
          <option value="svg">SVG</option>
          <option value="webgl">WebGL</option>
          <option value="progressive">Progressive</option>
        </select>
        <span>{hover ? `${stateName(hover.unit.state)} · ${hover.unit.id}` : focus ? 'Hover the map' : 'Click a state to zoom in'}</span>
      </div>
      <MapRendererContext.Provider value={renderer}>
        <Map northeastLabels={boxes ? 'boxes' : 'lines'} focus={focus ?? null} onFocusChange={setFocus} onHover={setHover}>
          <Fill values={PRESIDENT_2024} />
          <Borders />
          {!focus && labels && <Labels subtitle={subtitles ? stateMargins : undefined} />}
          {!focus && labels && <State id="TX" label="Texas" subtitle={subtitles ? stateMargins.TX ?? undefined : undefined} />}
          <Focused>
            <Borders level="county" width={0.6} />
            {counties && <Labels level="county" text={countyName} subtitle={subtitles ? countyMargin : undefined} />}
            {cities && <Cities />}
          </Focused>
          {!focus && cities && national && <Cities national />}
        </Map>
      </MapRendererContext.Provider>
    </div>
  );
};
MapLabels.storyName = 'Labels';
