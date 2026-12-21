import type { Story } from '@ladle/react';
import {
  Borders, Fill, Focused, Map, State, partisan, stateName, statePostal, useGeometry,
  type MapEvent, type Values,
} from '@models/map';
import { useMemo, useState, type ReactNode } from 'react';
import { PRESIDENT_2024, PRESIDENT_2024_COUNTIES, PRESIDENT_2024_SPLIT_CDS, SENATE_2022, syntheticDistrict } from './fixtures/results.ts';

const margin = (m: number | undefined) =>
  m === undefined ? 'No data' : m === 0 ? 'Tied' : `${m > 0 ? 'D' : 'R'}+${(Math.abs(m) * 100).toFixed(1)}`;

/** Hover readout and focus controls under a map. */
function Frame({ hovered, focus, onReset, children, note }: {
  hovered?: MapEvent; focus?: string; onReset?: () => void; children: ReactNode; note?: ReactNode;
}) {
  return (
    <div>
      {children}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 28, marginTop: 6 }}>
        {onReset && <button type="button" onClick={onReset} disabled={!focus}>National view</button>}
        <span>{hovered ? <><b>{hovered.unit.name}</b> · {margin(hovered.unit.value)}</> : <span style={{ color: '#8a877e' }}>Hover a unit</span>}</span>
        {note && <span style={{ marginLeft: 'auto', color: '#8a877e' }}>{note}</span>}
      </div>
    </div>
  );
}

/** The 2024 presidential map by state. Click a state to focus it. */
export const States2024: Story = () => {
  const [hovered, setHovered] = useState<MapEvent>();
  const [focus, setFocus] = useState<string>();
  return (
    <Frame hovered={hovered} focus={focus} onReset={() => setFocus(undefined)}>
      <Map geography="state" focus={focus ?? null} onFocusChange={setFocus} onHover={setHovered}>
        <Fill values={PRESIDENT_2024} />
        <Borders level="state" />
      </Map>
    </Frame>
  );
};
States2024.storyName = 'States, 2024';

/** Counties nationally; focusing a state swaps in its detail file, and county lines appear once zoomed. */
export const Counties2024: Story = () => {
  const [hovered, setHovered] = useState<MapEvent>();
  const [focus, setFocus] = useState<string>();
  return (
    <Frame hovered={hovered} focus={focus} onReset={() => setFocus(undefined)}>
      <Map geography="county" focus={focus ?? null} onFocusChange={setFocus} onHover={setHovered}>
        <Fill values={PRESIDENT_2024_COUNTIES} />
        <Borders level="county" width={0.4} color={[255, 255, 255, 110]} minZoom={1} />
        <Borders level="state" width={1.1} outline />
      </Map>
    </Frame>
  );
};
Counties2024.storyName = 'Counties, 2024';

/** Focus a state to color its congressional districts; the rest of the map stays by state. */
export const FocusedDistricts: Story = () => {
  const [hovered, setHovered] = useState<MapEvent>();
  const [focus, setFocus] = useState<string | undefined>('NC');
  return (
    <Frame hovered={hovered} focus={focus} onReset={() => setFocus(undefined)} note="District values are synthetic">
      <Map geography="state" focus={focus ?? null} onFocusChange={setFocus} onHover={setHovered}>
        <Fill values={PRESIDENT_2024} />
        <Borders level="state" />
        <Focused>
          <Fill level="cd" values={syntheticDistrict} />
          <Borders level="cd" width={0.75} />
        </Focused>
      </Map>
    </Frame>
  );
};
FocusedDistricts.storyName = 'Focused: districts';

/** Per-state overrides: Georgia's 2022 Senate race went to a runoff, drawn hatched. */
export const Runoff: Story = () => {
  const [hovered, setHovered] = useState<MapEvent>();
  return (
    <Frame hovered={hovered} note="Senate 2022 · Georgia headed to a runoff">
      <Map geography="state" clickToFocus={false} onHover={setHovered}>
        <Fill values={SENATE_2022} />
        <Borders level="state" />
        <State id="GA">
          <Fill values={{ GA: SENATE_2022.GA }} pattern="hatch" />
          <Borders level="state" width={2} color="#2b2a27" />
        </State>
      </Map>
    </Frame>
  );
};
Runoff.storyName = 'Override: hatched runoff';

/** Maine and Nebraska split electors by district; draw just those states' districts over the state map. */
export const SplitElectors: Story = () => {
  const [hovered, setHovered] = useState<MapEvent>();
  return (
    <Frame hovered={hovered} note="District margins approximate">
      <Map geography="state" clickToFocus={false} onHover={setHovered}>
        <Fill values={PRESIDENT_2024} />
        <State id="ME"><Fill level="cd" values={PRESIDENT_2024_SPLIT_CDS} /></State>
        <State id="NE"><Fill level="cd" values={PRESIDENT_2024_SPLIT_CDS} /></State>
        <Borders level="state" />
        <State id="ME"><Borders level="cd" width={0.75} /></State>
        <State id="NE"><Borders level="cd" width={0.75} /></State>
      </Map>
    </Frame>
  );
};
SplitElectors.storyName = 'Override: split-elector districts';

/** Shorthand regions and region events: a constant fill, and a click handler that stops the map's. */
export const RegionShorthand: Story = () => {
  const [clicked, setClicked] = useState<string>();
  return (
    <Frame note={clicked ? `Clicked ${clicked}` : 'Click Pennsylvania or Arizona'}>
      <Map geography="state" clickToFocus={false}>
        <Fill color="#dcd9d0" />
        <Borders level="state" />
        {(['PA', 'AZ'] as const).map(id => (
          <State key={id} id={id} fill="#e0a526" onClick={e => { setClicked(stateName(e.unit.state)); e.stopPropagation(); }} />
        ))}
      </Map>
    </Frame>
  );
};
RegionShorthand.storyName = 'Region shorthand';

type Form = 'record' | 'map' | 'function' | 'array';

/** The same map from each accepted values form, and a color function instead of the palette rule. */
export const ValueForms: Story<{ form: Form; winnerOnly: boolean }> = ({ form, winnerOnly }) => {
  const { geometry } = useGeometry('state');
  const values = useMemo((): Values | undefined => {
    const byFips = (id: string) => PRESIDENT_2024[statePostal(id) as keyof typeof PRESIDENT_2024];
    switch (form) {
      case 'record': return PRESIDENT_2024;
      case 'map': return new globalThis.Map(Object.entries(PRESIDENT_2024));
      case 'function': return byFips;
      // The fast path: already in the shapes' order.
      case 'array': return geometry && Float32Array.from(geometry.ids, id => byFips(id) ?? NaN);
    }
  }, [form, geometry]);
  const winner = (v: number) => (Number.isNaN(v) ? null : partisan.band(v > 0 ? 'dem' : 'rep', 'likely'));
  return (
    <Frame>
      <Map geography="state" clickToFocus={false}>
        {values && <Fill values={values} color={winnerOnly ? winner : undefined} />}
        <Borders level="state" />
      </Map>
    </Frame>
  );
};
ValueForms.storyName = 'Values: every form';
ValueForms.args = { winnerOnly: false };
ValueForms.argTypes = { form: { options: ['record', 'map', 'function', 'array'], control: { type: 'radio' }, defaultValue: 'record' } };
