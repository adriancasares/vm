import { Dataset, httpSource, type ElectionRef, type ResultSet } from '@models/core';
import { create } from 'zustand';
import { marginRange, paint } from '../map/colors';
import { useControls } from '../store';

/** The result swing and flips are measured against, at both levels. */
export interface Comparison {
  /** e.g. "2020", "2024 Senate", or "the actual 2024 result". */
  label: string;
  /** How the comparison reads after a verb or noun: "since 2020", "vs. 2024 Senate". */
  phrase: string;
  election: ElectionRef;
  counties: ResultSet;
  states: ResultSet;
  countyFlips: Int8Array;
  stateFlips: Int8Array;
}

// Large arrays live here, outside React and Zustand. Subscribers see only a version.
export const model: {
  dataset?: Dataset; counties?: ResultSet; states?: ResultSet;
  /** Undefined when there is nothing to compare against (e.g. the earliest election). */
  comparison?: Comparison;
  countyColors: Uint8Array; stateColors: Uint8Array;
  /** Margin that maps to the darkest color at each level; the legend shows it. */
  countyRange: number; stateRange: number;
} = { countyColors: new Uint8Array(), stateColors: new Uint8Array(), countyRange: 0.5, stateRange: 0.5 };
export const useData = create<{ status: 'loading' | 'ready' | 'error'; error?: string; version: number }>(() => ({ status: 'loading', version: 0 }));
let opening: Promise<Dataset> | undefined;
export async function openDataset() {
  opening ??= Dataset.open(httpSource(`${import.meta.env.BASE_URL}data/`)).catch(error => { opening = undefined; throw error; });
  return opening;
}

const sameElection = (a: ElectionRef, b: ElectionRef) => a.office === b.office && a.year === b.year;
export const officeName = (office: string) => office.charAt(0).toUpperCase() + office.slice(1).replace(/_/g, ' ');
/** "2020" for the same office as `base`, "2024 Senate" otherwise. */
export const electionLabel = (e: ElectionRef, base: ElectionRef) => (e.office === base.office ? String(e.year) : `${e.year} ${officeName(e.office)}`);

/**
 * The comparison election: `chosen` if set, else the actual result (swingometer) or the previous
 * election (results). Comparing observed results with themselves is meaningless, so that falls back too.
 */
export function comparisonElection(dataset: Dataset, base: ElectionRef, projected: boolean, chosen: ElectionRef | null): ElectionRef | undefined {
  if (chosen && (projected || !sameElection(chosen, base))) return chosen;
  return projected ? base : previousElection(dataset, base);
}

/**
 * The default "before" election. Senate seats are up every six years, so a Senate race compares
 * with the same seats' last election, or failing that the latest presidential race up to that year.
 */
export function previousElection(dataset: Dataset, base: ElectionRef): ElectionRef | undefined {
  if (base.office !== 'senate') return dataset.previous(base);
  const has = (e: ElectionRef) => dataset.elections().some(x => sameElection(x, e));
  const sameSeats = { office: 'senate', year: base.year - 6 };
  if (has(sameSeats)) return sameSeats;
  return dataset.elections().filter(e => e.office === 'president' && e.year <= base.year).sort((a, b) => b.year - a.year)[0];
}

async function loadComparison(dataset: Dataset, election: ElectionRef | undefined, base: ElectionRef, projected: boolean, counties: ResultSet, states: ResultSet): Promise<Comparison | undefined> {
  if (!election) return undefined;
  const [c, s] = await Promise.all([dataset.results(election, 'county'), dataset.results(election, 'state')]);
  const label = sameElection(election, base) ? `the actual ${base.year} result` : electionLabel(election, base);
  const since = election.office === base.office && election.year < base.year && !projected;
  return {
    label, phrase: since ? `since ${label}` : `vs. ${label}`,
    election, counties: c, states: s,
    countyFlips: counties.flipsFrom(c), stateFlips: states.flipsFrom(s),
  };
}

export function connectModel(): () => void {
  let active = true, generation = 0, frame = 0;
  async function recompute() {
    const request = ++generation;
    const { scenario, mode, display } = useControls.getState();
    try {
      const dataset = await openDataset();
      if (!active || request !== generation) return;
      const elections = dataset.elections();
      if (!['president', 'senate'].includes(scenario.base.office) || !elections.some(e => e.office === scenario.base.office && e.year === scenario.base.year && e.levels.includes('county'))) {
        useControls.setState({ scenario: { base: { office: 'president', year: 2024 }, swings: [] }, warning: 'The linked election is not available. Showing 2024.' });
        return;
      }
      const projected = mode === 'swingometer';
      if (display.compare && !elections.some(e => sameElection(e, display.compare!) && e.levels.includes('county') && e.levels.includes('state'))) {
        useControls.setState(s => ({ display: { ...s.display, compare: null }, warning: 'The linked comparison election is not available. Comparing with the default instead.' }));
        return;
      }
      const counties = projected ? await dataset.run(scenario) : await dataset.results(scenario.base, 'county');
      // State results come from the state file, so states with incomplete county data still have totals.
      const states = projected ? await dataset.run(scenario, { level: 'state' }) : await dataset.results(scenario.base, 'state');
      const comparison = await loadComparison(dataset, comparisonElection(dataset, scenario.base, projected, display.compare), scenario.base, projected, counties, states);
      if (!active || request !== generation) return;
      model.dataset = dataset; model.counties = counties; model.states = states; model.comparison = comparison;
      const flips = display.flips && comparison;
      model.countyRange = marginRange(counties.margin);
      model.stateRange = marginRange(states.margin);
      model.countyColors = paint(counties.margin, {
        scale: display.color, maxMargin: model.countyRange,
        flips: flips ? { flips: comparison.countyFlips, compareMargins: comparison.counties.margin } : undefined,
      }, model.countyColors);
      model.stateColors = paint(states.margin, {
        scale: display.color, maxMargin: model.stateRange,
        flips: flips ? { flips: comparison.stateFlips, compareMargins: comparison.states.margin } : undefined,
      }, model.stateColors);
      const selected = useControls.getState().selectedState;
      if (selected && states.geography.indexOf(selected) < 0) useControls.setState({ selectedState: null, warning: 'The linked state is not available.' });
      useData.setState(s => ({ status: 'ready', error: undefined, version: s.version + 1 }));
    } catch (error) {
      if (active && request === generation) useData.setState({ status: 'error', error: error instanceof Error ? error.message : 'Unable to load election data.' });
    }
  }
  const unsubscribe = useControls.subscribe((next, old) => {
    if (next.scenario === old.scenario && next.mode === old.mode && next.display === old.display) return;
    ++generation; cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { void recompute(); });
  });
  void recompute();
  return () => { active = false; ++generation; unsubscribe(); cancelAnimationFrame(frame); };
}
