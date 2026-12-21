import { Slider, useParam } from "@models/ui";

export default function Model() {
  const label = useParam("label", "Turnout", { label: "Label", options: ["Turnout", "Share", "Weight"] });
  const format = useParam("format", "%", { label: "Format", options: ["%", "Points", "Number", "Decimal"] });
  const disabled = useParam("disabled", false, { label: "Disabled" });
  const accent = useParam("accent", "Teal", { label: "Accent", options: ["Teal", "RoyalBlue", "Crimson"] });
  const min = useParam("min", 0, { label: "Minimum", min: -50, max: 50, step: 5 });
  const max = useParam("max", 100, { label: "Maximum", min: 70, max: 200, step: 5 });
  const step = useParam("step", "1", { label: "Step", options: ["0.1", "0.5", "1", "5"] });
  const turnout = useParam("turnout", 65, {
    label: label.value, min: min.value, max: max.value, step: Number(step.value),
  });

  const style = { padding: 24, "--models-accent": accent.value };
  return <Slider param={turnout} disabled={disabled.value} style={style}
    format={n => format.value === "%" ? n + "%" : format.value === "Points" ? n + " pp"
      : format.value === "Decimal" ? n.toFixed(2) : String(n)} />;
}
