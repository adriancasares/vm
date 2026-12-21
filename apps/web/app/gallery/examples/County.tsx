import { useParam } from "@models/ui";
import { Borders, County, Fill, Map, State, STATES, stateFips, useGeometry } from "@models/map";

export default function Model() {
  const state = useParam("state", "AZ", { label: "State", options: STATES.map(s => s[1]) });
  const { geometry, error } = useGeometry("county");
  if (!geometry) return <p>{error?.message ?? "Loading counties…"}</p>;
  const fips = stateFips(state.value);
  const choices = geometry.ids
    .flatMap((id, i) => geometry.states[i] === fips ? [{ id, name: geometry.names[i] }] : [])
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!choices.length) return <p>No county boundaries available.</p>;
  return <CountyMap state={state.value} choices={choices} />;
}

function CountyMap({ state, choices }: { state: string; choices: { id: string; name: string }[] }) {
  const colors: Record<string, string> = { Amber: "#c46934", Blue: "#4369ae", Teal: "#217669", Rose: "#b44962" };
  const accent = useParam("accent", "Amber", { label: "Highlight", options: Object.keys(colors) });
  const hatch = useParam("hatch", false, { label: "Hatched fill" });
  const outline = useParam("outline", false, { label: "Outline selection" });
  const width = useParam("width", 1, { label: "Border width", min: 0, max: 3, step: 0.5 });
  const padding = useParam("padding", 12, { label: "Padding", min: 0, max: 40 });
  const options = choices.map(row => row.name + " · " + row.id);
  const county = useParam("county", options.find(s => s.endsWith("04013")) ?? options[0], {
    label: "County", options,
  });
  const selected = choices[options.indexOf(county.value)];

  return <Map focus={state} padding={padding.value} clickToFocus={false}
    onClick={event => {
      const i = choices.findIndex(row => row.id === event.unit.id);
      if (i >= 0) county.setValue(options[i]);
    }}>
    <State id={state}>
      <Fill level="county" color="#f6d598" />
      {width.value > 0 && <Borders level="county" width={width.value} />}
      <County id={selected.id}>
        <Fill level="county" color={colors[accent.value]} pattern={hatch.value ? "hatch" : undefined} />
        {outline.value && <Borders level="county" color="#192f29" width={2} />}
      </County>
    </State>
  </Map>;
}
