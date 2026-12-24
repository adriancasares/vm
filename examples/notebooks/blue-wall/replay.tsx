import { useState } from "react";
import { selectedTable } from "@models/data";
import { Borders, Fill, Focused, Map } from "@models/map";
import { colors, ElectoralBar, Legend, typography, useParam } from "@models/ui";

const states = [
  { id: "55", name: "Wisconsin", ev: 10, count: 72 },
  { id: "26", name: "Michigan", ev: 15, count: 83 },
  { id: "42", name: "Pennsylvania", ev: 19, count: 67 },
];
const source = await selectedTable().catch(() => null);
const rows = (source?.rows ?? []).map(r => ({
  id: String(r.id), name: String(r.name), state: String(r.state_id),
  dem: Number(r.dem), rep: Number(r.rep), total: Number(r.total), rank: Number(r.vote_rank),
}));
const complete = rows.length === 222 && new Set(rows.map(r => r.id)).size === 222 &&
  states.every(s => {
    const ranks = new Set(rows.filter(r => r.state === s.id).map(r => r.rank));
    return ranks.size === s.count && ranks.has(1) && Math.max(...ranks) === s.count;
  }) &&
  rows.every(r => r.id.startsWith(r.state) && r.total > 0 && r.dem > 0 && r.rep > 0 &&
    r.dem + r.rep <= r.total && Number.isInteger(r.rank) && r.rank > 0);
const scale = {
  domain: ["D 20+", "D 5–20", "D <5", "Tie", "R <5", "R 5–20", "R 20+"],
  colors: ["#23529a", "#528bd1", "#b1cef1", "#dadbd9", "#f8c6bd", "#e57b69", "#b93635"],
};
function paint(n: number) {
  const band = Math.abs(n) >= 20 ? 3 : Math.abs(n) >= 5 ? 2 : 1;
  return scale.colors[3 - Math.sign(n) * band];
}
const ink = (n: number) => n > 0 ? colors.dem : n < 0 ? colors.rep : colors.muted;
const margin = (n: number) => !n ? "Tie" : (n > 0 ? "D " : "R ") +
  (Math.abs(n) < 0.005 ? "<0.01" : "+" + Math.abs(n).toFixed(2));

function project(state: typeof states[number], swing: number, turnout: number) {
  let votes = 0, lead = 0, base = 0, total = 0;
  const counties = rows.filter(r => r.state === state.id).map(r => {
    const weight = r.rank <= 5 ? 1 + turnout / 100 : 1;
    const diff = r.dem - r.rep;
    const shifted = diff + r.total * swing / 100;
    votes += weight * r.total;
    lead += weight * shifted;
    total += r.total;
    base += diff;
    return { ...r, value: 100 * shifted / r.total };
  });
  return { ...state, counties, lead: Math.abs(lead) < 1e-6 ? 0 : lead,
    pp: Math.abs(lead) < 1e-6 ? 0 : 100 * lead / votes, baseline: 100 * base / total };
}

