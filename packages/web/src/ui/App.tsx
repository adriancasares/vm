import { lazy, Suspense, useEffect, useState } from 'react';
import { connectModel, model, useData } from '../data/model';
import { syncUrl, useControls } from '../store';
import { electionKey, encodeHash, parseElectionKey, type ViewMode } from '../state-codec';
import { ElectoralBar } from '../charts/ElectoralBar';
import { SenateBar } from '../charts/SenateBar';
import { ScenarioControls } from './Controls';
import { ResultsPanel, ResultsTable } from './ResultsPanel';
import { FlipSummary, Legend, MapOptions } from './MapOptions';
const ElectionMap = lazy(() => import('../map/ElectionMap').then(m => ({ default: m.ElectionMap })));
/** The base election. Changing it keeps the scenario's swings. */
function ElectionSelect() {
  const base = useControls(s => s.scenario.base);
  const swings = useControls(s => s.scenario.swings);
  const setScenario = useControls(s => s.setScenario);
  const options = model.dataset!.manifest.results.filter(e => e.levels.county).sort((a, b) => b.year - a.year);
  const group = (office: string, label: string) => <optgroup label={label}>
    {options.filter(e => e.office === office).map(e => <option key={electionKey(e)} value={electionKey(e)}>{office === 'president' ? `${e.year} · ${e.parties.dem} vs. ${e.parties.rep}` : `${e.year} Senate`}</option>)}
  </optgroup>;
  return <label className="election-select"><span className="sr-only">Election</span><select aria-label="Election" value={electionKey(base)} onChange={e => setScenario({ base: parseElectionKey(e.target.value)!, swings })}>
    {group('president', 'President')}{group('senate', 'Senate')}
  </select></label>;
}
const views: { value: ViewMode; label: string }[] = [{ value: 'results', label: 'Results' }, { value: 'swingometer', label: 'Swingometer' }, { value: 'compare', label: 'Compare' }, { value: 'trends', label: 'Trends' }];

