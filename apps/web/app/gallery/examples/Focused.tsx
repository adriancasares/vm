import { useParam } from "@models/ui";
import { Borders, Fill, Focused, Map } from "@models/map";

export default function Model() {
  const lines = useParam("lines", true, { label: "County lines" });
  return <Map defaultFocus="TX" padding={12}>
    <Fill color="#acbeb9" />
    <Focused>
      <Fill color="#338571" />
      {lines.value && <Borders level="county" width={0.5} />}
    </Focused>
    <Borders />
  </Map>;
}
