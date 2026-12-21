import { Toggle, useParam, type ToggleProps } from "@models/ui";

export default function Model() {
  const labels = useParam("labels", true, { label: "Show labels" });
  const lines = useParam("lines", false, { label: "Show grid lines" });
  const borders = useParam("borders", true, { label: "State borders" });
  const variant = useParam("variant", "Mixed", {
    label: "Variant", options: ["Mixed", "Switch", "Checkbox", "Button"],
  });
  const disabled = useParam("disabled", false, { label: "Disabled" });
  const right = useParam("right", false, { label: "Indicator on right" });
  const accent = useParam("accent", "Teal", { label: "Accent", options: ["Teal", "RoyalBlue", "Crimson"] });
  const gap = useParam("gap", 10, { label: "Row spacing", min: 0, max: 16 });
  const size = useParam("size", 14, { label: "Text size", min: 12, max: 18 });

  const style = { fontSize: size.value, "--models-accent": accent.value,
    flexDirection: right.value ? "row-reverse" as const : "row" as const };
  const mode = variant.value === "Mixed" ? undefined : variant.value.toLowerCase() as ToggleProps["variant"];
  return <div style={{ display: "grid", justifyItems: "start", gap: gap.value, padding: 12 }}>
    <Toggle param={labels} variant={mode ?? "switch"} disabled={disabled.value} style={style} />
    <Toggle param={lines} variant={mode ?? "checkbox"} disabled={disabled.value} style={style} />
    <Toggle param={borders} variant={mode ?? "button"} disabled={disabled.value} style={style} />
  </div>;
}
