import { useParam } from "@models/ui";
import { Borders, District, Fill, Map, State, STATES, stateFips, useGeometry } from "@models/map";

export default function Model() {
  const state = useParam("state", "CO", { label: "State", options: STATES.map(s => s[1]) });
  const { geometry, error } = useGeometry("cd");
  if (!geometry) return <p>{error?.message ?? "Loading districts…"}</p>;
  const fips = stateFips(state.value);
  const ids = geometry.ids.filter((_, i) => geometry.states[i] === fips).sort();
  if (!ids.length) return <p>No district boundaries available.</p>;
  return <DistrictMap state={state.value} ids={ids} />;
}

function DistrictMap({ state, ids }: { state: string; ids: string[] }) {
  const colors: Record<string, string> = { Blue: "#4369ae", Teal: "#217669", Rose: "#b44962", Amber: "#c46934" };
  const accent = useParam("accent", "Blue", { label: "Highlight", options: Object.keys(colors) });
  const hatch = useParam("hatch", false, { label: "Hatched fill" });
  const outline = useParam("outline", false, { label: "Outline selection" });
  const width = useParam("width", 1, { label: "Border width", min: 0, max: 3, step: 0.5 });
  const padding = useParam("padding", 12, { label: "Padding", min: 0, max: 40 });
  const options = ids.map(id => state + "-" + (id.endsWith("00") ? "AL" : id.slice(2)));
  const district = useParam("district", options.includes("CO-03") ? "CO-03" : options[0], {
    label: "District", options,
  });

  return <Map focus={state} padding={padding.value} clickToFocus={false}
    onClick={event => {
      const i = ids.indexOf(event.unit.id);
      if (i >= 0) district.setValue(options[i]);
    }}>
    <State id={state}>
      <Fill level="cd" color="#b5cbee" />
      {width.value > 0 && <Borders level="cd" width={width.value} />}
      <District id={district.value}>
        <Fill level="cd" color={colors[accent.value]} pattern={hatch.value ? "hatch" : undefined} />
        {outline.value && <Borders level="cd" color="#192f29" width={2} />}
      </District>
    </State>
  </Map>;
}
