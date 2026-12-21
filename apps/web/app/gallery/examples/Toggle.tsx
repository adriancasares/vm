import { Toggle, useParam } from "@models/ui";

export default function Model() {
  const labels = useParam("labels", true, { label: "Show labels" });
  const lines = useParam("lines", false, { label: "Show grid lines" });

  return <div style={{ display: "grid", gap: 16, padding: 24 }}>
    <Toggle param={labels} />
    <Toggle param={lines} />
  </div>;
}
