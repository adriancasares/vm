import { Legend, useParam } from "@models/ui";

export default function Model() {
  const palettes: Record<string, string[]> = {
    Sunset: ["#f9d978", "#e0775c", "#b14765", "#732f60", "#432456", "#251746"],
    Ocean: ["#b7ded3", "#72baa6", "#388c7a", "#1a615c", "#174360", "#13273a"],
    Diverging: ["#b83e37", "#eda384", "#b0cef2", "#3562aa", "#244385", "#192b62"],
  };
  const label = useParam("label", "Scale", { label: "Legend label", options: ["Scale", "Margin", "Turnout"] });
  const palette = useParam("palette", "Sunset", { label: "Palette", options: Object.keys(palettes) });
  const reverse = useParam("reverse", false, { label: "Reverse colors" });
  const count = useParam("count", 4, { label: "Swatches", min: 2, max: 6 });
  const start = useParam("start", 0, { label: "First value", min: -50, max: 50 });
  const step = useParam("step", 10, { label: "Interval", min: 1, max: 25 });
  const format = useParam("format", "%", { label: "Format", options: ["%", "Points", "Number"] });
  const gap = useParam("gap", 3, { label: "Swatch spacing", min: 0, max: 16 });

  const colors = palettes[palette.value].slice(0, count.value);
  if (reverse.value) colors.reverse();
  const domain = colors.map((_, i) => start.value + i * step.value);
  return <Legend scale={{ domain, colors }} label={label.value}
    format={n => n + (format.value === "%" ? "%" : format.value === "Points" ? " pp" : "")}
    style={{ padding: 16, columnGap: gap.value }} />;
}
