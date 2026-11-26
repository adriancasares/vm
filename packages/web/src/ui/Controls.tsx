import * as Slider from '@radix-ui/react-slider';
import { useControls } from '../store';
import type { TurnoutSwing, UniformSwing } from '@models/core';

function Range({ label, value, limit, onChange, suffix }: { label: string; value: number; limit: number; onChange: (n: number) => void; suffix: string }) {
  return <div className="range-control"><div className="range-heading"><span>{label}</span><output>{value > 0 ? '+' : ''}{value.toFixed(1)}{suffix}</output></div><Slider.Root className="slider" aria-label={label} min={-limit} max={limit} step={.1} value={[value]} onValueChange={([n]) => onChange(n)}><Slider.Track className="slider-track"><Slider.Range className="slider-range" /></Slider.Track><Slider.Thumb className="slider-thumb" aria-label={label} /></Slider.Root><div className="range-ends"><span>−{limit}{suffix}</span><span>+{limit}{suffix}</span></div></div>;
}
export function ScenarioControls() {
  const scenario = useControls(s => s.scenario);
  const setScenario = useControls(s => s.setScenario);
  const reset = useControls(s => s.reset);
  const uniform = scenario.swings.find(s => s.type === 'uniform') as UniformSwing | undefined;
  const turnout = scenario.swings.find(s => s.type === 'turnout') as TurnoutSwing | undefined;
  const update = (margin: number, dem: number, rep: number) => setScenario({ base: scenario.base, swings: [{ type: 'uniform', margin }, { type: 'turnout', dem, rep }] });
  return <section className="scenario-controls"><div className="section-heading"><h2>Your scenario</h2><button className="text-button" onClick={reset}>Reset</button></div><p className="muted">Start with {scenario.base.year}. Change the electorate.</p><Range label="National margin swing" value={uniform?.margin ?? 0} limit={20} suffix=" pts" onChange={n => update(n, turnout?.dem ?? 0, turnout?.rep ?? 0)} /><div className="party-directions"><span className="rep">← Republican</span><span className="dem">Democratic →</span></div><hr /><h3>Turnout change</h3><p className="muted small">Applied to each party’s votes after the margin swing.</p><Range label="Democratic turnout" value={turnout?.dem ?? 0} limit={50} suffix="%" onChange={n => update(uniform?.margin ?? 0, n, turnout?.rep ?? 0)} /><Range label="Republican turnout" value={turnout?.rep ?? 0} limit={50} suffix="%" onChange={n => update(uniform?.margin ?? 0, turnout?.dem ?? 0, n)} /><p className="small muted">An illustrative scenario, not a forecast. Changes apply nationwide; vote transfers stop at zero.</p></section>;
}
