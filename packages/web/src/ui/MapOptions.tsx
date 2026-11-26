import { comparisonElection, electionLabel, model, officeName, useData } from '../data/model';
import { css, DEM, fadedCss, marginGradientCss, MISSING, REP } from '../map/colors';
import { useControls } from '../store';
import { electionKey, parseElectionKey, type Display } from '../state-codec';

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return <div className="segmented" role="radiogroup" aria-label={label}>
    {options.map(o => <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
  </div>;
}

/** Picks the election swing arrows and flips are measured against. */
function CompareSelect() {
  const display = useControls(s => s.display);
  const setDisplay = useControls(s => s.setDisplay);
  const base = useControls(s => s.scenario.base);
  const projected = useControls(s => s.mode) === 'swingometer';
  const dataset = model.dataset!;
  const fallback = comparisonElection(dataset, base, projected, null);
  const auto = projected ? `Actual ${base.year} result` : fallback ? `Previous (${electionLabel(fallback, base)})` : 'Previous election';
  const choices = dataset.elections()
    .filter(e => e.levels.includes('county') && !(e.office === base.office && e.year === base.year))
    .sort((a, b) => b.year - a.year);
  // The base election's office first, then others.
  const offices = [...new Set(choices.map(e => e.office))].sort((a, b) => Number(b === base.office) - Number(a === base.office) || a.localeCompare(b));
  return <label className="compare-select">
    <span>Compare with</span>
    <select value={display.compare ? electionKey(display.compare) : ''} onChange={e => setDisplay({ compare: e.target.value ? parseElectionKey(e.target.value)! : null })}>
      <option value="">{auto}</option>
      {offices.map(office => <optgroup key={office} label={officeName(office)}>
        {choices.filter(e => e.office === office).map(e => <option key={electionKey(e)} value={electionKey(e)}>{electionLabel(e, base)}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

export function MapOptions() {
  useData(s => s.version);
  const display = useControls(s => s.display);
  const setDisplay = useControls(s => s.setDisplay);
  const comparison = model.comparison;
  return <div className="map-options">
    <Segmented<Display['level']> label="Map level" value={display.level} onChange={level => setDisplay({ level })}
      options={[{ value: 'county', label: 'Counties' }, { value: 'state', label: 'States' }]} />
    <Segmented<Display['color']> label="Color by" value={display.color} onChange={color => setDisplay({ color })}
      options={[{ value: 'margin', label: 'Margin' }, { value: 'winner', label: 'Winner' }, { value: 'volume', label: 'Vote lead' }, { value: 'swing', label: 'Swing' }]} />
    <label className={`flip-toggle${comparison ? '' : ' disabled'}`} title={comparison ? undefined : 'No earlier election to compare with'}>
      <input type="checkbox" checked={display.flips && !!comparison} disabled={!comparison} onChange={e => setDisplay({ flips: e.target.checked })} />
      Flips
    </label>
    <CompareSelect />
  </div>;
}

export function Legend() {
  useData(s => s.version);
  const display = useControls(s => s.display);
  const comparison = model.comparison;
  const flips = display.flips && comparison;
  const range = Math.round(100 * (display.level === 'state' ? model.stateRange : model.countyRange));
  const dot = (color: string, text: string) => <span className="legend-item"><b style={{ background: color, borderRadius: '50%' }} />{text}</span>;
  const swatch = (color: string, text: string) => <span className="legend-item"><b style={{ background: color }} />{text}</span>;
  return <div className="legend" aria-label="Map legend">
    {flips ? <>
      {swatch(css(DEM), 'Flipped Democratic')}
      {swatch(css(REP), 'Flipped Republican')}
      {swatch(`linear-gradient(90deg, ${fadedCss(REP)}, ${fadedCss(DEM)})`, 'No change')}
      {(display.level === 'county' ? comparison.counties : comparison.states).present && swatch(css(MISSING), 'No comparable data')}
    </> : display.color === 'swing' ? (comparison ? <>
      <span className="dem">↗ Shift toward Democrats</span>
      <span className="rep">↖ Shift toward Republicans</span>
      <span className="muted">{comparison.phrase} · length = margin shift</span>
    </> : <span className="muted">No earlier election to compare with</span>)
    : display.color === 'volume' ? <>
      {dot(css(DEM), 'Democratic lead')}
      {dot(css(REP), 'Republican lead')}
      <span className="muted">Circle area = votes ahead</span>
    </> : display.color === 'winner' ? <>
      {swatch(css(DEM), 'Democratic win')}
      {swatch(css(REP), 'Republican win')}
    </> : <><span className="rep">R +{range}+</span><i style={{ background: marginGradientCss(range / 100) }} /><span className="dem">D +{range}+</span></>}
  </div>;
}

/** Counts of flipped states and counties, shown under the map when flips are on. */
export function FlipSummary() {
  useData(s => s.version);
  const display = useControls(s => s.display);
  const selected = useControls(s => s.selectedState);
  const comparison = model.comparison;
  if (!display.flips || !comparison) return null;
  const states = model.states!.geography;
  const counties = model.counties!.geography;
  const inScope = (i: number) => !selected || states.ids[counties.parentIndex[i]] === selected;
  const count = (flips: Int8Array, dir: number, keep: (i: number) => boolean = () => true) =>
    flips.reduce((n, f, i) => n + (f === dir && keep(i) ? 1 : 0), 0);
  const flippedStates = states.ids.map((_, i) => i).filter(i => comparison.stateFlips[i] !== 0);
  const noData = comparison.counties.present ? counties.ids.filter((_, i) => inScope(i) && !comparison.counties.has(i)).length : 0;
  return <p className="flip-summary">
    {!selected && <>
      <b>{flippedStates.length}</b> state{flippedStates.length === 1 ? '' : 's'} flipped
      {flippedStates.length > 0 && <> ({flippedStates.map(i => states.attrs.abbr[i]).join(', ')})</>}
      {' · '}
    </>}
    <b className="dem">{count(comparison.countyFlips, 1, inScope)}</b> counties flipped Democratic,{' '}
    <b className="rep">{count(comparison.countyFlips, -1, inScope)}</b> Republican {comparison.phrase}
    {noData > 0 && <span className="muted"> · {noData} without comparable data</span>}
  </p>;
}
