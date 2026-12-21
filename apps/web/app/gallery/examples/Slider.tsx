import { Slider, useParam } from "@models/ui";

export default function Model() {
  const turnout = useParam("turnout", 65, {
    label: "Turnout", min: 0, max: 100,
  });

  return <Slider param={turnout} format={n => n + "%"}
    style={{ padding: 24 }} />;
}
