import { useParam } from "@models/ui";
import { Borders, Fill, Map, STATES, type Level } from "@models/map";

export default function Model() {
  const geography = useParam("geography", "State", {
    label: "Geography", options: ["State", "County", "District"],
  });
  const levels: Record<string, Level> = { State: "state", County: "county", District: "cd" };
  const focus = useParam("focus", "US", { label: "Focus", options: ["US", ...STATES.map(s => s[1])] });
  const click = useParam("click", true, { label: "Click to focus" });
  const dim = useParam("dim", true, { label: "Dim other states" });
  const padding = useParam("padding", 12, { label: "Padding", min: 0, max: 40 });
  const palettes: Record<string, string[]> = {
    Forest: ["#b7ded3", "#72baa6", "#388c7a", "#1a615c"],
    Sky: ["#dceafb", "#96bdea", "#4c8acf", "#254673"],
    Amber: ["#ffe7ac", "#f7c465", "#dc8c35", "#a54922"],
  };
  const palette = useParam("palette", "Forest", { label: "Palette", options: Object.keys(palettes) });
  const hatch = useParam("hatch", false, { label: "Hatched fill" });
  const width = useParam("width", 1, { label: "Border width", min: 0, max: 4, step: 0.5 });
  const dark = useParam("dark", false, { label: "Dark borders" });
  const outline = useParam("outline", false, { label: "National outline" });
  const zoom = useParam("zoom", 0, { label: "Minimum border zoom", min: 0, max: 4, step: 0.5 });
  const shades = palettes[palette.value];

  return <Map geography={levels[geography.value]} padding={padding.value}
    focus={focus.value === "US" ? null : focus.value} dimOthers={dim.value} clickToFocus={click.value}
    onFocusChange={state => focus.setValue(state ?? "US")}>
    <Fill color={(_, id) => shades[(parseInt(id, 10) || 0) % shades.length]}
      pattern={hatch.value ? "hatch" : undefined} />
    {width.value > 0 && <Borders width={width.value} color={dark.value ? "#253632" : "#ffffff"}
      outline={outline.value} minZoom={zoom.value} />}
  </Map>;
}
