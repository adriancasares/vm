import { Segmented, useParam } from "@models/ui";

export default function Model() {
  const label = useParam("label", "Scenario", { label: "Label", options: ["Scenario", "Estimate", "Forecast"] });
  const count = useParam("count", 3, { label: "Options", min: 2, max: 5 });
  const format = useParam("format", "Name", { label: "Format", options: ["Name", "Uppercase", "Shift"] });
  const accent = useParam("accent", "Teal", { label: "Accent", options: ["Teal", "RoyalBlue", "Crimson"] });
  const disabled = useParam("disabled", false, { label: "Disabled" });
  const shifts: Record<string, string> = { Low: "−5", Base: "0", High: "+5", Peak: "+10", Max: "+15" };
  const scenario = useParam("scenario", "Base", {
    label: label.value, options: Object.keys(shifts).slice(0, count.value),
  });

  const style = { padding: 16, "--models-accent": accent.value };
  return <Segmented param={scenario} disabled={disabled.value} style={style}
    format={item => format.value === "Shift" ? shifts[item] + " pp"
      : format.value === "Uppercase" ? item.toUpperCase() : item} />;
}
