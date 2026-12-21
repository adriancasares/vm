import { useMemo, useState, useSyncExternalStore } from "react";
import { Dataset, httpSource, parseTable, selectedTable } from "@models/data";
import { Map as CountyMap, Fill, Borders, STATES, statePostal, marginLegend, css, partisan, type MapEvent } from "@models/map";
import { Pane, Select, Segmented, Toggle, MarginChart, Legend, Tooltip, colors, typography, type Param } from "@models/ui";

type Row = {
  contest: string; office: string; year: string; state: string; seat: string;
  unit: string; name: string; kind: string; status: string; winner: string;
  dem: string; rep: string; total: string;
};
type Pick = { office: string; year: string; contest: string };
type Count = {
  dem: number; rep: number; total: number; note: string; split: boolean;
  flags: Set<string>; seats: Set<string>;
};
const offices: Record<string,string> = { house: "House", senate: "Senate", governor: "Governor", president: "President" };
const input = await selectedTable();
const validInput = input && ["contest","office","year","state","seat","unit","name","kind","dem","rep","total","status","winner"]
  .every(c => input.columns.includes(c));

// The local sandbox can bundle the provisional pipeline export. Hosted
// previews require an explicit private input for the same series.
async function localReturns(): Promise<Row[] | null> {
  if (location.hostname !== "127.0.0.1" && location.hostname !== "localhost") return null;
  const response = await fetch("/data/elections.csv");
  if (response.status === 404) return null;
  if (!response.ok) throw Error("Unable to load the local election returns.");
  return parseTable("elections.csv", await response.arrayBuffer()).rows as Row[];
}

async function presidents() {
  const ds = await Dataset.open(httpSource("/data/"));
  const sets = await Promise.all(["2016","2020","2024"].map(async year => {
    const t = await ds.table("president-" + year, "county");
    const d = t.col("dem"), r = t.col("rep"), n = t.col("total");
    return t.geography.ids.flatMap((unit, i) => t.present[i] ? [{
      contest: "president-" + year, office: "president", year, state: statePostal(unit.slice(0, 2))!,
      unit, name: t.geography.names[i], seat: "", kind: "mapped", status: "unchecked", winner: "",
      dem: String(d[i]), rep: String(r[i]), total: String(n[i]),
    }] : []);
  }));
  return sets.flat();
}

