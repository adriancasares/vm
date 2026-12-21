import { useParam } from "@models/ui";
import { Borders, District, Fill, Map, State } from "@models/map";

export default function Model() {
  const district = useParam("district", "CO-03", {
    label: "District", options: ["CO-02", "CO-03", "CO-04", "CO-05"],
  });

  return <Map focus="CO" padding={12}>
    <State id="CO">
      <Fill level="cd" color="#b5cbee" />
      <District id={district.value}>
        <Fill level="cd" color="#4369ae" />
      </District>
      <Borders level="cd" />
    </State>
  </Map>;
}
