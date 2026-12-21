import { useState } from "react";
import { Dataset, httpSource, type ResultSet } from "@models/data";
import {
  Map, Fill, Borders, STATES, statePostal, marginLegend, partisan, css, type MapEvent
} from "@models/map";
import { Legend, Tooltip, colors, typography, useParam } from "@models/ui";

const data = await Dataset.open(httpSource("/data/"));
const years = ["2016", "2020", "2024"];
const [y16, y20, y24] = await Promise.all(years.map(year =>
  data.results("president-" + year, "county")));

function swing(from: ResultSet, to: ResultSet) {
  return to.geography.keyed(to.marginShift(from));
}

const views: Record<string, Readonly<Record<string, number>>> = {
  "2016": y16.margins, "2020": y20.margins, "2024": y24.margins,
  "2016 → 2020": swing(y16, y20),
  "2020 → 2024": swing(y20, y24),
  "2016 → 2024": swing(y16, y24),
};

const periods = Object.keys(views).filter(key => !years.includes(key));

function describe(value: number, shift = false) {
  if (!Number.isFinite(value)) return "No data";
  if (!value) return shift ? "No change" : "Tie";
  const points = Math.abs(value * 100);
  const amount = points < 0.05 ? "<0.1" : points.toFixed(1);
  const party = value > 0 ? "D" : "R";
  return shift ? amount + " pts toward " + party : party + "+" + amount;
}

export default function Counties() {
  const view = useParam("view", "2024", {
    label: "Election or swing", options: Object.keys(views)
  });
  const [focus, setFocus] = useState<string>();
  const [hover, setHover] = useState<MapEvent>();
  const shift = !years.includes(view.value);
  const cutoffs = shift ? [0.01, 0.03, 0.06] as const : [0.05, 0.15, 0.30] as const;
  const values = views[view.value];
  const scale = marginLegend({ cutoffs, labels: ["", ""], showMissing: false });

  function zoom(state?: string) {
    setHover(undefined);
    setFocus(state);
  }

  return (
    <main style={{ padding: "3% 4%", color: colors.ink }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: "clamp(20px, 5vw, 34px)" }}>President by county</h1>
        <select aria-label="Zoom to state" value={focus ?? ""}
          onChange={e => zoom(e.target.value || undefined)}
          style={{ ...typography.caption, maxWidth: "36%", padding: 6, color: colors.ink,
            border: "1px solid " + colors.line, borderRadius: 6, background: "white" }}>
          <option value="">All states</option>
          {STATES.map(([, code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </header>

      <div style={{ display: "flex", gap: "6px 12px", flexWrap: "wrap", margin: "12px 0 4px" }}>
        {Object.entries({ Margin: years, Swing: periods }).map(([label, options]) =>
          <div key={label} role="group" aria-label={label} style={{
            display: "flex", alignItems: "center", gap: 2, flex: label === "Swing" ? "1.5 1 auto" : "1 1 auto"
          }}>
            <span style={{ ...typography.label, color: colors.muted, width: 58 }}>{label}</span>
            {options.map(key =>
              <button key={key} aria-pressed={key === view.value} onClick={() => view.setValue(key)}
                style={{ ...typography.caption, flex: 1, whiteSpace: "nowrap", padding: "7px 3px", fontSize: "clamp(10px, 3.3vw, 12px)",
                  border: 0, borderRadius: 5, fontWeight: 700,
                  background: key === view.value ? colors.accent : "#eff3f0",
                  color: key === view.value ? "white" : colors.ink }}>{key}</button>)}
          </div>)}
      </div>

      <div style={{ position: "relative" }}>
        <Map geography="county" padding={8} focus={focus ?? null} onFocusChange={zoom}
          onHover={setHover} onClick={setHover}
          aria-label={"County " + (shift ? "swing " : "margin ") + view.value}
          style={{ height: "clamp(158px, 100vh - 218px, 59vw)" }}>
          <Fill values={values} cutoffs={cutoffs} />
          <Borders width={focus ? 0.8 : 0.3} color={[255, 255, 255, 140]} />
          <Borders level="state" width={1.1} />
        </Map>
        {hover && <Tooltip x={hover.x} y={hover.y}>
          <strong>{hover.unit.name}, {statePostal(hover.unit.state)}</strong>
          {view.value.split(" → ").map(year =>
            <div key={year}>{year} · {describe(views[year][hover.unit.id])}</div>)}
          {shift && <b>Swing · {describe(values[hover.unit.id], true)}</b>}
        </Tooltip>}
      </div>

      <div style={{ ...typography.caption, display: "flex", justifyContent: "space-between", margin: "4px 0 6px" }}>
        <b style={{ color: colors.rep }}>{shift ? "Toward R" : "Republican"}</b>
        <span>{shift ? "Swing" : "Margin"} · percentage points</span>
        <b style={{ color: colors.dem }}>{shift ? "Toward D" : "Democratic"}</b>
      </div>
      <Legend scale={scale} format={label => shift && label === "Tie" ? "0" : label.trim().replace("–<", "–")}
        style={{ display: "grid", gridTemplateColumns: "repeat(9, 1fr)", fontSize: "clamp(9px, 3vw, 12px)" }} />
      <p style={{ ...typography.caption, color: colors.muted, margin: "8px 0 0" }}>
        <span style={{ background: css(partisan.missing), display: "inline-block", width: 10, height: 10 }} />
        {" "}Unmatched boundaries · Connecticut{view.value === "2024" ? "" : " and Alaska"}.
        Alaska uses House districts.
        <br />Source · MIT Election Data and Science Lab
      </p>
    </main>
  );
}
