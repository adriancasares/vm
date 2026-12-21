import { useParam } from "@models/ui";
import { Borders, Fill, Focused, Map, STATES } from "@models/map";

export default function Model() {
  const focus = useParam("focus", "TX", { label: "Focus", options: ["US", ...STATES.map(s => s[1])] });
  const click = useParam("click", true, { label: "Click to focus" });
  const dim = useParam("dim", true, { label: "Dim other states" });
  const lines = useParam("lines", true, { label: "County lines" });
  const districts = useParam("districts", false, { label: "District lines" });
  const width = useParam("width", 0.5, { label: "Line width", min: 0.25, max: 3, step: 0.25 });
  const padding = useParam("padding", 12, { label: "Padding", min: 0, max: 40 });
  const colors: Record<string, string> = { Teal: "#338571", Blue: "#4369ae", Rose: "#b44962" };
  const fill = useParam("fill", "Teal", { label: "Focus fill", options: Object.keys(colors) });

  return <Map focus={focus.value === "US" ? null : focus.value} padding={padding.value}
    clickToFocus={click.value} dimOthers={dim.value} onFocusChange={id => focus.setValue(id ?? "US")}>
    <Fill color="#acbeb9" />
    <Focused>
      <Fill color={colors[fill.value]} />
      {lines.value && <Borders level="county" width={width.value} />}
      {districts.value && <Borders level="cd" color="#192f29" width={width.value} />}
    </Focused>
    <Borders />
  </Map>;
}
