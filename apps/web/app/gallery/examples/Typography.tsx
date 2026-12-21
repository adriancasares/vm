import { typography } from "@models/ui";

export default function Model() {
  return <div style={{ padding: 24 }}>
    <div style={typography.label}>Scenario 01</div>
    <h2 style={{ ...typography.heading, margin: "6px 0" }}>A closer race</h2>
    <div style={typography.body}>What would change the outcome?</div>
  </div>;
}
