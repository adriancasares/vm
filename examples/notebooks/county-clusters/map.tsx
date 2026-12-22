import { useState } from "react";
import { selectedTable } from "@models/data";
import { Map, Fill, Borders, type MapEvent } from "@models/map";

const table = await selectedTable();
const colors = ["#087e8b", "#eaa137", "#815ac0", "#d25063", "#597746", "#4075bd", "#984d2c"];
function color(id: number) {
  if (!Number.isFinite(id)) return "#d5d2ca";
  if (colors[id]) return colors[id];
  const angle = id * 2.39996;
  return "#" + [0, 2, 4].map(offset =>
    Math.round(130 + 85 * Math.cos(angle + offset)).toString(16).padStart(2, "0")
  ).join("");
}
const values: Record<string, number> = {};
const groups: Record<number, { count: number; first: number; second: number }> = {};
for (const row of table?.rows ?? []) {
  const id = Number(row.cluster);
  values[String(row.id)] = id;
  const group = groups[id] ??= { count: 0, first: 0, second: 0 };
  group.count++;
  group.first += Number(row.swing20);
  group.second += Number(row.swing24);
}

function swing(points: number) {
  if (Math.abs(points) < 0.05) return "Even";
  return (points > 0 ? "D+" : "R+") + Math.abs(points).toFixed(1);
}

export default function Clusters() {
  const [hover, setHover] = useState<MapEvent>();
  const [active, select] = useState<number>();
  if (!table) return <p>Run the clustering step to see the county map.</p>;
  const group = hover && values[hover.unit.id];
  return <section style={{ padding: 8, fontSize: 14 }}>
    <strong>County swing groups · 2016–2024</strong>
    <div>{hover ? hover.unit.name + " · " + (group === undefined ? "No data" : "Group " + (group + 1))
      : table.total + " reporting units"}</div>
    <Map geography="county" onHover={setHover} aria-label="County swing groups"
      style={{ height: "clamp(150px, min(53vw, 100vh - 206px), 520px)" }}>
      <Fill values={values} color={v => active === undefined || active === v ? color(v) : "#e5e4df"} />
      <Borders level="state" />
    </Map>
    <p style={{ margin: "4px 0 8px" }}>Mean swing in points · 2016–20 / 2020–24</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(122px, 100%), 1fr))", gap: 6 }}>
      {Object.entries(groups).map(([key, g]) => {
        const id = Number(key);
        return <button key={id} aria-pressed={active === id} onClick={() => select(active === id ? undefined : id)}
          style={{ cursor: "pointer", background: active === id ? "#e7f1ef" : "#f7f7f5", color: "#19322b",
            font: "inherit", fontSize: 12, border: "none", borderLeft: "5px solid " + color(id), borderRadius: 4,
            padding: 6, textAlign: "left", lineHeight: 1.4 }}>
          <strong>Group {id + 1}</strong> · {g.count}<br />
          {swing(g.first / g.count)} / {swing(g.second / g.count)}
        </button>;
      })}
    </div>
  </section>;
}
