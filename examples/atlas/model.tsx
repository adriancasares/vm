import { Map, Fill, Borders } from "@models/map";
import { useParam, Select } from "@models/ui";

export default function Atlas() {
  const level = useParam("level", "cd", {
    label: "Boundary layer",
    options: ["state", "county", "cd"]
  });
  const width = useParam("width", 0.7, {
    label: "Line width", min: 0.1, max: 3, step: 0.1
  });

  return (
    <main style={{ padding: "4% 5%" }}>
      <h1>US boundary atlas</h1>
      <p>Click a state to zoom in. Click outside to zoom out.</p>
      <Map geography={level.value}>
        <Fill color="#c8e4dc" />
        <Borders color="#33635b" width={width.value} />
        <Borders level="state" color="#173c35" outline />
      </Map>
      <Select param={level} format={v => ({
        state: "States", county: "Counties",
        cd: "Congressional districts"
      })[v]} />
    </main>
  );
}
