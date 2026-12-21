import { Borders, County, Fill, Map, State } from "@models/map";

export default function Model() {
  return <Map focus="AZ" padding={12}>
    <State id="AZ">
      <Fill level="county" color="#f6d598" />
      <County id="04013">
        <Fill level="county" color="#c46934" />
      </County>
      <Borders level="county" />
    </State>
  </Map>;
}
