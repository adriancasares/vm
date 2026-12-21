import { Toggle, useParam } from "@models/ui";

export default function Model() {
  const labels = useParam("labels", true, { label: "Show labels" });
  const lines = useParam("lines", false, { label: "Show grid lines" });
  const borders = useParam("borders", true, { label: "State borders" });

  return <div style={{ display: "grid", justifyItems: "start", gap: 10, padding: 24 }}>
    <Toggle param={labels} />
    <Toggle param={lines} variant="checkbox" />
    <Toggle param={borders} variant="button" />
  </div>;
}
