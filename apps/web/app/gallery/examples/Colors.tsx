import { colors, typography, useParam } from "@models/ui";

export default function Model() {
  const height = useParam("height", 24, { label: "Swatch height", min: 12, max: 40 });
  return <div style={{
    display: "grid", gridTemplateColumns: "repeat(3, 1fr)",
    gap: 12, padding: 20, ...typography.caption,
  }}>
    {Object.entries(colors).map(([name, color]) =>
      <div key={name}>
        <div style={{ background: color, height: height.value, borderRadius: 4 }} />
        {name}
      </div>
    )}
  </div>;
}