export function App() {
  const { status, error } = useData();
  const mode = useControls(s => s.mode);
  const selected = useControls(s => s.selectedState);
  const warning = useControls(s => s.warning);
  const level = useControls(s => s.display.level);
  const setMode = useControls(s => s.setMode);
  const selectState = useControls(s => s.selectState);
  const setDisplay = useControls(s => s.setDisplay);
  const year = useControls(s => s.scenario.base.year);
  const senate = useControls(s => s.scenario.base.office) === 'senate';
  const [shareMessage, setShareMessage] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => { const stopUrl = syncUrl(); const stopModel = connectModel(); return () => { stopUrl(); stopModel(); }; }, [retry]);
  async function share() {
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}${encodeHash(useControls.getState())}`;
    window.history.replaceState(null, '', encodeHash(useControls.getState()));
    try { await navigator.clipboard.writeText(url); setShareMessage('Link copied. Your scenario and selected state are included.'); }
    catch { setShareMessage('Your link is ready in the address bar. Copy it to share this view.'); }
  }
  const unavailable = mode === 'compare' || mode === 'trends';
  return <><a className="skip-link" href="#main">Skip to election explorer</a><header className="masthead"><a className="brand" href={import.meta.env.BASE_URL} aria-label="Election Atlas home"><span className="brand-mark">m</span> models<span className="brand-divider">/</span><span className="brand-section">Election Atlas</span></a><span className="header-note">A closer look at the electorate</span><button className="share-button" onClick={() => void share()}>Share view <span aria-hidden>↗</span></button></header><main id="main"><div className="intro"><div><p className="eyebrow">{senate ? 'THE SENATE ELECTIONS' : 'THE PRESIDENTIAL ELECTION'} · {year}</p><h1>Every county. Every possibility.</h1><p className="intro-deck">Explore how America voted. Then see what a different electorate could change.</p></div>{status === 'ready' ? <ElectionSelect /> : <span className="data-badge"><i />{year} results</span>}</div><nav className="view-nav" aria-label="Election views">{views.map(v => <button key={v.value} aria-current={mode === v.value ? 'page' : undefined} onClick={() => setMode(v.value)}>{v.label}{(v.value === 'compare' || v.value === 'trends') && <span className="soon">Soon</span>}</button>)}</nav>{shareMessage && <div className="notice" role="status">{shareMessage}<button className="text-button" onClick={() => setShareMessage('')}>Dismiss</button></div>}{warning && <p className="notice" role="status">{warning}</p>}
      {status === 'loading' && <section className="loading" role="status"><span className="loading-dot" /><h2>Loading the electorate…</h2><p>Reading the {year} county results.</p></section>}
      {status === 'error' && <section className="loading" role="alert"><h2>Election data couldn’t load</h2><p>{error}</p><button onClick={() => { useData.setState({ status: 'loading', error: undefined }); setRetry(n => n + 1); }}>Try again</button></section>}
      {status === 'ready' && unavailable && <section className="unavailable"><span className="eyebrow">More context is on its way</span><h2>{mode === 'compare' ? 'The story between elections.' : 'A longer view of the electorate.'}</h2><p>{mode === 'compare' ? 'A side-by-side view is in progress. Meanwhile, color the map by Swing and choose any election under “Compare with”.' : 'Presidential results from 2008 to 2024 are loaded; the time-series view is still to come.'}</p>{mode === 'compare' ? <button onClick={() => { setMode('results'); setDisplay({ color: 'swing' }); }}>Show the swing map →</button> : <button onClick={() => setMode('results')}>Explore {year} results →</button>}</section>}
      {status === 'ready' && !unavailable && <>{senate ? <SenateBar /> : <ElectoralBar />}<div className="explorer"><section className="map-panel"><div className="map-heading"><div><span className="eyebrow">{mode === 'swingometer' ? 'Your projected map' : 'The county map'}</span><h2>{selected ? model.states!.get(selected)!.name : level === 'state' ? 'A nation, state by state' : 'A nation, county by county'}</h2></div><label className="state-select"><span className="sr-only">Explore a state</span><select aria-label="Explore a state" value={selected ?? ''} onChange={e => selectState(e.target.value || null)}><option value="">United States</option>{model.states!.rows().map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div><MapOptions /><Suspense fallback={<div className="map-placeholder" role="status">Loading the map…</div>}><ElectionMap /></Suspense><Legend /><FlipSummary /><p className="map-note">{senate ? `Gray areas held no Senate race in ${year}, or have state totals only (see the Sources note).` : year === 2024 ? 'Alaska is shown by state house district, the way it reports results.' : `Alaska and Connecticut are gray at county level: their ${year} reporting units don’t match today’s boundaries. State totals are complete.`}</p></section><aside>{mode === 'swingometer' && <ScenarioControls />}<ResultsPanel />{mode === 'results' && <div className="scenario-callout"><span className="eyebrow">What if?</span><h3>A small shift. A different map.</h3><p>Adjust the national margin and party turnout to explore an alternative outcome.</p><button onClick={() => setMode('swingometer')}>Try the swingometer <span>→</span></button></div>}</aside></div><ResultsTable key={selected ?? 'national'} /></>}
      <footer><div><b>models / Election Atlas</b><p>Explore results. Understand the possibilities.</p></div><details><summary>Sources & methodology</summary><p>2020 and 2024 votes come from <a href="https://github.com/tonmcg/US_County_Level_Election_Results_08-24" target="_blank" rel="noreferrer">tonmcg’s county election results</a>; 2008–2016 from the <a href="https://doi.org/10.7910/DVN/VOQCHQ" target="_blank" rel="noreferrer">MIT Election Data and Science Lab’s county returns</a>, with New York 2012 fusion-party votes added from county canvass totals. State and national figures are computed from those reporting units by @models/core.</p><p>Senate results (2016–2024) use MEDSL’s certified statewide totals and precinct returns summed by county; a state keeps county detail only where those sums match the statewide totals within 1%. Each state uses one race: the regular election, or the special when the regular had no Democrat or no Republican. Sanders and King, who caucus with Democrats, count as Democratic. States without a race are blank.</p><p>Earlier elections are shown on today’s county boundaries. Renamed or merged counties (Oglala Lakota, S.D.; Bedford, Va.) are mapped to their current units; Alaska and Connecticut have state totals only before 2024.</p><p>Boundaries: Census Bureau 2024 cartographic boundary files. Connecticut uses its planning regions and Alaska its state house districts, matching how results are reported. Kalawao County, Hawaii, is shown with Maui County, where its votes are counted.</p><p>Electoral votes use statewide winner-take-all allocation, including Maine and Nebraska. District-level allocations, historical comparisons, geography crosswalks, and demographic estimates are pending.</p><p>Uniform swing transfers votes between the two major parties, holding the total constant and clamping at zero. Turnout then scales each party’s votes. Scenario vote counts may be fractional internally and are rounded for display.</p></details></footer>
    </main></>;
}
