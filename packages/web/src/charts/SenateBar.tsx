import { model, useData } from '../data/model';
import { marginLabel } from '../ui/format';

/** Seats won among the states that held a race, plus the closest race. */
export function SenateBar() {
  useData(s => s.version);
  const states = model.states!;
  const held = states.geography.ids.map((_, i) => i).filter(i => states.has(i));
  const won = { dem: 0, rep: 0, tie: 0 };
  for (const i of held) won[states.dem[i] > states.rep[i] ? 'dem' : states.rep[i] > states.dem[i] ? 'rep' : 'tie']++;
  const closest = held.length ? held.reduce((a, b) => (Math.abs(states.margin[b]) < Math.abs(states.margin[a]) ? b : a)) : undefined;
  const total = held.length;
  return <section className="electoral-panel" aria-label="Senate seats won"><div className="ev-heading"><div className="dem"><span>Democratic</span><strong data-testid="dem-seats">{won.dem}</strong></div><div className="ev-target">{total} <span>races</span></div><div className="rep"><span>Republican</span><strong data-testid="rep-seats">{won.rep}</strong></div></div><div className="ev-bar" role="img" aria-label={`Democratic ${won.dem}, Republican ${won.rep} of ${total} Senate races`}><div className="dem-fill" style={{ width: `${won.dem / total * 100}%` }} /><div className="tie-fill" style={{ width: `${won.tie / total * 100}%` }} /><div className="rep-fill" style={{ width: `${won.rep / total * 100}%` }} /></div><div className="ev-foot"><span>Seats won among states with a race this year</span><span>{closest !== undefined && <>Closest race: <b>{states.geography.names[closest]}</b> <span className={states.margin[closest] >= 0 ? 'dem' : 'rep'}>{marginLabel(states.margin[closest])}</span></>}</span></div><p className="allocation-note">One race per state. Sanders and King count as Democrats; races without both a Democrat and a Republican are not shown.</p></section>;
}
