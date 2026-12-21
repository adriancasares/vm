import { Borders, Fill, Map, Region, State } from "@models/map";

export default function Model() {
  return <Map padding={12}>
    <Fill color="#dbe4e1" />
    <Region ids={["WA", "OR", "CA"]} fill="#347e76" />
    <State id="NV">
      <Fill color="#d28a24" pattern="hatch" />
    </State>
    <Borders />
  </Map>;
}
