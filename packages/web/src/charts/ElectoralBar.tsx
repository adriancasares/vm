import { model, useData } from '../data/model';
import { marginLabel } from '../ui/format';
export function ElectoralBar() {
  useData(s => s.version);
  const states = model.states!;
  const votes = states.electoralVotes();
  const total = votes.dem + votes.rep + votes.tie;
  const threshold = Math.floor(total / 2) + 1;
  const tipping = states.tippingPoint();
  return <section className="electoral-panel" aria-label="Electoral vote allocation"><div className="ev-heading"><div className="dem"><span>Democratic</span><strong data-testid="dem-ev">{votes.dem}</strong></div><div className="ev-target">{threshold} <span>to win</span></div><div className="rep"><span>Republican</span><strong data-testid="rep-ev">{votes.rep}</strong></div></div><div className="ev-bar" role="img" aria-label={`Democratic ${votes.dem}, Republican ${votes.rep}, tied ${votes.tie} electoral votes`}><div className="dem-fill" style={{ width: `${votes.dem / total * 100}%` }} /><div className="tie-fill" style={{ width: `${votes.tie / total * 100}%` }} /><div className="rep-fill" style={{ width: `${votes.rep / total * 100}%` }} /><i style={{ left: `${threshold / total * 100}%` }} /></div><div className="ev-foot"><span>Statewide winner-take-all estimate</span><span>{tipping ? <>Tipping point: <b>{tipping.name}</b> <span className={tipping.party}>{marginLabel(tipping.margin)}</span></> : 'No electoral majority'}{votes.tie > 0 && ` · ${votes.tie} tied`}</span></div><p className="allocation-note">Maine and Nebraska district splits are not modeled; this is not the official electoral allocation.</p></section>;
}
