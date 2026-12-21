import { useParam } from "@models/ui";
import { Borders, Fill, Map, Region, State } from "@models/map";

export default function Model() {
  const hatch = useParam("hatch", true, { label: "Hatch Nevada" });
  return <Map padding={12}>
    <Fill color="#dbe4e1" />
    <Region ids={["WA", "OR", "CA"]} fill="#347e76" />
    <State id="NV">
      <Fill color="#d28a24" pattern={hatch.value ? "hatch" : undefined} />
    </State>
    <Borders />
  </Map>;
}
