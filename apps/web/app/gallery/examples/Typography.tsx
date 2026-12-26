import { typography, useParam } from "@models/ui";

export default function Model() {
  const face = useParam("face", "Rubik", {
    label: "Heading font", options: ["Rubik", "Figtree", "Manrope", "Crimson", "Lato", "Plex"],
  });
  const size = useParam("size", 22, { label: "Heading size", min: 14, max: 32 });
  const weight = useParam("weight", 500, { label: "Heading weight", min: 400, max: 800, step: 100 });
  const role = useParam("role", "body", { label: "Text style", options: Object.keys(typography) });
  const align = useParam("align", "left", { label: "Alignment", options: ["left", "center", "right"] });
  const label = useParam("label", true, { label: "Show label" });
  const italic = useParam("italic", false, { label: "Italic text" });

  const text = typography[role.value as keyof typeof typography];
  return <div style={{ padding: 16, textAlign: align.value as "left" | "center" | "right" }}>
    {label.value && <div style={typography.label}>Scenario 01</div>}
    <h2 style={{
      ...typography.heading, fontSize: size.value, fontWeight: weight.value, margin: "6px 0",
      fontFamily: "var(--models-font-" + face.value.toLowerCase() + ")",
    }}>A closer race</h2>
    <div style={{ ...text, fontStyle: italic.value ? "italic" : "normal" }}>
      {role.value === "display" || role.value === "value" ? "+2.5 pp" : "What would change the outcome?"}
    </div>
  </div>;
}
