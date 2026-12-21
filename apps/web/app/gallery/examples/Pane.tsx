import { Borders, Fill, Map, Region } from "@models/map";
import { Pane, Toggle, useParam, type PanePosition } from "@models/ui";

export default function Model() {
  const positions: Record<string, PanePosition> = {
    Left: "left", Middle: "middle", Right: "right", Bottom: "bottom", "Picture-in-picture": "pip",
  };
  const notes = useParam("notes", "Middle", {
    label: "Starting position for notes", options: Object.keys(positions),
  });
  const borders = useParam("borders", true, { label: "State borders" });
  const highlight = useParam("highlight", true, { label: "Highlight New England" });

  return <Pane primary="map" style={{ height: 192 }}>
    <Pane.Item id="map" title="Map">
      <Map style={{ height: "100%" }} padding={8}>
        <Fill color="#68b5a6" />
        {highlight.value && <Region ids={["ME", "NH", "VT", "MA", "CT", "RI"]} fill="#234f83" />}
        {borders.value && <Borders />}
      </Map>
    </Pane.Item>
    <Pane.Item id="layers" title="Layers" defaultPosition="middle">
      <div style={{ display: "grid", gap: 12, padding: 12 }}>
        <Toggle param={borders} />
        <Toggle param={highlight} />
      </div>
    </Pane.Item>
    <Pane.Item id="notes" title="Notes" defaultPosition={positions[notes.value]}>
      <textarea aria-label="Map notes" placeholder="Write a note, then drag this tab."
        style={{ width: "100%", height: "100%", boxSizing: "border-box", padding: 12,
          border: 0, borderRadius: 8, resize: "none", font: "inherit", outlineOffset: -2 }} />
    </Pane.Item>
  </Pane>;
}
