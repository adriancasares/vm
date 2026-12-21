import { useParam } from "@models/ui";
import { Borders, Fill, Map, Region, State, STATES } from "@models/map";

export default function Model() {
  const regions: Record<string, string[]> = {
    Pacific: ["WA", "OR", "CA"],
    Southwest: ["AZ", "NM", "OK", "TX"],
    "Great Lakes": ["MN", "WI", "IL", "IN", "MI", "OH", "PA", "NY"],
    "New England": ["ME", "NH", "VT", "MA", "RI", "CT"],
  };
  const region = useParam("region", "Pacific", { label: "Region", options: Object.keys(regions) });
  const state = useParam("state", "NV", { label: "Highlight", options: STATES.map(s => s[1]) });
  const colors: Record<string, string> = { Teal: "#347e76", Gold: "#d28a24", Blue: "#4369ae", Rose: "#b44962" };
  const fill = useParam("fill", "Teal", { label: "Region fill", options: Object.keys(colors) });
  const accent = useParam("accent", "Gold", { label: "State fill", options: Object.keys(colors) });
  const hatch = useParam("hatch", true, { label: "Hatch highlight" });
  const dark = useParam("dark", false, { label: "Dark hatch background" });
  const width = useParam("width", 1, { label: "Border width", min: 0, max: 4, step: 0.5 });
  const zoom = useParam("zoom", false, { label: "Zoom to highlight" });

  return <Map padding={12} focus={zoom.value ? state.value : null}
    onFocusChange={id => { if (id) state.setValue(id); }}>
    <Fill color="#dbe4e1" />
    <Region ids={regions[region.value]} fill={colors[fill.value]} />
    <State id={state.value}>
      <Fill color={colors[accent.value]} pattern={hatch.value ? "hatch" : undefined}
        patternBackground={dark.value ? "#243537" : "#f7f6f2"} />
    </State>
    {width.value > 0 && <Borders width={width.value} />}
  </Map>;
}
