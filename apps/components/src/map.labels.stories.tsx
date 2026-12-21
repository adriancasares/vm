import type { Story } from '@ladle/react';
import { Borders, Fill, Focused, Labels, Map, MapRendererContext, State, stateName, type MapEvent } from '@models/map';
import { useState } from 'react';
import { PRESIDENT_2024 } from './fixtures/results.ts';

export const MapLabels: Story = () => {
  const [focus, setFocus] = useState<string>();
  const [hover, setHover] = useState<MapEvent>();
  const [renderer, setRenderer] = useState<'svg' | 'webgl' | 'progressive'>('svg');
  const [labels, setLabels] = useState(true);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <button type="button" disabled={!focus} onClick={() => setFocus(undefined)}>National view</button>
        <label><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Labels</label>
        <select aria-label="Renderer" value={renderer} onChange={e => setRenderer(e.target.value as typeof renderer)}>
          <option value="svg">SVG</option>
          <option value="webgl">WebGL</option>
          <option value="progressive">Progressive</option>
        </select>
        <span>{hover ? `${stateName(hover.unit.state)} · ${hover.unit.id}` : 'Click a state to see its counties'}</span>
      </div>
      <MapRendererContext.Provider value={renderer}>
        <Map focus={focus ?? null} onFocusChange={setFocus} onHover={setHover}>
          <Fill values={PRESIDENT_2024} />
          <Borders />
          {!focus && labels && <Labels />}
          {!focus && labels && <State id="TX" label="Texas" />}
          <Focused>
            <Borders level="county" width={0.6} />
            {labels && <Labels level="county" text={(_, name) => name.replace(/ County$/, '')} />}
          </Focused>
        </Map>
      </MapRendererContext.Provider>
    </div>
  );
};
MapLabels.storyName = 'Labels';
