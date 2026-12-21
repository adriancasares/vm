import { useState } from "react";
import { Tooltip, useParam } from "@models/ui";

export default function Model() {
  const show = useParam("show", true, { label: "Show tooltip" });
  const follow = useParam("follow", true, { label: "Follow pointer" });
  const x = useParam("x", 88, { label: "Resting X", min: 0, max: 280 });
  const y = useParam("y", 32, { label: "Resting Y", min: 0, max: 140 });
  const content = useParam("content", "Move the pointer", {
    label: "Content", options: ["Move the pointer", "Coordinates", "Two lines"],
  });
  const theme = useParam("theme", "Dark", { label: "Theme", options: ["Dark", "Light", "Blue"] });
  const radius = useParam("radius", 6, { label: "Corner radius", min: 0, max: 20 });
  const size = useParam("size", 13, { label: "Text size", min: 11, max: 18 });
  const [pointer, setPointer] = useState<{ x: number; y: number }>();
  const point = follow.value && pointer ? pointer : { x: x.value, y: y.value };

  return <div style={{ position: "relative", height: 140 }}
    onPointerLeave={() => setPointer(undefined)}
    onPointerMove={event => {
      const box = event.currentTarget.getBoundingClientRect();
      setPointer({ x: event.clientX - box.left, y: event.clientY - box.top });
    }}>
    <span style={{
      position: "absolute", left: point.x - 5, top: point.y - 5,
      width: 10, height: 10, borderRadius: "50%", background: "#268364",
    }} />
    {show.value && <Tooltip {...point} style={{
      fontSize: size.value, borderRadius: radius.value,
      background: theme.value === "Light" ? "white" : theme.value === "Blue" ? "#245799" : "#192f29",
      color: theme.value === "Light" ? "#192f29" : "white",
    }}>
      {content.value === "Coordinates" ? Math.round(point.x) + ", " + Math.round(point.y)
        : content.value === "Two lines" ? <><strong>Scenario A</strong><br />Turnout 65%</> : content.value}
    </Tooltip>}
  </div>;
}
