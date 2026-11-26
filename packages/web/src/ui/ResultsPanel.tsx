import { useState } from 'react';
import { model, useData } from '../data/model';
import { useControls } from '../store';
import { marginLabel, number, percent } from './format';
/** Whether no county-level unit in `state` has results (e.g. Connecticut before 2024). */
function noCountyData(state: string) {
  const counties = model.counties!;
  const s = model.states!.geography.indexOf(state);
  return counties.geography.ids.every((_, i) => counties.geography.parentIndex[i] !== s || !counties.has(i));
}
export function ResultsPanel() {
  useData(s => s.version);
  const selected = useControls(s => s.selectedState);
  const mode = useControls(s => s.mode);
  const states = model.states!;
  const result = selected ? states.get(selected)! : states.totals();
  const election = model.counties!.meta.election;
  const senate = election.office === 'senate';
  if (selected && Number.isNaN(result.margin)) {
    const name = states.get(selected)!.name;
    return <section className="results-panel"><span className="eyebrow">{senate ? 'Senate race' : 'Popular vote'}</span><h2>{name}</h2><p className="muted">{senate ? `${name} held no Senate race in ${election.year} with both a Democrat and a Republican on the ballot.` : `No results for ${name} in ${election.year}.`}</p></section>;
  }
  const entry = model.dataset!.manifest.results.find(e => e.office === model.counties!.meta.election.office && e.year === model.counties!.meta.election.year)!;
  return <section className="results-panel"><span className="eyebrow">{mode === 'swingometer' ? 'Scenario vote' : senate ? (selected ? 'Senate race' : 'Senate vote, all races') : 'Popular vote'}</span><h2>{selected ? states.get(selected)!.name : 'United States'}</h2><div className="result-margin"><strong className={result.margin >= 0 ? 'dem' : 'rep'}>{marginLabel(result.margin)}</strong><span>{number(result.total)} total votes</span></div>{(['dem', 'rep', 'other'] as const).map(party => <div className="candidate" key={party}><div><span><i className={`${party}-fill`} />{party === 'other' ? 'Other candidates' : entry.parties[party]}</span><b>{result.total ? percent(result[party] / result.total) : '—'}</b></div><div className="candidate-track"><i className={`${party}-fill`} style={{ width: `${result.total ? result[party] / result.total * 100 : 0}%` }} /></div><small>{number(result[party])} votes</small></div>)}{selected && noCountyData(selected) && <p className="notice">County-level results for {states.get(selected)!.name} aren’t available for this {election.year} {senate ? 'race' : 'election'}: {senate ? 'the county returns are missing or don’t match the certified total' : 'its reporting units don’t match today’s boundaries'}. State totals are complete.</p>}{selected === '02' && !noCountyData(selected) && <p className="notice">Alaska reports results by state house district, so the map shows those districts instead of boroughs.</p>}{selected === '09' && !noCountyData(selected) && <p className="notice">Connecticut reports by its nine planning regions, which replaced counties in 2022.</p>}</section>;
}
export function ResultsTable() {
  useData(s => s.version);
  const selected = useControls(s => s.selectedState);
  const selectState = useControls(s => s.selectState);
  const [search, setSearch] = useState('');
  const display = useControls(s => s.display);
  const source = selected ? model.counties! : model.states!;
  const comparison = display.flips ? model.comparison : undefined;
  const flips = comparison && (selected ? comparison.countyFlips : comparison.stateFlips);
  const rows = source.rows().filter((row, i) => (selected || source.has(i)) && (!selected || model.states!.geography.ids[source.geography.parentIndex[i]] === selected) && row.name.toLowerCase().includes(search.toLowerCase()));
  rows.sort((a, b) => selected ? b.total - a.total : Math.abs(a.margin) - Math.abs(b.margin));
  return <section className="results-table"><div className="section-heading"><div><span className="eyebrow">Explore the results</span><h2>{selected ? 'County & reporting-unit results' : 'The state of the race'}</h2></div><label className="search"><span className="sr-only">Search results</span><input type="search" placeholder={selected ? 'Find a county or reporting unit…' : 'Find a state…'} value={search} onChange={e => setSearch(e.target.value)} /></label></div><p className="muted small">{selected ? 'Ordered by total votes. Includes reporting units without matching map boundaries.' : 'Closest margins first. Choose a state to explore its counties.'}</p><div className="table-scroll"><table><thead><tr><th scope="col">{selected ? 'Reporting unit' : 'State'}</th><th scope="col">Democratic</th><th scope="col">Republican</th><th scope="col">Other</th><th scope="col">Margin</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><th scope="row">{selected ? row.name : <button className="state-link" onClick={() => selectState(row.id)}>{row.name}<span>↗</span></button>}</th><td>{number(row.dem)}</td><td>{number(row.rep)}</td><td>{number(row.other)}</td><td className={row.margin >= 0 ? 'dem' : 'rep'}>{flips && flips[source.geography.indexOf(row.id)] !== 0 && <span className="flip-mark" title={`Flipped ${comparison!.phrase}`}>Flip · </span>}{Number.isNaN(row.margin) ? '—' : marginLabel(row.margin)}</td></tr>)}</tbody></table>{!rows.length && <p className="empty-results">No results match your search.</p>}</div></section>;
}
