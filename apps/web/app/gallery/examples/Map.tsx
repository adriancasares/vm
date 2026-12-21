import { Borders, Fill, Map } from "@models/map";

export default function Model() {
  const shades = ["#b7ded3", "#72baa6", "#388c7a", "#1a615c"];

  return <Map padding={12}>
    <Fill color={(_, id) => shades[Number(id) % shades.length]} />
    <Borders />
  </Map>;
}
