import { useParam } from "@models/ui";
import { Borders, County, Fill, Map, State } from "@models/map";

export default function Model() {
  const county = useParam("county", "04013", {
    label: "County FIPS", options: ["04013", "04005", "04019", "04027"],
  });

  return <Map focus="AZ" padding={12}>
    <State id="AZ">
      <Fill level="county" color="#f6d598" />
      <County id={county.value}>
        <Fill level="county" color="#c46934" />
      </County>
      <Borders level="county" />
    </State>
  </Map>;
}
