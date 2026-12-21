import { typography, useParam } from "@models/ui";

export default function Model() {
  const size = useParam("size", 22, { label: "Heading size", min: 14, max: 32 });
  return <div style={{ padding: 24 }}>
    <div style={typography.label}>Scenario 01</div>
    <h2 style={{ ...typography.heading, fontSize: size.value, margin: "6px 0" }}>A closer race</h2>
    <div style={typography.body}>What would change the outcome?</div>
  </div>;
}
