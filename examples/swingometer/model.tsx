import { Map, Fill, Borders, marginLegend } from "@models/map";
import { Legend, useParam } from "@models/ui";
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

  const result = base.swing(swing.value);
  const margins = Object.values(result.margins);
  const blue = margins.filter(m => m > 0).length;
  const red = margins.filter(m => m < 0).length;

  return (
    <main style={{ padding: "4% 5%" }}>
      <h1>State by state</h1>
      <strong style={{ color: "#3562aa" }}>{blue} Democratic</strong>
      {"  ·  "}{51 - blue - red} tied{"  ·  "}
      <strong style={{ color: "#b83e37" }}>{red} Republican</strong>

      <Map geography="state">
        <Fill values={result.margins} />
        {lines.value && <Borders width={1.25} />}
      </Map>
      <Legend scale={marginLegend({ showMissing: false })} />
    </main>
  );
}
