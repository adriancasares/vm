import { useState } from "react";
import type { MapEvent } from "@models/map";
import { Map, Fill, Borders, marginLegend, stateName } from "@models/map";
import { Legend, Tooltip, typography, useParam } from "@models/ui";
import { Dataset, httpSource } from "@models/data";

const data = await Dataset.open(httpSource("/data/"));
const base = await data.results("demo", "state");

export default function Model() {
  const swing = useParam("swing", 0, {
    label: "Uniform swing (pp)",
    min: -15, max: 15, step: 0.5
  });
  const lines = useParam("lines", true, {
    label: "State borders"
  });

  const [hover, setHover] = useState<MapEvent>();
  const result = base.swing(swing.value);
  const margin = hover ? result.margins[hover.unit.id] : 0;
  const margins = Object.values(result.margins);
  const blue = margins.filter(m => m > 0).length;
  const red = margins.filter(m => m < 0).length;

  return (
    <main style={{ padding: "4% 5%" }}>
      <h1>State by state</h1>
      <div style={typography.value}>
        <strong style={{ color: "#3562aa" }}>{blue} Democratic</strong>
        {"  ·  "}{51 - blue - red} tied{"  ·  "}
        <strong style={{ color: "#b83e37" }}>{red} Republican</strong>
      </div>

      <div style={{ position: "relative" }}>
        <Map geography="state" onHover={setHover}
          style={{ height: "clamp(160px, 100vh - 176px, 56vw)" }}>
          <Fill values={result.margins} />
          {lines.value && <Borders width={1.25} />}
        </Map>
        {hover && <Tooltip x={hover.x} y={hover.y}>
          {stateName(hover.unit.id)} · {margin === 0 ? "Tie" :
            (margin > 0 ? "D+" : "R+") +
            (100 * Math.abs(margin)).toFixed(1)}
        </Tooltip>}
      </div>
      <Legend scale={marginLegend({ showMissing: false })} />
    </main>
  );
}