function StatePanel({ state, turnout }: { state: ReturnType<typeof project>; turnout: number }) {
  const [pin, setPin] = useState("");
  const [hover, setHover] = useState("");
  const county = state.counties.find(c => c.id === (hover || pin)) ?? state.counties.find(c => c.rank === 1)!;
  const values = Object.fromEntries(state.counties.map(c => [c.id, c.value]));
  return <section className="bw-state" aria-label={state.name}>
    <div className="bw-score">
      <div className="bw-label">{state.ev} electoral votes</div>
      <h2 style={{ ...typography.heading, margin: "3px 0" }}>{state.name}</h2>
      <div className="bw-margin" style={{ ...typography.value, color: ink(state.pp), fontSize: 25, fontWeight: 800 }}>{margin(state.pp)}</div>
      <div style={{ ...typography.caption, color: colors.muted }}>2024 · {margin(state.baseline)}</div>
    </div>
    <Map focus={state.id} geography="county" clickToFocus={false} padding={7}
      aria-label={state.name + " county margins"} className="bw-map"
      onHover={event => setHover(event?.unit.id ?? "")} onClick={event => setPin(event.unit.id)}>
      <Focused>
        <Fill level="county" values={values} color={paint} missing="#dededc" />
        <Borders level="county" width={0.7} color="#ffffff" />
        <Borders level="state" width={0.85} color="#666f74" />
      </Focused>
    </Map>
    <div className="bw-detail">
      <select aria-label={state.name + " county"} value={county.id}
        onChange={event => { setHover(""); setPin(event.target.value); }}>
        {state.counties.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <div style={{ ...typography.caption, display: "flex", justifyContent: "space-between", gap: 8 }}>
        <span>{Math.round(county.total * (county.rank <= 5 ? 1 + turnout / 100 : 1)).toLocaleString("en-US")} votes{county.rank <= 5 ? " · Top 5" : ""}</span>
        <b style={{ color: ink(county.value) }}>{margin(county.value)}</b>
      </div>
    </div>
  </section>;
}

export default function Replay() {
  const swing = useParam("swing", 0, { label: "D margin shift (pp)", min: -3, max: 4, step: 0.1 });
  const turnout = useParam("turnout", 0, { label: "Top 5 turnout (%)", min: -20, max: 20, step: 1 });
  if (!complete) return <p>Run the counties query to load all 222 counties. Incomplete results cannot allocate electoral votes.</p>;
  const result = states.map(s => project(s, swing.value, turnout.value));
  const dem = result.reduce((sum, s) => sum + (s.lead > 0 ? s.ev : 0), 226);
  const rep = result.reduce((sum, s) => sum + (s.lead < 0 ? s.ev : 0), 268);
  const presets = [["2024 result", 0, 0], ["D +1.5 pp", 1.5, 0], ["D +1.8 pp", 1.8, 0], ["Turnout +20%", 0, 20]] as const;
  const closest = result.reduce((a, b) => Math.abs(a.pp) < Math.abs(b.pp) ? a : b);
  return <main className="bw">
    <style>{`
      .bw { max-width: 1050px; margin: auto; padding: 18px 22px; }
      .bw-label { font: 720 11px var(--models-font-sans); text-transform: uppercase; letter-spacing: .1em; color: var(--models-muted,#52655e); }
      .bw h1 { letter-spacing: -.04em; margin: 3px 0; line-height: 1.12; font-size: clamp(26px,4vw,38px); }
      .bw-top { display: grid; grid-template-columns: 1fr 1fr; gap: 25px; align-items: center; }
      .bw-presets { display:flex; gap: 6px; flex-wrap: wrap; margin: 18px 0 12px; }
      .bw button, .bw select { font: 650 12px var(--models-font-sans); cursor:pointer; color: inherit; background:transparent; border:1px solid #81948c70; border-radius:6px; padding:7px 11px; }
      .bw button[aria-pressed=true] { background:#214c41; color:white; border-color:#214c41; }
      .bw button:hover { box-shadow:0 0 0 1px #81948c; }
      .bw-states { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); border-block:1px solid #81948c55; }
      .bw-state { min-width:0; padding:15px 4%; }
      .bw-state + .bw-state { border-left:1px solid #81948c55; }
      .bw-map { height:clamp(150px,min(25vw,100vh - 395px),270px); margin-block:5px; }
      @media(min-width:900px) {
        .bw-score { display:grid; grid-template-columns:1fr auto; align-items:center; }
        .bw-margin { grid-area:2 / 2; text-align:right; }
        .bw-score .bw-label { grid-column:1; }
        .bw-score > :last-child { grid-area:1 / 2; text-align:right; }
      }
      @media(min-width:671px) and (max-height:620px) {
        .bw { padding:12px 16px; }
        .bw-presets { margin:10px 0; }
        .bw-state { padding-block:10px; }
      }
      .bw-detail select { width:100%; padding:5px; margin-bottom:6px; font-size:13px; }
      .bw-detail option { color:#172a26; background:white; }
      @media(max-width:670px) {
        .bw { padding:12px; }
        .bw-top { grid-template-columns:1fr; gap:12px; }
        .bw-presets { display:grid; grid-template-columns:1fr 1fr; margin:12px 0; }
        .bw-states { grid-template-columns:1fr; }
        .bw-state { padding:12px 0; display:grid; grid-template-columns: 1fr 44%; gap:6px; align-items:center; }
        .bw-state + .bw-state { border-left:0; border-top:1px solid #81948c55; }
        .bw-map { height:126px; margin:0; }
        .bw-detail { grid-column:1 / -1; }
      }
    `}</style>
    <div className="bw-top">
      <div>
        <div className="bw-label">2024 presidential election · What if?</div>
        <h1 style={{ fontFamily: typography.heading.fontFamily }}>The last 44 electoral votes</h1>
        <div aria-live="polite" style={typography.control}>
          <b style={{ color: dem >= 270 ? colors.dem : rep >= 270 ? colors.rep : colors.ink }}>
            {dem >= 270 ? "Harris wins" : rep >= 270 ? "Trump wins" : "No majority"}
          </b> · {closest.name} is closest at {margin(closest.pp)}
        </div>
      </div>
      <ElectoralBar dem={dem} rep={rep} />
    </div>
    <div className="bw-presets" aria-label="Scenarios">
      {presets.map(([label, delta, change]) => <button key={label}
        aria-pressed={swing.value === delta && turnout.value === change}
        onClick={() => { swing.setValue(delta); turnout.setValue(change); }}>{label}</button>)}
    </div>
    <div className="bw-states">{result.map(s => <StatePanel key={s.id} state={s} turnout={turnout.value} />)}</div>
    <div style={{ ...typography.caption, marginTop: 12 }}>
      <b>County margin</b> · Percentage points of all votes cast
    </div>
    <Legend scale={scale} style={{ margin: "6px 0 12px" }} />
    <div style={{ ...typography.control, color: colors.muted }}>
      {dem === 270 ? "All three states flip. Harris reaches exactly 270." :
        "Harris needs all three states. Trump needs just one."} Other states stay at their 2024 results.
      {" "}Positive shifts favor Harris. Turnout changes only in the five highest-vote counties per state,
      so it affects state margins while leaving county colors unchanged.
    </div>
    <p style={{ ...typography.caption, color: colors.muted }}>Scenario model · 222 of 222 counties · MEDSL V20 · National Archives, 2024</p>
  </main>;
}
