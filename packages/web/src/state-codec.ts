import type { ElectionRef, Scenario } from '@models/core';

export type ViewMode = 'results' | 'swingometer' | 'compare' | 'trends';
/**
 * How the map is drawn: which level colors units, the color scale, whether to highlight flips,
 * and the election swing and flips are measured against (null = the default for the view).
 */
export interface Display { level: 'county' | 'state'; color: 'margin' | 'winner' | 'volume' | 'swing'; flips: boolean; compare: ElectionRef | null }
export interface UrlState { scenario: Scenario; selectedState: string | null; mode: ViewMode; display: Display }
export const defaultDisplay = (): Display => ({ level: 'county', color: 'margin', flips: false, compare: null });
/** `president-2020` ⇄ { office: 'president', year: 2020 }. */
export const electionKey = (e: ElectionRef) => `${e.office}-${e.year}`;
export function parseElectionKey(key: string): ElectionRef | undefined {
  const m = /^([a-z_]+)-(\d{4})$/.exec(key);
  return m ? { office: m[1], year: Number(m[2]) } : undefined;
}
export const defaultState = (): UrlState => ({ scenario: { base: { office: 'president', year: 2024 }, swings: [] }, selectedState: null, mode: 'results', display: defaultDisplay() });
const modes: ViewMode[] = ['results', 'swingometer', 'compare', 'trends'];
const bounded = (n: unknown, limit: number): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit;

/** Only the controls supported by this frontend are accepted from untrusted URLs. */
export function decodeHash(hash: string): { state: UrlState; warning?: string } {
  if (!hash || hash === '#') return { state: defaultState() };
  try {
    if (hash.length > 8000) throw new Error('oversize');
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const mode = params.get('view') ?? 'results';
    const selectedState = params.get('state');
    if (!modes.includes(mode as ViewMode) || (selectedState !== null && !/^\d{2}$/.test(selectedState))) throw new Error('invalid view');
    const scenario: Scenario = params.has('scenario') ? JSON.parse(params.get('scenario')!) : defaultState().scenario;
    if (!['president', 'senate'].includes(scenario.base?.office) || !Number.isInteger(scenario.base?.year) || !Array.isArray(scenario.swings) || scenario.swings.length > 2) throw new Error('invalid scenario');
    const seen = new Set();
    for (const swing of scenario.swings) {
      if (!swing || seen.has(swing.type) || swing.states !== undefined) throw new Error('unsupported swing');
      seen.add(swing.type);
      if (swing.type === 'uniform') {
        if (!bounded(swing.margin, 20)) throw new Error('invalid margin');
      } else if (swing.type === 'turnout') {
        if (![swing.dem ?? 0, swing.rep ?? 0].every(n => bounded(n, 50)) || swing.other !== undefined) throw new Error('invalid turnout');
      } else throw new Error('unsupported swing');
    }
    const level = params.get('level') ?? 'county', color = params.get('color') ?? 'margin', flips = params.get('flips') ?? '0';
    const compare = params.has('vs') ? parseElectionKey(params.get('vs')!) : null;
    if (!['county', 'state'].includes(level) || !['margin', 'winner', 'volume', 'swing'].includes(color) || !['0', '1'].includes(flips) || compare === undefined) throw new Error('invalid display');
    const display: Display = { level: level as Display['level'], color: color as Display['color'], flips: flips === '1', compare };
    return { state: { scenario, selectedState, mode: mode as ViewMode, display } };
  } catch {
    return { state: defaultState(), warning: 'This link contains an unsupported scenario. Showing the default election.' };
  }
}

export function encodeHash(state: UrlState): string {
  const params = new URLSearchParams({ view: state.mode, scenario: JSON.stringify(state.scenario) });
  if (state.selectedState) params.set('state', state.selectedState);
  // Only non-default display options, to keep links short.
  if (state.display.level !== 'county') params.set('level', state.display.level);
  if (state.display.color !== 'margin') params.set('color', state.display.color);
  if (state.display.flips) params.set('flips', '1');
  if (state.display.compare) params.set('vs', electionKey(state.display.compare));
  return '#' + params.toString();
}
