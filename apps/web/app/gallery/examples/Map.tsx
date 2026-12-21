import { useParam } from "@models/ui";
import { Borders, Fill, Map } from "@models/map";

export default function Model() {
  const width = useParam("width", 1, { label: "Border width", min: 0, max: 4, step: 0.5 });
  const shades = ["#b7ded3", "#72baa6", "#388c7a", "#1a615c"];

  return <Map padding={12}>
    <Fill color={(_, id) => shades[Number(id) % shades.length]} />
    {width.value > 0 && <Borders width={width.value} />}
  </Map>;
}
