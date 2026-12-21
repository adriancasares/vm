import { colors, typography } from "@models/ui";

export default function Model() {
  return <div style={{
    display: "grid", gridTemplateColumns: "repeat(3, 1fr)",
    gap: 12, padding: 20, ...typography.caption,
  }}>
    {Object.entries(colors).map(([name, color]) =>
      <div key={name}>
        <div style={{ background: color, height: 24, borderRadius: 4 }} />
        {name}
      </div>
    )}
  </div>;
}
