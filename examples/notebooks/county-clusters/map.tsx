import { useState } from "react";
import { selectedTable } from "@models/data";
import { Map, Fill, Borders, type MapEvent } from "@models/map";

const table = await selectedTable();
const colors = ["#087e8b", "#eaa137", "#815ac0", "#d25063", "#597746", "#4075bd"];
const values = Object.fromEntries((table?.rows ?? []).map(row => [row.id, Number(row.cluster)]));

export default function Clusters() {
  const [hover, setHover] = useState<MapEvent>();
  if (!table) return <p>Run the clustering step to see the county map.</p>;
  return <section>
    <Map geography="county" onHover={setHover} style={{ height: "clamp(210px, 57vw, 520px)" }}>
      <Fill values={values} color={v => colors[v]} />
      <Borders level="state" />
    </Map>
    <p>{hover ? hover.unit.name + " · " + (Number.isFinite(values[hover.unit.id])
      ? "Group " + (values[hover.unit.id] + 1) : "No data") : table.total + " reporting units"}</p>
  </section>;
}
