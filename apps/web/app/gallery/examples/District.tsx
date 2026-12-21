import { Borders, District, Fill, Map, State } from "@models/map";

export default function Model() {
  return <Map focus="CO" padding={12}>
    <State id="CO">
      <Fill level="cd" color="#b5cbee" />
      <District id="CO-03">
        <Fill level="cd" color="#4369ae" />
      </District>
      <Borders level="cd" />
    </State>
  </Map>;
}
