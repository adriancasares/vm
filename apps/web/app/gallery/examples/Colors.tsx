import { colors, typography, useParam } from "@models/ui";

export default function Model() {
  const height = useParam("height", 24, { label: "Swatch height", min: 12, max: 30 });
  const radius = useParam("radius", 4, { label: "Corner radius", min: 0, max: 20 });
  const columns = useParam("columns", 3, { label: "Columns", min: 2, max: 3 });
  const gap = useParam("gap", 10, { label: "Spacing", min: 0, max: 14 });
  const labels = useParam("labels", "Name", { label: "Labels", options: ["Name", "Hex", "None"] });
  const theme = useParam("theme", "Default", { label: "Palette", options: ["Default", "Ocean", "Plum"] });

  const overrides: Record<string, string> = theme.value === "Ocean" ? { "--models-accent": "#0b7285", "--models-dem": "#1648a0", "--models-rep": "#bd4f12" }
    : theme.value === "Plum" ? { "--models-accent": "#693e76", "--models-dem": "#5462b1", "--models-rep": "#ab365c" } : {};
  return <div style={{
    display: "grid", gridTemplateColumns: "repeat(" + columns.value + ", 1fr)",
    gap: gap.value, padding: 8, ...typography.caption, ...overrides,
  }}>
    {Object.entries(colors).map(([name, color]) => {
      const hex = overrides["--models-" + name] ?? color.match(/#[0-9a-f]{6}/)?.[0];
      return <div key={name}>
        <div style={{ background: color, height: height.value, borderRadius: radius.value }} />
        {labels.value === "Name" ? name : labels.value === "Hex" ? hex : null}
      </div>;
    })}
  </div>;
}
