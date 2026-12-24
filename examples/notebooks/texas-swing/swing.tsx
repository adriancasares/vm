import { useState } from "react";
import { selectedTable } from "@models/data";
import { Borders, Fill, Map, type MapEvent } from "@models/map";
import { colors, Legend, typography, useParam } from "@models/ui";

const table = await selectedTable().catch(() => null);
const counties = (table?.rows ?? []).filter(row => row.swing_pp != null);
const values = Object.fromEntries(counties.map(row => [String(row.id), Number(row.swing_pp)]));
const legend = { domain: ["Toward Republicans", "Toward Democrats"], colors: ["#ba493d", "#3768ae"] };
const shift = (n: number) => Math.abs(n) < 0.005 ? "Even" : (n > 0 ? "D +" : "R +") + Math.abs(n).toFixed(2) + " pp";

export default function Swing() {
  const weighting = useParam("weights", "Equal counties", {
    label: "Weight by", options: ["Equal counties", "2016 votes", "2020 votes"],
  });
  const [focus, setFocus] = useState<MapEvent>();
  if (!counties.length) return <p>Run the counties query to compare the two elections.</p>;
  const weights = counties.map(c => weighting.value === "Equal counties" ? 1 :
    Number(weighting.value === "2016 votes" ? c.votes16 : c.votes20));
  const total = weights.reduce((sum, n) => sum + n, 0);
  const mean = counties.reduce((sum, c, i) => sum + Number(c.swing_pp) * weights[i], 0) / total;
  const index = focus ? counties.findIndex(c => c.id === focus.unit.id) : -1;
  return <section style={{ ...typography.body, color: colors.ink, padding: 16, maxWidth: 1000, margin: "auto" }}>
    <div style={{ ...typography.label, color: colors.muted }}>Texas · Presidential margin change · 2016–20</div>
    <h2 style={{ ...typography.heading, margin: "5px 0" }}>Average county swing
      <span style={{ ...typography.value, color: mean > 0 ? colors.dem : colors.rep }}> {shift(mean)}</span>
    </h2>
    <div style={typography.control}>{weighting.value} · {counties.length} of {table?.total} counties matched</div>
    <Map geography="county" focus="TX" clickToFocus={false} aria-label="Texas county swing" onHover={setFocus}
      style={{ height: "clamp(160px, 100vh - 185px, 580px)" }}>
      <Fill values={values} color={n => n > 0 ? legend.colors[1] : n < 0 ? legend.colors[0] : "#e5e9e6"} missing="#eeeeeb" />
      <Borders level="county" width={0.5} color="#fff" />
      <Borders level="state" width={1.2} color="#67736d" />
    </Map>
    <Legend scale={legend} />
    <div style={{ ...typography.caption, marginTop: 8 }} aria-live="polite">
      {index < 0 ? "Change the weights to recalculate the average. Each county keeps its own swing."
        : counties[index].name + " · " + shift(Number(counties[index].swing_pp)) + " · " +
          (100 * weights[index] / total).toFixed(2) + "% of the weight"}
    </div>
  </section>;
}
