import { Borders, Fill, Focused, Map } from "@models/map";

export default function Model() {
  return <Map defaultFocus="TX" padding={12}>
    <Fill color="#acbeb9" />
    <Focused>
      <Fill color="#338571" />
      <Borders level="county" width={0.5} />
    </Focused>
    <Borders />
  </Map>;
}