const returns = validInput ? input.rows as Row[] : await localReturns();
const rows = returns ?? await presidents();
const cycles = new Map<string, Row[]>(), units = new Map<string, Row>();
const years = new Map<string, string[]>(), races = new Map<string, Row>();
for (const r of rows) {
  if (r.kind === "separate" || !Object.hasOwn(offices, r.office)) continue;
  const key = r.office + r.year;
  if (!cycles.has(key)) {
    cycles.set(key, []);
    years.set(r.office, [...(years.get(r.office) ?? []), r.year].sort());
  }
  cycles.get(key)!.push(r);
  if (r.contest) races.set(r.contest, r);
  if (!units.has(r.unit) || r.kind === "mapped") units.set(r.unit, r);
}
const places = [...units.values()].sort((a,b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
const choices = [...races.values()].sort((a,b) => a.contest.localeCompare(b.contest));
const label = (r: Row) => r.state + (r.office === "house" ? "–" + r.seat.toUpperCase() :
  r.office === "senate" ? r.seat === "special" ? " special" : " regular" : "") +
  (r.winner ? " · Unopposed" : "");
const title = (p: Pick) => p.year + " " + offices[p.office] + (p.contest ? " · " + label(races.get(p.contest)!) : "");

function results(p: Pick) {
  const all = cycles.get(p.office + p.year) ?? [];
  const regular = new Set(all.filter(r => !r.seat).map(r => r.state));
  const portions = new Map<string, number>();
  if (p.office === "house" && p.contest) {
    for (const r of all) if (r.contest) portions.set(r.unit, (portions.get(r.unit) ?? 0) + 1);
  }
  const counts = new Map<string, Count>();
  for (const r of all) {
    if (p.contest && r.contest !== p.contest) continue;
    // A second Senate contest in a state is selectable separately.
    if (!p.contest && r.seat === "special" && regular.has(r.state)) continue;
    const c: Count = counts.get(r.unit) ?? {
      dem: 0, rep: 0, total: 0, note: "", seats: new Set(), flags: new Set(),
      split: (portions.get(r.unit) ?? 0) > 1,
    };
    if (r.status === "differs") c.flags.add("Total differs");
    if (r.status === "unfinished") c.flags.add("Unfinished");
    if (r.status === "called") c.flags.add("Called");
    if (c.split) c.flags.add("County portion");
    counts.set(r.unit, c);
    if (r.kind === "unassigned") c.note = "Unassigned votes";
    else if (r.kind === "unopposed") c.note = "Unopposed · " + r.winner;
    else if ([r.dem,r.rep,r.total].some(v => v == null || v === "" || !Number.isFinite(+v) || +v < 0)) c.note = "Missing count";
    else {
      c.seats.add(label(r));
      c.dem += +r.dem;
      c.rep += +r.rep;
      c.total += +r.total;
    }
  }
  return counts;
}

function margin(c?: Count) {
  return c && !c.note && c.total > 0 ? (c.dem - c.rep) / c.total : undefined;
}
function format(v?: number, shift = false) {
  if (v == null) return "No data";
  if (Math.abs(v) < 1e-10) return shift ? "No change" : "Tie";
  const n = Math.abs(v * 100);
  const amount = n < .05 ? "<0.1" : n.toFixed(1);
  return (v > 0 ? "D" : "R") + (shift ? " " + amount + " pp" : "+" + amount);
}
const color = (v?: number) => !v ? colors.muted : v > 0 ? colors.dem : colors.rep;
const num = (v: number) => v.toLocaleString("en-US");

// Bind the dependent controls to one selection so changing year or swapping
// sides updates the available races and the chosen value together.
function choice(name: string, value: string, options: string[], setValue: (v: string) => void): Param<string> {
  return { value, setValue, schema: { kind: "enum", name, default: value, options } };
}

function Selector({ side, pick, change }: { side: string; pick: Pick; change: (p: Pick) => void }) {
  const { office, year, contest } = pick;
  const options = choices.filter(r => r.office === office && r.year === year).map(r => r.contest);
  function selectOffice(office: string) {
    const available = years.get(office)!;
    change({ office, year: available.includes(year) ? year : available.at(-1)!, contest: "" });
  }
  const all = office === "house" ? "All districts" : office === "senate" ? "All states · regular first" : "All states";
  return <section className="picks">
    <div className="selection">
      <Select param={choice(side + " office", office, Object.keys(offices).filter(o => years.has(o)), selectOffice)}
        format={o => offices[o]}/>
      <Select param={choice(side + " year", year, years.get(office)!, year => change({office, year, contest:""}))}/>
    </div>
    {office !== "president" && <Select key={office+year} searchable
      param={choice(side + " race", contest, ["", ...options], contest => change({office, year, contest}))}
      format={id => id ? label(races.get(id)!) : all}/>}
  </section>;
}

const small = window.matchMedia("(max-width: 720px)");
function watchSize(update: () => void) {
  small.addEventListener("change", update);
  return () => small.removeEventListener("change", update);
}
const stateNames = new Map(STATES.map(([,code,name]) => [code,name]));
const caption = { ...typography.caption, color:colors.muted };
const action = { ...typography.control, fontWeight:600, borderRadius:7, border:"1px solid " + colors.line,
  background:"Canvas", color:colors.accent, padding:"6px 12px" };

export default function Model() {
  if (!choices.length) return <p>Choose the general elections CSV under My input.</p>;
  return <Comparison/>;
}

function Comparison() {
  const first = years.has("house") ? "house" : choices[0].office;
  const available = years.get(first)!;
  const [pair, setPair] = useState(() => available.slice(-2).map(year => ({ year, office:first, contest:"" })));
  const [from, to = from] = pair;
  const [mode, setMode] = useState("Swing");
  const [focus, setFocus] = useState("");
  const compact = useSyncExternalStore(watchSize, () => small.matches);
  const [borders, setBorders] = useState(true);
  const [hover, setHover] = useState<MapEvent>();
  const [query, search] = useState("");
  const [page, turn] = useState(0);
  function reset() { setHover(undefined); search(""); turn(0); }
  function choose(a: Pick, b: Pick) {
    setPair([a,b]); reset();
    // Auto-zoom only when both elections cover the state. Otherwise the
    // individual views need the national extent to show disjoint races.
    const race = a.contest || b.contest;
    const previousFocus = from.contest || to.contest ? "" : focus;
    const state = race ? races.get(race)!.state : previousFocus;
    const covers = (p: Pick) => p.contest ? races.get(p.contest)!.state === state
      : cycles.get(p.office + p.year)?.some(r => r.state === state);
    setFocus(state && covers(a) && covers(b) ? state : "");
  }
  const swing = mode === "Swing";
  const { list, values, overlap, historical, availableCount } = useMemo(() => {
    const a = results(from), b = results(to);
    const list = places.filter(r => (!focus || r.state === focus) && (a.has(r.unit) || b.has(r.unit))).map(r => {
      const left = a.get(r.unit), right = b.get(r.unit);
      const start = margin(left), end = margin(right);
      // A district portion and the whole county can share a FIPS code.
      // Keep both margins visible but avoid implying a common electorate.
      const split = (left?.split || right?.split) && from.contest !== to.contest;
      const shift = start == null || end == null || split ? undefined : end - start;
      const value = swing ? shift : mode === "From" ? start : end;
      return { ...r, start, end, shift, value, left, right };
    });
    const usable = list.filter(r => r.value != null);
    const mapped = usable.filter(r => r.kind === "mapped");
    return { list, values: Object.fromEntries(mapped.map(r => [r.unit, r.value!])),
      overlap: list.filter(r => r.shift != null).length, historical: usable.length - mapped.length, availableCount: usable.length };
  }, [from,to,mode,focus]);
  const unitOptions = useMemo(() => ["", ...list.map(r => r.unit)], [list]);
  const shown = query ? list.filter(r => r.unit === query) : list;
  // MarginChart uses blue on the left, the map uses positive values for D.
  const chart = useMemo(() => list.filter(r => r.value != null)
    .sort((a,b) => Math.abs(b.value!) - Math.abs(a.value!))
    .map(r => ({ id:r.unit, label:r.name + ", " + r.state, margin:-r.value! })), [list]);
  const point = hover && list.find(r => r.unit === hover.unit.id);
  const cutoffs = swing ? [0.01,0.03,0.06] as const : [0.05,0.15,0.3] as const;
  const legend = marginLegend({ cutoffs, labels:["",""],showMissing:false });
  const zoom = (st?: string) => { setFocus(st ?? ""); reset(); };
  const tooltipRows: [Pick, Count | undefined][] = [[from,point?.left],[to,point?.right]];
  const description = swing ? "Change in margin" : title(mode === "From" ? from : to);
  const heading = swing ? title(from) + " → " + title(to) : description;
  const side = compact ? "middle" : "left";
  const comparison = <span role="status" style={caption}>
    <b style={{color:colors.ink}}>{num(overlap)}</b> of {num(list.length)} units comparable
  </span>;
  return <main style={{...typography.control, color:colors.ink, padding:8, height:"100dvh", boxSizing:"border-box"}}>
    <style>{styles}</style>
    <Pane primary="map">
      <Pane.Item id="map" title="Map">
        <div className="mapView">
          <header>
            <div className="line" style={caption}>
              <span style={{...typography.label,color:colors.accent}}>{swing ? "County swing" : "County margin"}</span>
              {returns && <strong>{validInput ? "My input" : "Local returns"} · Provisional</strong>}
            </div>
            <h1 style={{...typography.heading,margin:"5px 0"}}>{heading}</h1>
            {comparison}
            {input && !validInput && <p role="alert">The selected file has different columns. Showing the default data.</p>}
            {!returns && <p style={caption}>Presidential sample only. Select general-elections-2016-2026.csv
              under <b>My input</b> for House, Senate and governor races.</p>}
          </header>
          <div style={{position:"relative", flex:"1 0 180px", minHeight:0}}>
            <CountyMap geography="county" padding={8} focus={focus || null} onFocusChange={zoom}
              onHover={setHover} onClick={setHover} aria-label={heading + " by county"} style={{height:"100%"}}>
              <Fill values={values} cutoffs={cutoffs}/>
              {borders && <Borders width={focus ? .8 : .28} color={[255,255,255,145]}/>}
              <Borders level="state" width={1.15}/>
            </CountyMap>
            {hover && <Tooltip x={hover.x} y={hover.y}>
              <strong>{hover.unit.name}, {statePostal(hover.unit.state)}</strong>
              {tooltipRows.map(([p,c],i) => <div key={i} style={{marginBlock:6}}>
                {title(p)} · {c?.note || format(margin(c))}
                {c && !c.note && <div>{num(c.total)} votes
                  {!p.contest && p.office !== "president" && " · " + [...c.seats].join(", ")}
                  {c.flags.size > 0 && " · " + [...c.flags].join(", ")}
                </div>}
              </div>)}
              <strong>Swing · {format(point?.shift,true)}</strong>
            </Tooltip>}
          </div>
          {!availableCount && <p>{swing ? "No comparable units. Switch to From or To to see each election separately." : "No recorded margins for this selection."}</p>}
          {availableCount > 0 && availableCount === historical && <p>These boundaries predate the map. Open Counties for returns.</p>}
          <footer style={caption}>
            <div className="line">
              <b style={{color:colors.rep}}>{swing ? "Toward R" : "Republican"}</b>
              <span>Percentage points</span>
              <b style={{color:colors.dem}}>{swing ? "Toward D" : "Democratic"}</b>
            </div>
            <Legend scale={legend} format={text => text === "Tie" ? "0" : text.trim().replace("–<","–")}
              style={{display:"grid",gridTemplateColumns:"repeat(9,minmax(0,1fr))",marginBlock:7,fontSize:"clamp(9px,3.1cqw,12px)"}}/>
            <span style={{display:"inline-block",width:10,height:10,borderRadius:2,background:css(partisan.missing)}}/> No mapped data
            {!!historical && " · " + historical + " historical units in Counties"}
          </footer>
        </div>
      </Pane.Item>
      <Pane.Item id="compare" title="Compare" defaultPosition={side}>
        <div className="view settings">
          <div className="line">
            <h2 style={{...typography.heading,margin:0}}>Election swing</h2>
            <button style={action} onClick={() => choose(to,from)}>⇄ Swap</button>
          </div>
          <Selector side="From" pick={from} change={p => choose(p,to)}/>
          <Selector side="To" pick={to} change={p => choose(from,p)}/>
          <Segmented param={choice("Map view",mode,["From","Swing","To"],v => { setMode(v); setHover(undefined); })}/>
          <Select searchable param={choice("Zoom to state",focus,["", ...stateNames.keys()],zoom)}
            format={v => stateNames.get(v) ?? "United States"}/>
          <Toggle param={{ value:borders, setValue:setBorders, schema:{name:"County borders",kind:"boolean",default:true} }}/>
          <div style={caption}>Swing measures the change in the Democratic minus Republican vote margin.
            {" "}{[from,to].some(p => p.office === "house" && p.contest)
              ? "The individual views show district portions. Swing excludes known split portions across different races."
              : [from,to].some(p => p.office === "house") && "House votes are summed by county before computing margins."}
            {" "}{[from,to].some(p => p.office === "senate" && !p.contest) && "Regular races take priority when both Senate seats are on the ballot."}
          </div>
        </div>
      </Pane.Item>
      <Pane.Item id="counties" title="Counties" defaultPosition="middle">
        <div className="view">
          <h2 style={{...typography.heading,margin:"0 0 12px"}}>{title(from)} → {title(to)}</h2>
          <Select searchable param={choice("Reporting unit",query,unitOptions,id => {search(id);turn(0);})}
            format={id => id ? units.get(id)!.name + ", " + units.get(id)!.state : "All reporting units"}/>
          <table style={typography.caption}>
            <thead><tr><th>County or unit</th><th>From</th><th>To</th><th>Swing</th></tr></thead>
            <tbody>{shown.slice(page*10,page*10+10).map(r => <tr key={r.unit}>
              <td>{r.name}, {r.state}{r.kind === "historical" && <small>Historical</small>}</td>
              {[r.left,r.right].map((c,i) => <td key={i} style={{color:color(margin(c))}}>
                {c?.note || format(margin(c))}
                {c && !c.note && <><small>{num(c.total)} votes</small>
                  {c.flags.size > 0 && <small>{[...c.flags].join(" · ")}</small>}</>}
              </td>)}
              <td style={{color:color(r.shift)}}>{format(r.shift,true)}</td>
            </tr>)}</tbody>
          </table>
          <div className="line" style={caption}>
            <span>{shown.length ? (page*10+1)+"–"+Math.min(shown.length,page*10+10)+" of "+num(shown.length) : "No matching units"}</span>
            {shown.length > 10 && <div>
              <button style={action} disabled={!page} onClick={() => turn(page-1)}>Previous</button>{" "}
              <button style={action} disabled={(page+1)*10>=shown.length} onClick={() => turn(page+1)}>Next</button>
            </div>}
          </div>
        </div>
      </Pane.Item>
      <Pane.Item id="margins" title="Margins" defaultPosition="middle">
        <div className="view">
          <h2 style={{...typography.heading,margin:0}}>{heading}</h2>
          <p style={caption}>Largest {swing ? "swings" : "margins"} first · {num(chart.length)} units with data</p>
          <MarginChart rows={chart} label="County" visibleRows={15} format={v => format(-v,swing)}/>
        </div>
      </Pane.Item>
      <Pane.Item id="coverage" title="Coverage" defaultPosition={side}>
        <div className="view" style={typography.body}>
          <h2 style={{...typography.heading,margin:"0 0 5px"}}>Data coverage</h2>
          <div style={caption}>{num(overlap)} comparable · {num(list.length - overlap)} unavailable for swing</div>
          <p>Margin is (Democratic votes − Republican votes) divided by all reported votes. Swing is the second margin minus the first, in percentage points.</p>
          <p>Gray indicates missing or incompatible geography, an election without a vote count, or no comparable race. The Counties tab retains historical units. Separate ballots stay outside county totals.</p>
          {returns && <p>These returns are provisional. Some race totals differ from comparison files and some 2026 results are unfinished. The Counties tab flags affected races. Party margins cannot identify the winning candidate in same-party contests.</p>}
          <div style={caption}>Sources · {returns ? "MIT Election Lab, Heideman, Algara and Amlani, OpenElections, state election offices, Wikipedia contributors and Call the Map with civicAPI." : "MIT Election Lab, presidential returns."}</div>
        </div>
      </Pane.Item>
    </Pane>
  </main>;
}

const styles = `
  .mapView,.view{box-sizing:border-box;padding:14px;container-type:inline-size}
  .mapView{display:flex;flex-direction:column;gap:10px;height:100%}
  .line{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
  .settings,.picks,.selection{display:grid;gap:12px;min-width:0}
  .settings{gap:18px;grid-template-columns:minmax(0,1fr)}
  .selection{grid-template-columns:minmax(0,1fr) minmax(110px,36%)}
  .picks{border-bottom:1px solid ${colors.line};padding-bottom:16px;grid-template-columns:minmax(0,1fr)}
  .view button:disabled{opacity:.5;cursor:default}
  .view table{border-collapse:collapse;table-layout:fixed;overflow-wrap:anywhere;width:100%;margin-block:14px}
  .view th,.view td{padding:9px 4px;text-align:right;border-bottom:1px solid ${colors.line}}
  .view th{color:${colors.muted}}.view td{font-weight:650}
  .view td:first-child,.view th:first-child{text-align:left;width:32%}
  .view small{display:block;font-size:11px;font-weight:400;color:${colors.muted}}
  @container (max-width:270px){.selection{grid-template-columns:minmax(0,1fr)}}
`;
